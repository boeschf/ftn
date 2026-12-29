import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export const names = ['Anna', 'Beat', 'Carla', 'David'];

export function round(page: Page, index: number) {
  return page.locator(`.score-table-row[data-round-index="${index}"]`);
}

export function scoreCell(page: Page, roundIndex: number, playerIndex: number) {
  return round(page, roundIndex).locator('td.score-table-cell').nth(playerIndex);
}

export function playerButton(page: Page, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.locator('.score-table-row-active').getByRole('button', {
    name: new RegExp(`^${escaped} · Platz \\d+`),
  });
}

export function receipt(page: Page) {
  return page.getByRole('status', { name: 'Letzte Eingabe', exact: true });
}

export function detailValue(page: Page, name: string, field: string) {
  return page.getByRole('dialog').locator('.round-player-details > li')
    .filter({ has: page.getByRole('heading', { name: new RegExp(`^${name} · Platz`) }) })
    .locator('dl > div').filter({ has: page.getByText(field, { exact: true }) }).locator('dd');
}
export async function start(page: Page, cards = 2, playerNames: readonly string[] = names) {
  await page.goto('/');
  await page.getByLabel('Anzahl Personen', { exact: true }).selectOption(String(playerNames.length));
  await page.getByLabel('Maximale Karten pro Person', { exact: true }).fill(String(cards));
  await page.getByLabel('Ein-Karten-Runden', { exact: true }).selectOption('single');
  for (const [index, name] of playerNames.entries()) {
    await page.getByLabel(`Name an Position ${index + 1}`, { exact: true }).fill(name);
  }
  await page.getByRole('button', { name: 'Spiel starten', exact: true }).click();
}

export async function bid(page: Page, value = 0) {
  await page.getByRole('button', { name: new RegExp(`^${value} Stich(?:e)?$`) }).click();
  await page.getByRole('button', { name: 'Ansage bestätigen', exact: true }).click();
}

export async function zeroBids(page: Page, count = 4) {
  for (let index = 0; index < count; index += 1) await bid(page);
}

export async function tie(page: Page, players: readonly string[] = ['Anna', 'Beat']) {
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).click();
  for (const name of players) await playerButton(page, name).click();
  await page.getByRole('button', { name: `Beef bestätigen (${players.length})`, exact: true }).click();
}

export async function menuAction(page: Page, name: string) {
  const action = page.getByRole('button', { name, exact: true });
  if (!await action.isVisible()) await page.getByText('Menü', { exact: true }).click();
  await action.click();
}

export async function openHistory(page: Page) {
  await menuAction(page, 'Gesamte Tabelle / Spielplan');
}

export async function returnToGame(page: Page) {
  await page.getByRole('button', { name: 'Zur Partie', exact: true }).click();
}

export async function undo(page: Page) {
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
}

export async function expectProvisional(cell: Locator, provisional = true) {
  await expect.poll(() => cell.evaluate((element) => {
    const labels = [element, ...element.querySelectorAll('[aria-label]')]
      .map((node) => node.getAttribute('aria-label') ?? '').join(' ');
    return /vorläufig/i.test(`${labels} ${element.textContent}`);
  })).toBe(provisional);
}

export async function expectInsideViewport(locator: Locator) {
  await expect(locator).toBeVisible();
  const bounds = await locator.boundingBox();
  expect(bounds).not.toBeNull();
  const viewport = await locator.page().evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(bounds!.x).toBeGreaterThanOrEqual(-1);
  expect(bounds!.y).toBeGreaterThanOrEqual(-1);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 1);
}

export async function expectBoundedPage(page: Page) {
  await expect.poll(() => page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth <= innerWidth,
    vertical: document.documentElement.scrollHeight <= innerHeight,
    bodyHorizontal: document.body.scrollWidth <= innerWidth,
    bodyVertical: document.body.scrollHeight <= innerHeight,
    scrollX,
    scrollY,
  }))).toEqual({ horizontal: true, vertical: true, bodyHorizontal: true, bodyVertical: true, scrollX: 0, scrollY: 0 });
}
