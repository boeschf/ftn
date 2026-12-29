import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { decodeGameRecord } from '../../src/storage/gameRecord';
import {
  bid, expectBoundedPage, expectInsideViewport, expectProvisional, menuAction, playerButton, round,
  scoreCell, start, tie, undo, zeroBids,
} from './helpers';

const saveKey = 'ftn.current-game';

function disk(page: Page) {
  return page.evaluate((key) => localStorage.getItem(key), saveKey);
}

function status(page: Page) {
  return page.getByRole('status', { name: 'Speicherstatus', exact: true });
}

async function seed(page: Page, raw: string) {
  await page.addInitScript(({ key, value }) => {
    if (sessionStorage.getItem('ftn-test-seeded') === null) {
      localStorage.setItem(key, value);
      sessionStorage.setItem('ftn-test-seeded', 'yes');
    }
  }, { key: saveKey, value: raw });
  await page.goto('/');
}

test('refresh resumes initial and partial bidding, forbidden values, Undo, and confirmed replacement', async ({ page }) => {
  await start(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Anna.*Platz 1/ })).toBeVisible();
  await expect(status(page)).toContainText('Lokal gespeichert');
  await bid(page, 1);
  await zeroBids(page, 2);
  await page.reload();
  await expect(page.getByRole('heading', { name: /David.*Platz 4/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '1 Stich', exact: true })).toBeDisabled();
  await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  await undo(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(scoreCell(page, 0, 2).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
  const before = await disk(page);
  await menuAction(page, 'Neue Partie');
  await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen', exact: true }).click();
  expect(await disk(page)).toBe(before);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await menuAction(page, 'Neue Partie');
  await page.getByRole('dialog').getByRole('button', { name: 'Partie verwerfen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
  expect(await disk(page)).toBeNull();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
});

test('carried Beef, automatic bids, independent scores, final draws and completion survive reload and Undo', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  await tie(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Anna.*Platz 1/ })).toBeVisible();
  for (const index of [2, 3]) {
    await expect(scoreCell(page, 0, index).locator('.score-table-total')).toHaveText('7');
    await expectProvisional(scoreCell(page, 0, index), false);
  }
  await expectProvisional(scoreCell(page, 0, 0));
  await bid(page, 1);
  await bid(page);
  await page.reload();
  await expect(page.locator('.app-game')).toHaveAttribute('data-phase', 'playing');
  await expect(scoreCell(page, 1, 3).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  for (const name of ['Carla', 'David']) await expect(playerButton(page, name)).toBeDisabled();
  await playerButton(page, 'Anna').tap();
  await page.reload();
  await expect(scoreCell(page, 0, 0).locator('.score-table-total')).toHaveText('-10');
  await expect(scoreCell(page, 1, 0).locator('.score-table-total')).toHaveText('1');
  await expect(scoreCell(page, 1, 3).locator('.score-table-total')).toHaveText('2');
  await undo(page);
  await page.reload();
  await expectProvisional(scoreCell(page, 0, 0));
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await playerButton(page, 'Anna').tap();
  await zeroBids(page);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  await page.reload();
  await expect(page.locator('.app-game')).toHaveAttribute('data-phase', 'final-draw');
  await expect(playerButton(page, 'Carla')).toBeEnabled();
  await tie(page);
  await page.reload();
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await expect(scoreCell(page, 2, 2).locator('.score-table-total')).toHaveText('21');
  await playerButton(page, 'Beat').tap();
  await page.reload();
  await expect(page.locator('.completion')).toContainText('Carla');
  await expect(page.locator('.completion')).toContainText('21 Punkte');
  await expect(page.locator('.score-table-provisional')).toHaveCount(0);
  await expect(scoreCell(page, 2, 1).getByLabel('Stiche 2', { exact: true })).toHaveText('2');
  await undo(page);
  await page.reload();
  await expect(page.locator('.app-game')).toHaveAttribute('data-phase', 'final-draw');
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await expect(playerButton(page, 'Beat')).toHaveAccessibleName(/Entscheidungsziehen gewinnen/);
  await expectProvisional(scoreCell(page, 2, 0));
  await expect(round(page, 3)).toHaveCount(0);
});

