import { expect, test } from '@playwright/test';
import {
  bid, expectProvisional, openHistory, playerButton, receipt, returnToGame,
  round, scoreCell, start, tie, undo, zeroBids,
} from './helpers';

test('the same table cell pulses again after its earlier winner pulse fades', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await start(page, 3);
  await zeroBids(page);
  await playerButton(page, 'Anna').tap();
  const flash = scoreCell(page, 0, 0).locator('.score-table-flash');
  await expect.poll(() => flash.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.5);
  await expect.poll(() => flash.evaluate((element) => Number(getComputedStyle(element).opacity)), { timeout: 5000 }).toBe(0);
  await playerButton(page, 'Anna').focus();
  await playerButton(page, 'Anna').press('Space');
  await expect.poll(() => flash.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.5);
  await expect(playerButton(page, 'Anna')).toBeFocused();
  await expect(receipt(page)).toContainText('Stich 2 · Gewinner erfasst: Anna · Platz 1');
});

test('Beef resolution highlights settled past scores and forced bids, never future cells', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  await zeroBids(page);
  await tie(page);
  await tie(page);
  await bid(page, 1);
  await bid(page);
  for (const index of [1, 2, 3]) {
    await expect(scoreCell(page, 1, index).locator('.score-table-flash')).toBeAttached();
  }
  await expect(scoreCell(page, 0, 2).locator('.score-table-flash')).toHaveCount(0);
  await playerButton(page, 'Anna').tap();
  await expect(page.locator('.score-table-flash')).toHaveCount(6);
  for (const [roundIndex, playerIndex] of [[0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [1, 3]]) {
    const flash = scoreCell(page, roundIndex!, playerIndex!).locator('.score-table-flash');
    await expect(flash).toHaveCSS('animation-name', 'none');
    await expect(flash).toHaveCSS('opacity', '1');
    expect(await flash.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    })).toBe(true);
  }
  await expect(scoreCell(page, 0, 0).locator('.score-table-total')).toHaveText('-10');
  await expect(scoreCell(page, 1, 0).locator('.score-table-total')).toHaveText('1');
  await expect(scoreCell(page, 0, 2).locator('.score-table-flash')).toHaveCount(0);
  await undo(page);
  await expectProvisional(scoreCell(page, 0, 0));
  await expect(scoreCell(page, 0, 0).locator('.score-table-flash')).toHaveCSS('opacity', '1');
  await expect(round(page, 2)).toHaveCount(0);
  await openHistory(page);
  await expect(round(page, 2)).toBeAttached();
  await expect(round(page, 2).locator('.score-table-flash')).toHaveCount(0);
  await expect(round(page, 2).locator('.score-table-total')).toHaveCount(0);
  await returnToGame(page);
  await expect(playerButton(page, 'Anna')).toBeEnabled();
});
