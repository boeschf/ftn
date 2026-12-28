import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

function cell(page: Page, round: number, player: number) {
  return page.locator('.score-table-grid tbody tr').nth(round).locator('td').nth(player);
}

function winner(page: Page, name: string) {
  return page.locator('.player-choices').getByRole('button', { name: new RegExp(`^${name}\\b`) });
}

async function start(page: Page, cards: number) {
  await page.goto('/');
  await page.getByLabel('Maximale Karten pro Person', { exact: true }).fill(String(cards));
  await page.getByLabel('Ein-Karten-Runden', { exact: true }).selectOption('single');
  for (const [index, name] of ['Anna', 'Beat', 'Carla', 'David'].entries()) {
    await page.getByLabel(`Name an Position ${index + 1}`, { exact: true }).fill(name);
  }
  await page.getByRole('button', { name: 'Spiel starten', exact: true }).click();
}

async function bid(page: Page, value = 0) {
  await page.getByRole('button', { name: `${value} Stiche`, exact: true }).click();
  await page.getByRole('button', { name: 'Ansage bestätigen', exact: true }).click();
}

async function tie(page: Page) {
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).click();
  await winner(page, 'Anna').click();
  await winner(page, 'Beat').click();
  await page.getByRole('button', { name: 'Beef bestätigen (2)', exact: true }).click();
}

test('the same winner cell lights again after its previous pulse has faded', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await start(page, 3);
  for (let index = 0; index < 4; index += 1) await bid(page);
  await winner(page, 'Anna').tap();
  const flash = cell(page, 0, 0).locator('.score-table-flash');
  await expect.poll(() => flash.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.5);
  await expect.poll(() => flash.evaluate((element) => Number(getComputedStyle(element).opacity)), { timeout: 5000 }).toBe(0);
  await winner(page, 'Anna').focus();
  await winner(page, 'Anna').press('Space');
  await expect.poll(() => flash.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.5);
  await expect(winner(page, 'Anna')).toBeFocused();
  await expect(cell(page, 0, 0)).toContainText('2 bisher');
});

test('a beef resolution lights original-round scores, forced bids, and no blank future cells', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, 2);
  for (let index = 0; index < 4; index += 1) await bid(page);
  await tie(page);
  await tie(page);
  await bid(page, 1);
  await bid(page, 0);
  for (const index of [1, 2, 3]) {
    await expect(cell(page, 1, index).locator('.score-table-flash')).toBeAttached();
  }
  await expect(cell(page, 0, 2).locator('.score-table-flash')).toHaveCount(0);
  await winner(page, 'Anna').tap();
  await expect(page.locator('.score-table-flash')).toHaveCount(6);
  for (const [round, player] of [[0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [1, 3]]) {
    const flash = cell(page, round!, player!).locator('.score-table-flash');
    await expect(flash).toHaveCSS('animation-name', 'none');
    await expect(flash).toHaveCSS('opacity', '1');
    expect(await flash.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    })).toBe(true);
  }
  await expect(cell(page, 0, 0).locator('.score-table-total')).toHaveText('-10');
  await expect(cell(page, 1, 0).locator('.score-table-total')).toHaveText('1');
  await expect(cell(page, 0, 2).locator('.score-table-flash')).toHaveCount(0);
  await expect(cell(page, 2, 0).locator('.score-table-flash')).toHaveCount(0);
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(cell(page, 0, 0)).toContainText('Offen · Beef');
  await expect(cell(page, 0, 0).locator('.score-table-flash')).toHaveCSS('opacity', '1');
  expect(await page.locator('.score-table-grid tbody tr').nth(2).locator('td').allTextContents()).toEqual(['', '', '', '']);
});
