import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  bid, expectBoundedPage, menuAction, names, playerButton, receipt, round,
  scoreCell, start as startGame, tie, undo, zeroBids,
} from './helpers';

async function start(page: Page, playerNames: readonly string[] = names) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startGame(page, 2, playerNames);
}

async function selectedPlayers(page: Page, roundIndex: number, playerIndices: readonly number[]) {
  await expect(page.locator('.score-table-cell-selected')).toHaveCount(playerIndices.length);
  for (const playerIndex of playerIndices) {
    const cell = scoreCell(page, roundIndex, playerIndex);
    await expect(cell).toHaveClass(/\bscore-table-cell-selected\b/);
    await expect.poll(() => cell.evaluate((element) => {
      const style = getComputedStyle(element);
      const other = document.querySelector('.score-table-row td:not(.score-table-cell-selected)')!;
      const baseline = getComputedStyle(other);
      return style.backgroundColor !== baseline.backgroundColor
        || (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0)
        || (style.boxShadow !== 'none' && style.boxShadow !== baseline.boxShadow);
    })).toBe(true);
  }
}

async function recordedPlayer(page: Page, roundIndex: number, playerIndex: number) {
  const overlay = scoreCell(page, roundIndex, playerIndex).locator('.score-table-flash');
  await expect(overlay).toBeAttached();
  await expect.poll(() => overlay.evaluate((element) => {
    const style = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0 && Number(style.opacity) > 0
      && style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
  })).toBe(true);
  await expect(overlay).toHaveCSS('animation-name', 'none');
}

