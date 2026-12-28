import { validateSetup } from './setup';
import type { GameSetup, RoundSpec } from './types';

/** Version 1: balanced internal gaps, with a reserved central one-card round. */
export function generateSchedule(setup: GameSetup): readonly RoundSpec[] {
  const { players, maxCards, oneCardRounds } = validateSetup(setup);
  const normalCards: number[] = [];
  for (let cards = maxCards; cards >= 2; cards -= 1) normalCards.push(cards);
  for (let cards = 2; cards <= maxCards; cards += 1) normalCards.push(cards);

  const normalCount = normalCards.length;
  const oneCardCount = oneCardRounds === 'single' ? 1 : players.length;
  const gapCounts = Array<number>(normalCount - 1).fill(0);
  gapCounts[maxCards - 2] = 1;
  const centralTarget = Math.floor((oneCardCount + 1) / 2);

  for (let target = 1; target <= oneCardCount; target += 1) {
    if (target === centralTarget) continue;
    let bestGap = 0;
    let bestDistance = Math.abs(oneCardCount + 1 - target * normalCount);
    for (let gap = 1; gap < gapCounts.length; gap += 1) {
      const distance = Math.abs((gap + 1) * (oneCardCount + 1) - target * normalCount);
      if (
        gapCounts[gap]! < gapCounts[bestGap]! ||
        (gapCounts[gap] === gapCounts[bestGap] && distance < bestDistance)
      ) {
        bestGap = gap;
        bestDistance = distance;
      }
    }
    gapCounts[bestGap] = gapCounts[bestGap]! + 1;
  }

  const rounds: RoundSpec[] = [];
  let normalStarter = 0;
  let oneCardStarter = 0;
  function appendRound(cards: number): void {
    const kind = cards === 1 ? 'one-card' : 'normal';
    const starter = kind === 'normal' ? normalStarter : oneCardStarter;
    const index = rounds.length;
    rounds.push({
      id: `round-${index + 1}`,
      index,
      cards,
      kind,
      starterId: players[starter]!.id,
      order: players.map((_, offset) => players[(starter + offset) % players.length]!.id),
    });
    if (kind === 'normal') normalStarter = (normalStarter + 1) % players.length;
    else oneCardStarter = (oneCardStarter + 1) % players.length;
  }

  for (let normal = 0; normal < normalCount; normal += 1) {
    appendRound(normalCards[normal]!);
    const insertions = gapCounts[normal] ?? 0;
    for (let insertion = 0; insertion < insertions; insertion += 1) appendRound(1);
  }
  return rounds;
}
