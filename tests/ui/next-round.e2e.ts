import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  bid, expectBoundedPage, expectInsideViewport, names, openHistory, playerButton,
  returnToGame, round, start, tie, undo, zeroBids,
} from './helpers';

function nextRound(page: Page) {
  return page.getByRole('status', { name: 'Nächste Runde', exact: true });
}

function preview(cards: number | undefined) {
  if (cards === undefined) return 'Letzte Runde · danach Spielende';
  return cards === 1
    ? 'Danach: 1 Karte · Ein-Karten-Runde'
    : `Danach: ${cards} Karten · normale Runde`;
}

async function expectPreview(page: Page, text: string) {
  await expect(nextRound(page)).toHaveText(text);
  await expectInsideViewport(nextRound(page));
}

async function expectCurrentRound(page: Page, index: number, cards: number) {
  await expect(round(page, index)).toHaveAttribute('aria-current', 'step');
  await expect(round(page, index).getByRole('rowheader').getByRole('button')).toHaveAccessibleName(
    `Runde ${index + 1} · ${cards} Karten · Details`,
  );
}

test('the 3, 2, 1, 2, 3 schedule stays visible on a small phone and changes only at physical round boundaries', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await start(page, 3);
  const schedule = [3, 2, 1, 2, 3];
  await expectPreview(page, preview(2));
  await expect(nextRound(page)).toHaveAttribute('aria-live', 'polite');
  await openHistory(page);
  await expect(page.locator('.score-table-row')).toHaveCount(schedule.length);
  for (const [index, cards] of schedule.entries()) {
    await expect(round(page, index).getByRole('rowheader').getByRole('button')).toHaveAccessibleName(
      `Runde ${index + 1} · ${cards} Karten · Details`,
    );
  }
  await returnToGame(page);

  for (const [index, cards] of schedule.entries()) {
    const text = preview(schedule[index + 1]);
    await expectCurrentRound(page, index, cards);
    await expectPreview(page, text);
    await expectBoundedPage(page);
    for (const button of await page.getByRole('button', { name: /^\d+ Stich(?:e)?$/ }).all()) {
      await expectInsideViewport(button);
    }
    for (let bidder = 0; bidder < names.length; bidder += 1) {
      await bid(page);
      await expectPreview(page, text);
    }
    for (const name of names) await expectInsideViewport(playerButton(page, name));
    await expectInsideViewport(round(page, index).getByRole('rowheader'));
    await expectInsideViewport(page.getByRole('button', { name: 'Beef auswählen', exact: true }));
    for (let turn = 0; turn < cards; turn += 1) {
      await expectPreview(page, text);
      await playerButton(page, 'Anna').tap();
      if (turn + 1 < cards) {
        await expectCurrentRound(page, index, cards);
        await expectPreview(page, text);
      }
    }
    if (index === 0) {
      await expectCurrentRound(page, 1, 2);
      await expectPreview(page, preview(1));
      await undo(page);
      await expectCurrentRound(page, 0, 3);
      await expectPreview(page, preview(2));
      await expect(playerButton(page, 'Anna')).toBeEnabled();
      await playerButton(page, 'Anna').tap();
      await expectCurrentRound(page, 1, 2);
      await expectPreview(page, preview(1));
    }
  }
  await expect(page.locator('.completion')).toBeVisible();
  await expectPreview(page, 'Keine weitere Runde');
  await expect(round(page, schedule.length)).toHaveCount(0);
  await undo(page);
  await expectCurrentRound(page, 4, 3);
  await expectPreview(page, 'Letzte Runde · danach Spielende');
  await playerButton(page, 'Anna').tap();
  await expectPreview(page, 'Keine weitere Runde');
});

test('carried Beef follows the schedule, and final draws never advertise an invented round', async ({ page }) => {
  await start(page);
  await expectPreview(page, preview(1));
  await zeroBids(page);
  await tie(page);
  await expectCurrentRound(page, 0, 2);
  await expectPreview(page, preview(1));
  await tie(page);
  await expectCurrentRound(page, 1, 1);
  await expectPreview(page, preview(2));
  await bid(page, 1);
  await expectPreview(page, preview(2));
  await bid(page);
  await expect(playerButton(page, 'Carla')).toBeDisabled();
  await expectPreview(page, preview(2));
  await tie(page);
  await expectCurrentRound(page, 2, 2);
  await expectPreview(page, 'Letzte Runde · danach Spielende');
  await undo(page);
  await expectCurrentRound(page, 1, 1);
  await expectPreview(page, preview(2));
  await tie(page);
  await zeroBids(page);
  await expectPreview(page, 'Letzte Runde · danach Spielende');
  await tie(page);
  await expectPreview(page, 'Letzte Runde · danach Spielende');
  await tie(page);
  await expectPreview(page, 'Keine weitere Runde');
  await expect(playerButton(page, 'Anna')).toHaveAccessibleName(/Entscheidungsziehen gewinnen/);
  await undo(page);
  await expectPreview(page, 'Letzte Runde · danach Spielende');
  await expect(playerButton(page, 'Anna')).toHaveAccessibleName(/Stich gewinnen/);
  await tie(page);
  await expectPreview(page, 'Keine weitere Runde');
  await tie(page);
  await expectPreview(page, 'Keine weitere Runde');
  await playerButton(page, 'Anna').tap();
  await expect(page.locator('.completion')).toBeVisible();
  await expectPreview(page, 'Keine weitere Runde');
  await expect(round(page, 3)).toHaveCount(0);
  await undo(page);
  await expect(playerButton(page, 'Anna')).toHaveAccessibleName(/Entscheidungsziehen gewinnen/);
  await expectPreview(page, 'Keine weitere Runde');
});

test('one-card-per-player previews consecutive one-card rounds rather than inferring alternation', async ({ page }) => {
  await start(page, 2, names, 'per-player');
  const schedule = [2, 1, 1, 1, 1, 2];
  for (const [index, cards] of schedule.entries()) {
    const text = preview(schedule[index + 1]);
    await expectCurrentRound(page, index, cards);
    await expectPreview(page, text);
    await zeroBids(page);
    await expectPreview(page, text);
    for (let turn = 0; turn < cards; turn += 1) {
      await expectPreview(page, text);
      await playerButton(page, 'Anna').tap();
    }
  }
  await expect(page.locator('.completion')).toBeVisible();
  await expectPreview(page, 'Keine weitere Runde');
  await expect(round(page, schedule.length)).toHaveCount(0);
});
