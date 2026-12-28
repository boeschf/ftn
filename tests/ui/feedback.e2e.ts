import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const names = ['Anna', 'Beat', 'Carla', 'David'];

function playerButton(page: Page, name: string) {
  return page.locator('.player-choices').getByRole('button', { name: new RegExp(`^${name}\\b`) });
}

function receipt(page: Page) {
  return page.getByRole('status', { name: 'Letzte Eingabe', exact: true });
}

async function start(page: Page, playerNames = names) {
  await page.goto('/');
  await page.getByLabel('Maximale Karten pro Person', { exact: true }).fill('2');
  await page.getByLabel('Ein-Karten-Runden', { exact: true }).selectOption('single');
  for (const [index, name] of playerNames.entries()) {
    await page.getByLabel(`Name an Position ${index + 1}`, { exact: true }).fill(name);
  }
  await page.getByRole('button', { name: 'Spiel starten', exact: true }).click();
}

async function bid(page: Page, value: number) {
  await page.getByRole('button', { name: `${value} Stiche`, exact: true }).click();
  await page.getByRole('button', { name: 'Ansage bestätigen', exact: true }).click();
}

async function zeroBids(page: Page) {
  for (let index = 0; index < 4; index += 1) await bid(page, 0);
}

async function tie(page: Page, players: readonly string[]) {
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).click();
  for (const name of players) await playerButton(page, name).click();
  await page.getByRole('button', { name: `Beef bestätigen (${players.length})`, exact: true }).click();
}