test('one number tap records exactly one bid, flashes its cell, and marks the next bidder', async ({ page }) => {
  await start(page);
  const one = page.getByRole('button', { name: /^1 Stich(?:e)?$/ });
  const zero = page.getByRole('button', { name: '0 Stiche', exact: true });
  for (const button of await page.getByRole('button', { name: /^\d+ Stich(?:e)?$/ }).all()) {
    await expect(button).not.toHaveAttribute('aria-pressed');
  }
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
  await expect(page.getByRole('heading', { name: /Beat.*Platz 2/ })).toBeVisible();
  await expect(scoreCell(page, 0, 0).getByLabel('Ansage 0', { exact: true })).toHaveText('0');
  for (const index of [1, 2, 3]) {
    await expect(scoreCell(page, 0, index).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
  }
  await selectedPlayers(page, 0, []);
  await recordedPlayer(page, 0, 0);
  await expect.poll(() => scoreCell(page, 0, 1).evaluate((element) => {
    const style = getComputedStyle(element);
    const baseline = getComputedStyle(element.nextElementSibling!);
    return style.backgroundColor !== baseline.backgroundColor
      || (style.boxShadow !== 'none' && style.boxShadow !== baseline.boxShadow)
      || (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
        && (style.outlineStyle !== baseline.outlineStyle || style.outlineWidth !== baseline.outlineWidth
          || style.outlineColor !== baseline.outlineColor));
  })).toBe(true);
  await expect(receipt(page)).toContainText('Runde 1 · Ansage erfasst: Anna · Platz 1: 0 Stiche.');
  await one.tap();
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(scoreCell(page, 0, 1).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  await recordedPlayer(page, 0, 1);
  await expect(receipt(page)).toContainText('Runde 1 · Ansage erfasst: Beat · Platz 2: 1 Stich.');
  await bid(page);
  await expect(one).toBeDisabled();
  await bid(page);
  await expect(playerButton(page, 'Anna')).toBeEnabled();
  await expect(receipt(page)).toContainText('Runde 1 · Ansage erfasst: David · Platz 4: 0 Stiche.');
});

for (const key of ['Space', 'Enter']) {
  test(`${key} records one bid only and Undo restores the bidder and recorded values`, async ({ page }) => {
    await start(page);
    const one = page.getByRole('button', { name: '1 Stich', exact: true });
    await one.focus();
    await one.press(key);
    await expect(page.getByRole('heading', { name: /Beat.*Platz 2/ })).toBeVisible();
    await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
    for (const index of [1, 2, 3]) {
      await expect(scoreCell(page, 0, index).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
    }
    await recordedPlayer(page, 0, 0);
    await undo(page);
    await expect(page.getByRole('heading', { name: /Anna.*Platz 1/ })).toBeVisible();
    await expect(scoreCell(page, 0, 0).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
    await expect(scoreCell(page, 0, 0)).toHaveClass(/\bscore-table-cell-bidder\b/);
    await one.focus();
    await one.press(key);
    await zeroBids(page, 2);
    await expect(page.getByRole('heading', { name: /David.*Platz 4/ })).toBeVisible();
    await expect(one).toBeDisabled();
    await bid(page);
    await expect(playerButton(page, 'Anna')).toBeEnabled();
    await undo(page);
    await expect(page.getByRole('heading', { name: /David.*Platz 4/ })).toBeVisible();
    await expect(one).toBeDisabled();
    await expect(scoreCell(page, 0, 3).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
    await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
    for (const index of [1, 2]) {
      await expect(scoreCell(page, 0, index).getByLabel('Ansage 0', { exact: true })).toHaveText('0');
    }
  });
}

test('explicit Beef toggles exact cells, requires two players, and Cancel clears the draft', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).tap();
  await playerButton(page, 'Anna').tap();
  await expect(playerButton(page, 'Anna')).toHaveAttribute('aria-pressed', 'true');
  await selectedPlayers(page, 0, [0]);
  await expect(page.getByRole('button', { name: 'Beef bestätigen (1)', exact: true })).toBeDisabled();
  await playerButton(page, 'Beat').tap();
  await selectedPlayers(page, 0, [0, 1]);
  await playerButton(page, 'Anna').tap();
  await expect(playerButton(page, 'Anna')).toHaveAttribute('aria-pressed', 'false');
  await selectedPlayers(page, 0, [1]);
  await playerButton(page, 'Beat').tap();
  await selectedPlayers(page, 0, []);
  await playerButton(page, 'Beat').tap();
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).tap();
  await selectedPlayers(page, 0, []);
  await expect(page.getByRole('button', { name: /^Beef bestätigen/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).tap();
  await playerButton(page, 'Beat').tap();
  await playerButton(page, 'Anna').tap();
  await page.getByRole('button', { name: 'Beef bestätigen (2)', exact: true }).tap();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 1 · Beef erfasst: Beat · Platz 2, Anna · Platz 1.');
  await expect(page.getByRole('button', { name: 'Beef auswählen', exact: true })).toBeVisible();
  await selectedPlayers(page, 0, []);
  await recordedPlayer(page, 0, 0);
  await recordedPlayer(page, 0, 1);
});

test('single-touch receipts persist across turns and rounds, and undo replaces rather than repeats them', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await playerButton(page, 'Carla').tap();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 1 · Gewinner erfasst: Carla · Platz 3.');
  await recordedPlayer(page, 0, 2);
  await playerButton(page, 'Anna').tap();
  await expect(page.getByRole('button', { name: '0 Stiche', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 2 · Gewinner erfasst: Anna · Platz 1.');
  await recordedPlayer(page, 0, 0);
  await page.getByRole('button', { name: '0 Stiche', exact: true }).tap();
  await expect(page.getByRole('heading', { name: /Beat.*Platz 2/ })).toBeVisible();
  await recordedPlayer(page, 1, 0);
  await undo(page);
  await expect(page.getByRole('heading', { name: /Anna.*Platz 1/ })).toBeVisible();
  await expect(scoreCell(page, 1, 0).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
  await undo(page);
  await expect(playerButton(page, 'Anna')).toBeEnabled();
  await expect(receipt(page)).toContainText('Letzte Eingabe zurückgenommen.');
  await expect(receipt(page)).not.toContainText('Gewinner erfasst');
  await selectedPlayers(page, 0, []);
  await recordedPlayer(page, 0, 0);
  await expect(round(page, 1)).toHaveCount(0);
  await playerButton(page, 'Beat').focus();
  await playerButton(page, 'Beat').press('Space');
  await expect(page.getByRole('button', { name: '0 Stiche', exact: true })).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 1 · Stich 2 · Gewinner erfasst: Beat · Platz 2.');
  await bid(page);
  await undo(page);
  await expect(receipt(page)).toContainText('Letzte Eingabe zurückgenommen.');
  await expect(receipt(page)).not.toContainText('Ansage erfasst');
});

test('final draw receipts survive completion and undo, while a new game clears them', async ({ page }) => {
  await start(page);
  await zeroBids(page);
  await playerButton(page, 'Anna').click();
  await playerButton(page, 'Anna').click();
  await zeroBids(page);
  await playerButton(page, 'Carla').click();
  await zeroBids(page);
  await tie(page);
  await tie(page);
  await expect(receipt(page)).toContainText('Runde 3 · Stich 2 · Beef erfasst: Anna · Platz 1, Beat · Platz 2.');
  await tie(page);
  await expect(receipt(page)).toContainText('Runde 3 · Entscheidungsziehen · Beef erfasst: Anna · Platz 1, Beat · Platz 2.');
  await playerButton(page, 'Beat').tap();
  await expect(page.locator('.completion')).toBeVisible();
  await expect(receipt(page)).toBeVisible();
  await expect(receipt(page)).toContainText('Runde 3 · Entscheidungsziehen · Gewinner erfasst: Beat · Platz 2. Beef aufgelöst.');
  await undo(page);
  await expect(playerButton(page, 'Beat')).toBeEnabled();
  await expect(receipt(page)).toContainText('Letzte Eingabe zurückgenommen.');
  await expect(receipt(page)).not.toContainText('Gewinner erfasst');
  await menuAction(page, 'Neue Partie');
  await page.getByRole('dialog').getByRole('button', { name: 'Partie verwerfen', exact: true }).click();
  await expect(receipt(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Spiel starten', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Letzte Eingabe', exact: true, includeHidden: true })).toBeHidden();
});

test('long names remain accessible in table selections and receipts without widening the phone page', async ({ page }) => {
  const longNames = names.map((name) => name + 'LangerNameOhneLeerzeichen'.repeat(4));
  await start(page, longNames);
  await bid(page);
  await expect(receipt(page)).toContainText(`${longNames[0]} · Platz 1: 0 Stiche.`);
  await expectBoundedPage(page);
  await zeroBids(page, 3);
  await page.getByRole('button', { name: 'Beef auswählen', exact: true }).click();
  await playerButton(page, longNames[0]!).click();
  await playerButton(page, longNames[1]!).click();
  await expect(playerButton(page, longNames[0]!)).toHaveAttribute('aria-pressed', 'true');
  await expect(playerButton(page, longNames[1]!)).toHaveAttribute('aria-pressed', 'true');
  await expectBoundedPage(page);
  await page.getByRole('button', { name: 'Beef bestätigen (2)', exact: true }).click();
  await expect(receipt(page)).toContainText(`Runde 1 · Stich 1 · Beef erfasst: ${longNames[0]} · Platz 1, ${longNames[1]} · Platz 2.`);
  await expectBoundedPage(page);
});
