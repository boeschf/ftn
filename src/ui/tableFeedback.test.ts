import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getLegalBids, replayGame } from '../game/engine';
import type { GameRecord } from '../game/types';
import { feedbackCells } from './tableFeedback';

function game(): GameRecord {
  return createGame({
    players: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })),
    maxCards: 2,
    oneCardRounds: 'single',
  });
}

function announce(record: GameRecord): GameRecord {
  while (true) {
    const state = replayGame(record);
    if (state.phase !== 'announcing') return record;
    record = applyAction(record, { type: 'bid', playerId: state.nextBidderId!, value: getLegalBids(state)[0]! });
  }
}

function carriedBeef(): GameRecord {
  let record = announce(game());
  record = applyAction(record, { type: 'turn', playerIds: ['a', 'b'] });
  return applyAction(record, { type: 'turn', playerIds: ['a', 'b'] });
}

describe('affected score-table cells', () => {
  it('targets tied players even when their numerical results have not changed yet', () => {
    const record = announce(game());
    const before = replayGame(record);
    const action = { type: 'turn', playerIds: ['a', 'b'] } as const;
    const after = replayGame(applyAction(record, action));
    expect(feedbackCells(before, after, action)).toEqual([
      { roundId: before.rounds[0]!.spec.id, playerId: 'a' },
      { roundId: before.rounds[0]!.spec.id, playerId: 'b' },
    ]);
  });

  it('includes forced announcements without pulsing unchanged earlier results', () => {
    const record = applyAction(carriedBeef(), { type: 'bid', playerId: 'a', value: 1 });
    const before = replayGame(record);
    const action = { type: 'bid', playerId: 'b', value: 0 } as const;
    const after = replayGame(applyAction(record, action));
    expect(after.rounds[1]!.bids).toEqual({ a: 1, b: 0, c: 0, d: 1 });
    expect(feedbackCells(before, after, action)).toEqual(['b', 'c', 'd'].map((playerId) => ({
      roundId: before.rounds[1]!.spec.id, playerId,
    })));
  });

  it('highlights original-round beef settlements once and leaves untouched or empty future cells alone', () => {
    const record = announce(carriedBeef());
    const before = replayGame(record);
    const action = { type: 'turn', playerIds: ['a'] } as const;
    const after = replayGame(applyAction(record, action));
    const cells = feedbackCells(before, after, action);
    expect(cells).toHaveLength(6);
    expect(cells).toEqual(expect.arrayContaining([
      ...['a', 'b'].map((playerId) => ({ roundId: before.rounds[0]!.spec.id, playerId })),
      ...['a', 'b', 'c', 'd'].map((playerId) => ({ roundId: before.rounds[1]!.spec.id, playerId })),
    ]));
    expect(cells.filter((cell) => cell.roundId === after.rounds[2]!.spec.id)).toEqual([]);
  });

  it('marks all original pool rows for a repeated final draw without inventing a Stich', () => {
    let record = game();
    while (replayGame(record).phase !== 'final-draw') {
      record = applyAction(announce(record), { type: 'turn', playerIds: ['a', 'b'] });
    }
    const before = replayGame(record);
    const action = { type: 'draw', playerIds: ['a', 'b'] } as const;
    const after = replayGame(applyAction(record, action));
    expect(feedbackCells(before, after, action)).toEqual(before.rounds.flatMap((round) =>
      ['a', 'b'].map((playerId) => ({ roundId: round.spec.id, playerId })),
    ));
    expect(after.rounds.map((round) => round.turnsPlayed)).toEqual(before.rounds.map((round) => round.turnsPlayed));
  });
});