test('bid selection has a check and value text, and its receipt survives the next bidder and phase', async ({ page }) => {
  await start(page);
  const selection = page.getByRole('status', { name: 'Ausgewählte Ansage', exact: true });
  const one = page.getByRole('button', { name: '1 Stiche', exact: true });
  const zero = page.getByRole('button', { name: '0 Stiche', exact: true });
  await one.tap();
  await expect(one).toHaveAttribute('aria-pressed', 'true');
  await expect(one.getByText('✓', { exact: true })).toBeVisible();
  await expect(selection).toHaveText('Ausgewählt: 1 Stich.');
  await one.hover();
  const contrast = await one.evaluate((button) => {
    const style = getComputedStyle(button);
    const luminance = (color: string) => {
      const channels = color.match(/[\d.]+/g)!.slice(0, 3).map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
    };
    const foreground = luminance(style.color);
    const background = luminance(style.backgroundColor);
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await zero.tap();
  await expect(one).toHaveAttribute('aria-pressed', 'false');
  await expect(one.getByText('✓', { exact: true })).toHaveCount(0);
  await expect(zero.getByText('✓', { exact: true })).toBeVisible();
  await expect(selection).toHaveText('Ausgewählt: 0 Stiche.');
  await page.getByRole('button', { name: 'Ansage bestätigen', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Ansage: Beat · Platz 2', exact: true })).toBeVisible();
  await expect(receipt(page)).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Ansage erfasst: Anna · Platz 1: 0 Stiche.');
  await expect(receipt(page).getByText('✓', { exact: true })).toBeVisible();
  await expect(selection).toHaveText('Noch keine Ansage ausgewählt.');
  await bid(page, 1);
  await expect(receipt(page)).toContainText('Runde 1 · Ansage erfasst: Beat · Platz 2: 1 Stich.');
  await bid(page, 0);
  await bid(page, 0);
  await expect(page.getByRole('heading', { name: 'Stich 1 von 2', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Ansage erfasst: David · Platz 4: 0 Stiche.');
});

test('beef participants have checks and an explicit selection summary before confirmation', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).tap();
  const selection = page.getByRole('status', { name: 'Ausgewählte Beef-Spieler', exact: true });
  await playerButton(page, 'Anna').tap();
  await expect(playerButton(page, 'Anna')).toHaveAttribute('aria-pressed', 'true');
  await expect(playerButton(page, 'Anna').getByText('✓', { exact: true })).toBeVisible();
  await expect(selection).toHaveText('Ausgewählt (1): Anna · Platz 1.');
  await expect(page.getByRole('button', { name: 'Beef bestätigen (1)', exact: true })).toBeDisabled();
  await playerButton(page, 'Beat').tap();
  await expect(selection).toHaveText('Ausgewählt (2): Anna · Platz 1, Beat · Platz 2.');
  await expect(playerButton(page, 'Beat').getByText('✓', { exact: true })).toBeVisible();
  await playerButton(page, 'Anna').tap();
  await expect(playerButton(page, 'Anna')).toHaveAttribute('aria-pressed', 'false');
  await expect(playerButton(page, 'Anna').getByText('✓', { exact: true })).toHaveCount(0);
  await expect(selection).toHaveText('Ausgewählt (1): Beat · Platz 2.');
  await playerButton(page, 'Anna').tap();
  await page.getByRole('button', { name: 'Beef bestätigen (2)', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Stich 2 von 2', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 1 · Beef erfasst: Beat · Platz 2, Anna · Platz 1.');
  await expect(page.getByRole('button', { name: 'Einzelner Gewinner', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(selection).toHaveCount(0);
});

test('a single touch acknowledges the winner through the next turn and round, and undo replaces it', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await playerButton(page, 'Carla').tap();
  await expect(page.getByRole('heading', { name: 'Stich 2 von 2', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 1 · Gewinner erfasst: Carla · Platz 3.');
  await playerButton(page, 'Anna').tap();
  await expect(page.getByRole('heading', { name: 'Stiche ansagen', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 2 · Gewinner erfasst: Anna · Platz 1.');
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Stich 2 von 2', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Letzte Eingabe zurückgenommen.');
  await expect(receipt(page)).not.toContainText('Gewinner erfasst');
  await playerButton(page, 'Beat').focus();
  await playerButton(page, 'Beat').press('Space');
  await expect(page.getByRole('heading', { name: 'Stiche ansagen', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 2 · Gewinner erfasst: Beat · Platz 2.');
  await bid(page, 0);
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(receipt(page)).toContainText('Letzte Eingabe zurückgenommen.');
  await expect(receipt(page)).not.toContainText('Ansage erfasst');
});

test('final draw receipts survive completion, undo, and resetting the game clears them', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await playerButton(page, 'Anna').click();
  await playerButton(page, 'Anna').click();
  await zeroBids(page);
  await playerButton(page, 'Carla').click();
  await zeroBids(page);
  await tie(page, ['Anna', 'Beat']);
  await tie(page, ['Anna', 'Beat']);
  await expect(page.getByRole('heading', { name: 'Entscheidungsziehen', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 3 · Stich 2 · Beef erfasst: Anna · Platz 1, Beat · Platz 2.');
  await tie(page, ['Anna', 'Beat']);
  await expect(receipt(page)).toContainText('Runde 3 · Entscheidungsziehen · Beef erfasst: Anna · Platz 1, Beat · Platz 2.');
  await playerButton(page, 'Beat').tap();
  await expect(page.getByRole('heading', { name: /^(Gewonnen!|Gemeinsamer Sieg!)$/ })).toBeVisible();
  await expect(receipt(page)).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 3 · Entscheidungsziehen · Gewinner erfasst: Beat · Platz 2. Beef aufgelöst.');
  await page.getByRole('button', { name: 'Letzte Eingabe zurücknehmen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Entscheidungsziehen', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Letzte Eingabe zurückgenommen.');
  await expect(receipt(page)).not.toContainText('Gewinner erfasst');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Neue Partie', exact: true }).click();
  await expect(receipt(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Spiel starten', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Letzte Eingabe', exact: true, includeHidden: true })).toBeHidden();
});

test('long names in selection and receipts wrap without widening a narrow page', async ({ page }) => {
  const longNames = names.map((name) => name + 'LangerNameOhneLeerzeichen'.repeat(4));
  await start(page, longNames);
  await bid(page, 0);
  await expect(receipt(page)).toContainText(`${longNames[0]} · Platz 1: 0 Stiche.`);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (let index = 0; index < 3; index += 1) await bid(page, 0);
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).click();
  await playerButton(page, longNames[0]!).click();
  await playerButton(page, longNames[1]!).click();
  const selection = page.getByRole('status', { name: 'Ausgewählte Beef-Spieler', exact: true });
  await expect(selection).toContainText(longNames[0]!);
  await expect(selection).toContainText(longNames[1]!);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Beef bestätigen (2)', exact: true }).click();
  await expect(receipt(page)).toContainText(`Runde 1 · Stich 1 · Beef erfasst: ${longNames[0]} · Platz 1, ${longNames[1]} · Platz 2.`);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
