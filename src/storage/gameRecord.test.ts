import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getLegalBids, replayGame, undoGame } from '../game/engine';
import type { GameRecord } from '../game/types';
import { decodeGameRecord, encodeGameRecord } from './gameRecord';

function freshGame(): GameRecord {
  return createGame({
    players: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase() })),
    maxCards: 2,
    oneCardRounds: 'single',
  });
}

function announce(game: GameRecord): GameRecord {
  while (true) {
    const state = replayGame(game);
    if (state.phase !== 'announcing') return game;
    game = applyAction(game, { type: 'bid', playerId: state.nextBidderId!, value: getLegalBids(state)[0]! });
  }
}

function roundtrip(game: GameRecord): void {
  const restored = decodeGameRecord(encodeGameRecord(game));
  expect(restored).toEqual(game);
  expect(replayGame(restored)).toEqual(replayGame(game));
  expect(replayGame(undoGame(restored))).toEqual(replayGame(undoGame(game)));
}

describe('canonical saved game boundary', () => {
  it('preserves bidding, carried beef, final draws, completion and undo through JSON', () => {
    let game = applyAction(freshGame(), { type: 'bid', playerId: 'a', value: 1 });
    roundtrip(game);
    game = announce(game);
    game = applyAction(game, { type: 'turn', playerIds: ['a', 'b'] });
    game = applyAction(game, { type: 'turn', playerIds: ['a', 'b'] });
    expect(replayGame(game).phase).toBe('announcing');
    expect(replayGame(game).beef?.eligibleIds).toEqual(['a', 'b']);
    roundtrip(game);
    while (replayGame(game).phase !== 'final-draw') {
      game = announce(game);
      game = applyAction(game, { type: 'turn', playerIds: ['a', 'b'] });
    }
    roundtrip(game);
    game = applyAction(game, { type: 'draw', playerIds: ['b'] });
    expect(replayGame(game).phase).toBe('complete');
    roundtrip(game);
    expect(replayGame(undoGame(decodeGameRecord(encodeGameRecord(game)))).phase).toBe('final-draw');
  });

  it.each(['null', 'false', '[]', '{}', '{', '"game"'])('rejects malformed or non-record JSON: %s', (raw) => {
    expect(() => decodeGameRecord(raw)).toThrow();
  });

  it.each(['saveVersion', 'rulesVersion', 'scheduleVersion'])('rejects unsupported %s without migration', (key) => {
    expect(() => decodeGameRecord(JSON.stringify({ ...freshGame(), [key]: 2 }))).toThrow();
  });

  it('delegates invalid setup, generated schedule and action history to replay validation', () => {
    const game = freshGame();
    const cases: unknown[] = [
      { ...game, setup: { ...game.setup, maxCards: 99 } },
      { ...game, setup: { ...game.setup, players: [{ id: 'a', name: '' }, { id: 'b', name: 'B' }] } },
      { ...game, schedule: game.schedule.map((round, index) => index === 0 ? { ...round, cards: 1 } : round) },
      { ...game, actions: [{ type: 'turn', playerIds: ['a'] }] },
      { ...game, actions: [{ type: 'bid', playerId: 'b', value: 0 }] },
      { ...game, actions: [{ type: 'unknown', playerIds: ['a'] }] },
    ];
    for (const value of cases) expect(() => decodeGameRecord(JSON.stringify(value))).toThrow();
  });

  it('does not accept or silently strip independently persisted derived fields', () => {
    const game = freshGame();
    for (const value of [
      { ...game, totals: { a: 100 } },
      { ...game, setup: { ...game.setup, phase: 'complete' } },
      { ...game, schedule: game.schedule.map((round) => ({ ...round, scores: {} })) },
      { ...game, actions: [{ type: 'bid', playerId: 'a', value: 0, score: 7 }] },
    ]) expect(() => decodeGameRecord(JSON.stringify(value))).toThrow();
    expect(() => encodeGameRecord({ ...game, scores: {} } as GameRecord)).toThrow();
  });
});
