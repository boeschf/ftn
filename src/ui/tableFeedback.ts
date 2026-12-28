import type { GameAction, GameState } from '../game/types';

export interface CellTarget {
  readonly roundId: string;
  readonly playerId: string;
}

export interface TableFeedback {
  readonly revision: number;
  readonly selected: readonly CellTarget[];
  readonly recorded: readonly CellTarget[];
}

/** Both states belong to the same game; compare actual entries, not empty future-row display. */
export function feedbackCells(before: GameState, after: GameState, action: GameAction): readonly CellTarget[] {
  const cells: CellTarget[] = [];
  const seen = new Map<string, Set<string>>();
  const add = (roundId: string, playerId: string) => {
    let players = seen.get(roundId);
    if (!players) {
      players = new Set();
      seen.set(roundId, players);
    }
    if (!players.has(playerId)) {
      players.add(playerId);
      cells.push({ roundId, playerId });
    }
  };
  const players = action.type === 'bid' ? [action.playerId] : action.playerIds;
  if (action.type === 'draw') {
    for (const round of before.rounds) {
      if (before.beef?.pending[round.spec.id]) {
        for (const id of players) add(round.spec.id, id);
      }
    }
  } else {
    const round = before.rounds[before.roundIndex]!;
    for (const id of players) add(round.spec.id, id);
  }
  for (const [index, round] of after.rounds.entries()) {
    const previous = before.rounds[index]!;
    for (const { id } of after.setup.players) {
      if (round.bids[id] !== previous.bids[id] || round.wins[id] !== previous.wins[id]
        || round.scores[id] !== previous.scores[id]) {
        add(round.spec.id, id);
      }
    }
  }
  return cells;
}
