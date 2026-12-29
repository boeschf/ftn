import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  bid, expectBoundedPage, expectInsideViewport, menuAction, playerButton,
  scoreCell, start, zeroBids,
} from './helpers';

const saveKey = 'ftn.current-game';
const invalidRaw = '{"saveVersion":';

test('discard is an in-app modal with safe keyboard focus, cancellation, and explicit confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const nativeDialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    nativeDialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await start(page);
  await bid(page, 1);
  const saved = await page.evaluate((key) => localStorage.getItem(key), saveKey);
  const dialog = page.getByRole('dialog', { name: 'Neue Partie starten?', exact: true });

  for (const cancellation of ['Enter', 'Escape', 'tap']) {
    await menuAction(page, 'Neue Partie');
    await expectInsideViewport(dialog);
    await expectBoundedPage(page);
    await expect(dialog).toHaveAccessibleDescription(/\S/);
    const cancel = dialog.getByRole('button', { name: 'Abbrechen', exact: true });
    const discard = dialog.getByRole('button', { name: 'Partie verwerfen', exact: true });
    await expect(cancel).toBeFocused();
    await expectInsideViewport(cancel);
    await expectInsideViewport(discard);
    for (const button of [cancel, discard]) {
      const bounds = await button.boundingBox();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
    }
    await page.keyboard.press('Tab');
    await expect(discard).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(cancel).toBeFocused();
    if (cancellation === 'tap') await cancel.tap();
    else await page.keyboard.press(cancellation);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Menü', { exact: true })).toBeFocused();
    await expect(page.getByRole('heading', { name: /Beat.*Platz 2/ })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(saved);
  }

  await menuAction(page, 'Neue Partie');
  await dialog.getByRole('button', { name: 'Partie verwerfen', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
  await expect(page.getByLabel('Name an Position 1', { exact: true })).toHaveValue('Anna');
  expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBeNull();
  expect(nativeDialogs).toEqual([]);
});

test('the completion action uses the same modal and returns focus to its visible trigger', async ({ page }) => {
  await start(page, 2, ['Anna', 'Beat']);
  for (const cards of [2, 1, 2]) {
    await zeroBids(page, 2);
    for (let turn = 0; turn < cards; turn += 1) await playerButton(page, 'Anna').tap();
  }
  await expect(page.locator('.completion')).toBeVisible();
  const saved = await page.evaluate((key) => localStorage.getItem(key), saveKey);
  const trigger = page.getByRole('button', { name: 'Neue Partie einrichten', exact: true });
  await trigger.focus();
  await trigger.press('Space');
  const dialog = page.getByRole('dialog', { name: 'Neue Partie starten?', exact: true });
  await expect(dialog.getByRole('button', { name: 'Abbrechen', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(saved);
  await trigger.press('Enter');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Partie verwerfen', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Anzahl Personen', { exact: true })).toHaveValue('2');
  expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBeNull();
});

for (const [action, source] of [
  ['new-game', 'other-tab'],
  ['reset-storage', 'other-tab'],
  ['reset-storage', 'same-document'],
] as const) {
  test(`${action} never erases a ${source} replacement while confirmation is open`, async ({ page, context }) => {
    if (action === 'new-game') {
      await start(page);
      await bid(page, 1);
      await menuAction(page, 'Neue Partie');
    } else {
      await page.addInitScript(({ key, raw }) => localStorage.setItem(key, raw), { key: saveKey, raw: invalidRaw });
      await page.goto('./');
      await page.getByRole('button', { name: 'Gespeicherte Daten löschen', exact: true }).click();
    }
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const original = await page.evaluate((key) => localStorage.getItem(key), saveKey);
    const replacement = '{"saveVersion":999}';
    const other = source === 'other-tab' ? await context.newPage() : page;
    if (other !== page) await other.goto('./');
    await other.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: saveKey, raw: replacement });
    if (source === 'same-document') {
      await dialog.getByRole('button', { name: 'Daten löschen', exact: true }).tap();
    }
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Nur ansehen', exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(replacement);
    if (action === 'new-game') {
      await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
    }
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Daten herunterladen', exact: true }).click();
    const download = await downloading;
    expect(await readFile((await download.path())!, 'utf8')).toBe(original);
    expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(replacement);
  });
}

test('a failed confirmed reset leaves the original data and recovery actions available', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(({ key, raw }) => localStorage.setItem(key, raw), { key: saveKey, raw: invalidRaw });
  await page.goto('./');
  const trigger = page.getByRole('button', { name: 'Gespeicherte Daten löschen', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Gespeicherte Daten löschen?', exact: true });
  await expectInsideViewport(dialog);
  await expect(dialog.getByRole('button', { name: 'Abbrechen', exact: true })).toBeFocused();
  await page.evaluate((key) => {
    const original = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (name) {
      if (name === key) throw new DOMException('Storage denied', 'SecurityError');
      original.call(this, name);
    };
  }, saveKey);
  await dialog.getByRole('button', { name: 'Daten löschen', exact: true }).tap();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Spielstand nicht lesbar', exact: true })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(invalidRaw);
  await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Daten herunterladen', exact: true })).toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).tap();
  expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(invalidRaw);
});