for (const [label, raw] of [
  ['malformed JSON', '{"saveVersion":'],
  ['unsupported version', '{"saveVersion":999,"rulesVersion":1,"scheduleVersion":1,"setup":{"players":[],"maxCards":2,"oneCardRounds":"single"},"schedule":[],"actions":[]}'],
] as const) {
  test(`${label} is preserved and downloadable until a confirmed reset`, async ({ page }) => {
    await seed(page, raw);
    await expect(page.getByRole('heading', { name: 'Spielstand nicht lesbar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toHaveCount(0);
    expect(await disk(page)).toBe(raw);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Daten herunterladen', exact: true }).click();
    const download = await downloading;
    expect(await readFile((await download.path())!, 'utf8')).toBe(raw);
    await page.getByRole('button', { name: 'Gespeicherte Daten löschen', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen', exact: true }).click();
    expect(await disk(page)).toBe(raw);
    await page.getByRole('button', { name: 'Gespeicherte Daten löschen', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Daten löschen', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
    expect(await disk(page)).toBeNull();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
  });
}

test('failed writes keep live edits and retry saves the latest game rather than an earlier failed snapshot', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await start(page);
  const saved = await disk(page);
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Object.defineProperty(window, 'ftnRestoreWrites', { value: () => { Storage.prototype.setItem = original; } });
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Test storage quota reached', 'QuotaExceededError');
      original.call(this, name, value);
    };
  }, saveKey);
  await bid(page, 1);
  await bid(page);
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(status(page)).toContainText('Nicht gespeichert');
  await expect(page.getByRole('heading', { name: 'Nicht gespeichert', exact: true })).toBeVisible();
  expect(await disk(page)).toBe(saved);
  await expectBoundedPage(page);
  const notice = page.getByRole('region', { name: 'Nicht gespeichert', exact: true });
  const noticeBounds = await notice.boundingBox();
  expect(noticeBounds).not.toBeNull();
  for (const button of await notice.getByRole('button').all()) {
    await expectInsideViewport(button);
    const bounds = await button.boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(noticeBounds!.y + noticeBounds!.height);
  }
  await page.evaluate(() => {
    if (!('ftnRestoreWrites' in window) || typeof window.ftnRestoreWrites !== 'function') {
      throw new Error('The storage fault was not installed.');
    }
    window.ftnRestoreWrites();
  });
  await page.getByRole('button', { name: 'Speichern erneut versuchen', exact: true }).click();
  await expect(status(page)).toContainText('Lokal gespeichert');
  await expect(page.getByRole('heading', { name: 'Nicht gespeichert', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  await expect(scoreCell(page, 0, 1).getByLabel('Ansage 0', { exact: true })).toHaveText('0');
});

test('unreadable browser storage leaves a playable but explicitly unsaved game', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage denied', 'SecurityError'); } });
  });
  await start(page);
  await bid(page, 1);
  await expect(page.getByRole('heading', { name: /Beat.*Platz 2/ })).toBeVisible();
  await expect(status(page)).toContainText('Nicht gespeichert');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Daten herunterladen', exact: true }).click();
  const game = decodeGameRecord(await readFile((await (await downloading).path())!, 'utf8'));
  expect(game.actions).toEqual([{ type: 'bid', playerId: game.setup.players[0]!.id, value: 1 }]);
});

test('missing Web Locks never silently overwrites an existing saved game', async ({ page }) => {
  await start(page);
  const original = await disk(page);
  await page.addInitScript(() => { Object.defineProperty(navigator, 'locks', { value: undefined }); });
  await page.reload();
  await expect(status(page)).toContainText('Nicht gespeichert');
  await bid(page, 1);
  await expect(page.getByRole('heading', { name: /Beat.*Platz 2/ })).toBeVisible();
  expect(await disk(page)).toBe(original);
  await expect(page.getByRole('button', { name: 'Speichern erneut versuchen', exact: true })).toHaveCount(0);
});

test('only one tab edits; after closing it another tab resumes the latest saved bids', async ({ page, context }) => {
  await start(page);
  await bid(page, 1);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'Nur ansehen', exact: true })).toBeVisible();
  await expect(other.locator('.action-dock')).toHaveCount(0);
  await expect(other.getByRole('button', { name: /^\d+ Stich(?:e)?$/ })).toHaveCount(0);
  await menuAction(other, 'Rundendetails');
  await expect(other.getByRole('dialog')).toContainText('Anna');
  await other.getByRole('dialog').getByRole('button', { name: 'Schließen', exact: true }).click();
  await bid(page);
  await page.close();
  await other.getByRole('button', { name: 'Neu laden', exact: true }).click();
  await expect(other.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(status(other)).toContainText('Lokal gespeichert');
  await bid(other);
  await expect(other.getByRole('heading', { name: /David.*Platz 4/ })).toBeVisible();
  await expect(other.getByRole('button', { name: '1 Stich', exact: true })).toBeDisabled();
});

for (const source of ['same-document', 'other-tab', 'other-tab-clear'] as const) {
  test(`${source} changes pause writes and preserve the displaced live game for download`, async ({ page, context }) => {
    await start(page);
    await bid(page, 1);
    const liveRaw = (await disk(page))!;
    const live = decodeGameRecord(liveRaw);
    const replacement = source === 'other-tab-clear' ? null : JSON.stringify({ ...live, actions: [] });
    const writer = source === 'same-document' ? page : await context.newPage();
    if (writer !== page) await writer.goto('/');
    await writer.evaluate(({ key, raw }) => {
      if (raw === null) localStorage.clear();
      else localStorage.setItem(key, raw);
    }, { key: saveKey, raw: replacement });
    if (source === 'same-document') await bid(page);
    await expect(page.getByRole('heading', { name: 'Nur ansehen', exact: true })).toBeVisible();
    await expect(page.locator('.action-dock')).toHaveCount(0);
    await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
    await expect(scoreCell(page, 0, 1).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
    expect(await disk(page)).toBe(replacement);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Daten herunterladen', exact: true }).click();
    const downloaded = await downloading;
    expect(decodeGameRecord(await readFile((await downloaded.path())!, 'utf8'))).toEqual(live);
    expect(await disk(page)).toBe(replacement);
  });
}
