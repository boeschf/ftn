import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const names = ['Anna', 'Beat', 'Carla', 'David'];

function playerButton(page: Page, name: string) {
  return page.locator('.player-choices').getByRole('button', { name: new RegExp(`^${name}\\b`) });
}

async function start(page: Page, cards: number) {
  await page.goto('/');
  await page.getByLabel('Maximale Karten pro Person', { exact: true }).fill(String(cards));
  await page.getByLabel('Ein-Karten-Runden', { exact: true }).selectOption('single');
  for (const [index, name] of names.entries()) {
    await page.getByLabel(`Name an Position ${index + 1}`, { exact: true }).fill(name);
  }
  await page.getByRole('button', { name: 'Spiel starten', exact: true }).click();
}

async function bid(page: Page, value: number) {
  await page.getByRole('button', { name: `${value} Stiche`, exact: true }).click();
  await page.getByRole('button', { name: 'Ansage bestätigen', exact: true }).click();
}

async function tie(page: Page, tied: readonly string[]) {
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).click();
  for (const name of tied) await playerButton(page, name).click();
  await page.getByRole('button', { name: `Beef bestätigen (${tied.length})`, exact: true }).click();
}

test('long duplicate names stay inside a narrow page while the player table scrolls', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Anzahl Personen', { exact: true }).selectOption('18');
  const longName = 'AlexandertestnameOhneLeerzeichen'.repeat(3);
  for (let index = 1; index <= 18; index += 1) {
    await page.getByLabel(`Name an Position ${index}`, { exact: true })
      .fill(index <= 2 ? longName : `Person ${index}`);
  }
  await page.getByRole('button', { name: 'Spiel starten', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: `Platz 1 ${longName}` })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: `Platz 2 ${longName}` })).toBeAttached();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const scroll = page.getByRole('region', { name: 'Punktetabelle, scrollbar' });
  expect(await scroll.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await scroll.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(await page.locator('.game-layout').evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('undo clears an old unconfirmed outcome selection and preserves one-tap keyboard focus', async ({ page }) => {
  await start(page, 3);
  for (let index = 0; index < 4; index += 1) await bid(page, 0);
  await tie(page, ['Anna', 'Beat']);
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Stich 1 von 3', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Einzelner Gewinner', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^Beef bestätigen/ })).toHaveCount(0);
  await playerButton(page, 'Carla').focus();
  await playerButton(page, 'Carla').press('Space');
  await expect(page.getByRole('heading', { name: 'Stich 2 von 3', exact: true })).toBeVisible();
  await expect(playerButton(page, 'Carla')).toBeFocused();
  await expect(page.locator('.score-table-grid tbody tr').first().locator('td').nth(2)).toContainText('1 bisher');
});

test('carried beef, forced bids, undo, and final draws update the same score table', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page, 2);
  const rows = page.locator('.score-table-grid tbody tr');
  expect(await rows.nth(1).locator('td').allTextContents()).toEqual(['', '', '', '']);
  for (let index = 0; index < 3; index += 1) await bid(page, 0);
  await expect(page.getByRole('button', { name: '2 Stiche', exact: true })).toBeDisabled();
  await bid(page, 0);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  await tie(page, ['Anna', 'Beat']);
  await expect(rows.nth(0).locator('td').nth(2).locator('.score-table-total')).toHaveText('7');
  await expect(rows.nth(0).locator('td').nth(2)).not.toContainText('vorläufig');
  await expect(rows.nth(0).locator('td').nth(3).locator('.score-table-total')).toHaveText('7');
  await expect(rows.nth(0).locator('td').nth(0)).toContainText('vorläufig');
  const footerCells = page.locator('.score-table-grid tfoot td');
  await expect(footerCells.nth(2).locator('.score-table-total')).toHaveText('7');
  await expect(footerCells.nth(2)).not.toContainText('vorläufig');
  await expect(footerCells.nth(0)).toContainText('vorläufig');
  await bid(page, 1);
  await bid(page, 0);
  await expect(page.locator('.announcement-list')).toContainText('Automatisch 1');
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await expect(playerButton(page, 'David')).toBeDisabled();
  await playerButton(page, 'Anna').tap();
  await expect(rows.nth(0).locator('td').first().locator('.score-table-total')).toHaveText('-10');
  await expect(rows.nth(1).locator('td').first().locator('.score-table-total')).toHaveText('1');
  await expect(rows.nth(1).locator('td').nth(3).locator('.score-table-total')).toHaveText('2');
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(rows.nth(0).locator('th')).toContainText('Offen · Beef');
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(page.locator('.announcement-list')).not.toContainText('Automatisch 1');
  await bid(page, 0);
  await playerButton(page, 'Anna').click();
  for (let index = 0; index < 4; index += 1) await bid(page, 0);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  await expect(page.getByRole('heading', { name: 'Entscheidungsziehen', exact: true })).toBeVisible();
  await tie(page, ['Anna', 'Beat']);
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await playerButton(page, 'Beat').click();
  await expect(page.getByRole('heading', { name: 'Gewonnen!', exact: true })).toBeVisible();
  await expect(page.locator('.completion')).toContainText('Carla');
  await expect(page.locator('.score-table-grid tfoot')).toContainText('Alle Runden abgerechnet');
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Entscheidungsziehen', exact: true })).toBeVisible();
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await playerButton(page, 'Anna').click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Neue Partie', exact: true }).click();
  await expect(page.locator('.completion')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Neue Partie', exact: true }).click();
  await expect(page.getByLabel('Name an Position 1', { exact: true })).toHaveValue('Anna');
  expect(errors).toEqual([]);
});

test('a dropped beef participant gets final past scores immediately and undo restores uncertainty', async ({ page }) => {
  await start(page, 2);
  for (let index = 0; index < 4; index += 1) await bid(page, 0);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  await tie(page, ['Anna', 'Beat', 'Carla']);
  const rows = page.locator('.score-table-grid tbody tr');
  const footerCells = page.locator('.score-table-grid tfoot td');
  await expect(rows.nth(0).locator('td').nth(2)).toContainText('vorläufig');
  await expect(footerCells.nth(3).locator('.score-table-total')).toHaveText('7');
  await expect(footerCells.nth(3)).not.toContainText('vorläufig');
  for (let index = 0; index < 3; index += 1) await bid(page, 0);
  await tie(page, ['Anna', 'Beat']);
  await expect(rows.nth(0).locator('td').nth(2).locator('.score-table-total')).toHaveText('7');
  await expect(rows.nth(1).locator('td').nth(2).locator('.score-table-total')).toHaveText('14');
  await expect(rows.nth(0).locator('td').nth(2)).not.toContainText('vorläufig');
  await expect(rows.nth(1).locator('td').nth(2)).not.toContainText('vorläufig');
  await expect(footerCells.nth(2).locator('.score-table-total')).toHaveText('14');
  await expect(footerCells.nth(2)).not.toContainText('vorläufig');
  await expect(footerCells.nth(0)).toContainText('vorläufig');
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(rows.nth(0).locator('td').nth(2)).toContainText('vorläufig');
  await expect(footerCells.nth(2).locator('.score-table-total')).toHaveText('0');
  await expect(footerCells.nth(2)).toContainText('vorläufig');
  await expect(footerCells.nth(3).locator('.score-table-total')).toHaveText('7');
});
