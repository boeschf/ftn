import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import {
  expectBoundedPage, expectInsideViewport, names, openHistory, playerButton,
  receipt, returnToGame, round, scoreCell, start, tie, undo, zeroBids,
} from './helpers';

async function pressCell(page: Page, button: Locator) {
  const bounds = await button.boundingBox();
  expect(bounds).not.toBeNull();
  const point = { x: bounds!.x + bounds!.width / 2, y: bounds!.y + bounds!.height / 2 };
  await page.mouse.move(point.x, point.y);
  await button.evaluate((element) => {
    element.addEventListener('pointerdown', (event) => {
      element.setAttribute('data-observed-pointer-id', String((event as PointerEvent).pointerId));
    }, { once: true });
  });
  await page.mouse.down();
  return { ...point, pointerId: Number(await button.getAttribute('data-observed-pointer-id')) };
}

async function expectNoDraft(page: Page) {
  await expect(page.getByRole('button', { name: /^Beef bestätigen/ })).toHaveCount(0);
  await expect(page.locator('.score-table-cell-selected')).toHaveCount(0);
}

async function expectPlayingGeometry(page: Page, playerNames: readonly string[], bidding: boolean) {
  await expectBoundedPage(page);
  await expectInsideViewport(page.getByText('Menü', { exact: true }));
  await expectInsideViewport(round(page, 0).getByRole('rowheader'));
  const current = page.locator('.score-table-row-active');
  await expectInsideViewport(current.getByRole('rowheader'));
  const control = bidding
    ? page.getByRole('button', { name: '0 Stiche', exact: true })
    : page.getByRole('button', { name: 'Beef auswählen', exact: true });
  await expectInsideViewport(control);
  await expectInsideViewport(page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }));
  if (bidding) {
    for (const button of await page.getByRole('button', { name: /^\d+ Stich(?:e)?$/ }).all()) {
      await expectInsideViewport(button);
    }
  }
  const rowBounds = await current.boundingBox();
  const dockBounds = await control.boundingBox();
  expect(rowBounds!.y + rowBounds!.height).toBeLessThanOrEqual(dockBounds!.y + 1);
  for (let index = 0; index < playerNames.length; index += 1) {
    const header = page.getByRole('columnheader').filter({ hasText: new RegExp(`Platz ${index + 1}\\b`) });
    await expect(header).toContainText(playerNames[index]!);
    if (page.viewportSize()!.width === 390 || playerNames.length === 4) {
      await expectInsideViewport(header);
      await expectInsideViewport(current.locator('td.score-table-cell').nth(index));
    }
    const headerBounds = await header.boundingBox();
    const cellBounds = await current.locator('td.score-table-cell').nth(index).boundingBox();
    expect(Math.abs(headerBounds!.x - cellBounds!.x)).toBeLessThanOrEqual(1);
    expect(cellBounds!.width).toBeGreaterThanOrEqual(51);
  }
}

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
  for (const count of [4, 6]) {
    test(`${count} stable player columns keep history, current cells, and bid/play dock usable at ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const playerNames = [...names, 'Eva', 'Felix'].slice(0, count);
      await start(page, 2, playerNames);
      await expectBoundedPage(page);
      await expect(round(page, 1)).toHaveCount(0);
      const headerPositions = await page.getByRole('columnheader').evaluateAll((headers) =>
        headers.map((header) => header.getBoundingClientRect().x));
      await zeroBids(page, count);
      await playerButton(page, 'Anna').tap();
      await playerButton(page, 'Anna').tap();
      await expectPlayingGeometry(page, playerNames, true);
      await expect(round(page, 2)).toHaveCount(0);
      await zeroBids(page, count);
      await expectPlayingGeometry(page, playerNames, false);
      expect(await page.getByRole('columnheader').evaluateAll((headers) =>
        headers.map((header) => header.getBoundingClientRect().x))).toEqual(headerPositions);
      await playerButton(page, playerNames.at(-1)!).tap();
      await expect(receipt(page)).toContainText(`Runde 2 · Stich 1 · Gewinner erfasst: ${playerNames.at(-1)}`);
      await expectBoundedPage(page);
    });
  }
}

test('future rounds live only in the full schedule and historical cells open read-only details', async ({ page }) => {
  await start(page, 3);
  await expect(page.locator('.score-table-row')).toHaveCount(1);
  await openHistory(page);
  await expect(page.locator('.score-table-row')).toHaveCount(5);
  await expect(round(page, 4)).toBeAttached();
  await expect(page.getByRole('button', { name: 'Beef auswählen', exact: true })).toHaveCount(0);
  await returnToGame(page);
  await zeroBids(page);
  for (let index = 0; index < 3; index += 1) await playerButton(page, 'Anna').tap();
  await zeroBids(page);
  const before = await receipt(page).textContent();
  const score = await scoreCell(page, 0, 0).locator('.score-table-total').textContent();
  await scoreCell(page, 0, 0).getByRole('button').tap();
  const details = page.getByRole('dialog');
  await expect(details).toBeVisible();
  await expect(details).toContainText('Anna');
  await expect(details).toContainText(/Runde 1/);
  await expect(details.getByRole('button', { name: /^Beef|Gewinner/ })).toHaveCount(0);
  await details.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(receipt(page)).toHaveText(before!);
  await expect(scoreCell(page, 0, 0).locator('.score-table-total')).toHaveText(score!);
  await openHistory(page);
  await scoreCell(page, 0, 0).getByRole('button').tap();
  await expect(details).toBeVisible();
  await details.getByRole('button', { name: 'Schließen', exact: true }).click();
  await returnToGame(page);
  await expect(receipt(page)).toHaveText(before!);
  await expectNoDraft(page);
  await playerButton(page, 'Beat').tap();
  await expect(receipt(page)).toContainText('Runde 2 · Stich 1 · Gewinner erfasst: Beat · Platz 2');
});

test('a 500ms browser mouse hold preselects Beef, and release never awards or double-records a win', async ({ page }) => {
  await start(page, 3);
  await zeroBids(page);
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const before = await receipt(page).textContent();
  await pressCell(page, playerButton(page, 'Anna'));
  await page.clock.runFor(400);
  await expectNoDraft(page);
  await page.clock.runFor(150);
  await expect(playerButton(page, 'Anna')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Beef bestätigen (1)', exact: true })).toBeDisabled();
  await page.mouse.up();
  await page.clock.runFor(100);
  await expect(receipt(page)).toHaveText(before!);
  await expect(playerButton(page, 'Anna')).toHaveAttribute('aria-pressed', 'true');
  await playerButton(page, 'Beat').tap();
  await expect(page.getByRole('button', { name: 'Beef bestätigen (2)', exact: true })).toBeEnabled();
  await playerButton(page, 'Anna').tap();
  await expect(page.getByRole('button', { name: 'Beef bestätigen (1)', exact: true })).toBeDisabled();
  await playerButton(page, 'Anna').tap();
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).tap();
  await expectNoDraft(page);
  await expect(receipt(page)).toHaveText(before!);
  await pressCell(page, playerButton(page, 'Anna'));
  await page.clock.runFor(550);
  await page.mouse.up();
  await playerButton(page, 'Beat').tap();
  await page.getByRole('button', { name: 'Beef bestätigen (2)', exact: true }).tap();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 1 · Beef erfasst');
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await playerButton(page, 'Beat').focus();
  await playerButton(page, 'Beat').press('Space');
  await expect(receipt(page)).toContainText('Runde 1 · Stich 2 · Gewinner erfasst: Beat · Platz 2');
  await expect(page.getByRole('button', { name: 'Beef auswählen', exact: true })).toBeVisible();
});

for (const cancellation of ['movement', 'pointercancel', 'scroll'] as const) {
  test(`${cancellation} cancels a pending hold without selecting Beef or recording an outcome`, async ({ page }) => {
    const playerNames = cancellation === 'scroll'
      ? [...names, ...Array.from({ length: 14 }, (_, index) => `Person ${index + 5}`)]
      : names;
    await start(page, cancellation === 'scroll' ? 2 : 3, playerNames);
    await zeroBids(page, playerNames.length);
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
    const before = await receipt(page).textContent();
    const anna = playerButton(page, 'Anna');
    const scroll = page.getByRole('region', { name: 'Punktetabelle, scrollbar' });
    const point = await pressCell(page, anna);
    await page.clock.runFor(200);
    if (cancellation === 'movement') {
      await page.mouse.move(point.x + 30, point.y - 30, { steps: 4 });
    } else if (cancellation === 'pointercancel') {
      // Firefox's mouse supplies real down/up; only browser cancellation is simulated.
      await anna.dispatchEvent('pointercancel', { pointerId: point.pointerId, pointerType: 'mouse', isPrimary: true });
    } else {
      await page.mouse.wheel(100, 0);
      await expect.poll(() => scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    }
    await page.clock.runFor(600);
    await expectNoDraft(page);
    await page.mouse.up();
    await page.clock.runFor(100);
    await expectNoDraft(page);
    await expect(receipt(page)).toHaveText(before!);
    await playerButton(page, 'Beat').focus();
    await playerButton(page, 'Beat').press('Enter');
    await expect(receipt(page)).toContainText('Stich 1 · Gewinner erfasst: Beat · Platz 2');
  });
}

test('ineligible cells cannot hold-select and undo resets a hold-created Beef draft', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await tie(page);
  await tie(page);
  await zeroBids(page, 2);
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const before = await receipt(page).textContent();
  await pressCell(page, playerButton(page, 'Carla'));
  await page.clock.runFor(650);
  await page.mouse.up();
  await expectNoDraft(page);
  await expect(receipt(page)).toHaveText(before!);
  await pressCell(page, playerButton(page, 'Anna'));
  await page.clock.runFor(550);
  await page.mouse.up();
  await expect(playerButton(page, 'Anna')).toHaveAttribute('aria-pressed', 'true');
  await undo(page);
  await expectNoDraft(page);
  await expect(page.getByRole('button', { name: '0 Stiche', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Letzte Eingabe zurückgenommen.');
});

test('duplicate names remain distinct by seat when current table cells record wins', async ({ page }) => {
  await start(page, 2, ['Alex', 'Alex', 'Carla', 'David']);
  await zeroBids(page);
  const current = page.locator('.score-table-row-active');
  const first = current.getByRole('button', { name: /^Alex · Platz 1/ });
  const second = current.getByRole('button', { name: /^Alex · Platz 2/ });
  await second.tap();
  await expect(receipt(page)).toContainText('Stich 1 · Gewinner erfasst: Alex · Platz 2');
  await expect(first).toHaveAccessibleName(/Stiche 0/);
  await expect(second).toHaveAccessibleName(/Stiche 1/);
  await first.tap();
  await expect(receipt(page)).toContainText('Stich 2 · Gewinner erfasst: Alex · Platz 1');
  await expect(page.getByRole('button', { name: '0 Stiche', exact: true })).toBeVisible();
});

test('scrolling a long round history leaves player headers, current cells, and the dock pinned', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await start(page, 4);
  for (const cards of [4, 3, 2, 1, 2, 3]) {
    await zeroBids(page);
    for (let index = 0; index < cards; index += 1) await playerButton(page, 'Anna').tap();
  }
  const scroll = page.getByRole('region', { name: 'Punktetabelle, scrollbar' });
  expect(await scroll.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await scroll.hover();
  await page.mouse.wheel(0, 1000);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const headers = page.getByRole('columnheader');
  const current = round(page, 6);
  const dock = page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true });
  const headerBounds = await headers.evaluateAll((elements) =>
    elements.map((element) => ({ x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y })));
  const pinnedCells = current.locator('th, td');
  const currentBounds = await pinnedCells.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().toJSON()));
  const dockBounds = await dock.boundingBox();
  await page.mouse.wheel(0, -1000);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(0);
  expect(await headers.evaluateAll((elements) =>
    elements.map((element) => ({ x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y })))).toEqual(headerBounds);
  expect(await pinnedCells.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().toJSON()))).toEqual(currentBounds);
  expect(await dock.boundingBox()).toEqual(dockBounds);
  await expectInsideViewport(round(page, 0).getByRole('rowheader'));
  for (const target of await pinnedCells.all()) await expectInsideViewport(target);
  await expectInsideViewport(dock);
  await expectBoundedPage(page);
});
