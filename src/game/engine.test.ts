import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getLegalBids, projectTable, replayGame, undoGame } from './engine';
import { GameRuleError } from './errors';
import type { GameAction, GameRecord, GameSetup, GameState } from './types';

function setup(count = 4, maxCards = 2, oneCardRounds: GameSetup['oneCardRounds'] = 'single'): GameSetup {
  return {
    players: Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler ${i + 1}` })),
    maxCards,
    oneCardRounds,
  };
}

function announce(game: GameRecord): GameRecord {
  while (true) {
    const state = replayGame(game);
    if (state.phase !== 'announcing') return game;
    game = applyAction(game, { type: 'bid', playerId: state.nextBidderId!, value: getLegalBids(state)[0]! });
  }
}

function turn(game: GameRecord, ...playerIds: string[]): GameRecord {
  return applyAction(game, { type: 'turn', playerIds });
}

function bid(game: GameRecord, playerId: string, value: number): GameRecord {
  return applyAction(game, { type: 'bid', playerId, value });
}

function carriedBeef(oneCardRounds: GameSetup['oneCardRounds'] = 'single'): GameRecord {
  let game = announce(createGame(setup(4, 2, oneCardRounds)));
  game = turn(game, 'p1', 'p2');
  return turn(game, 'p1', 'p2');
}

function expectConservation(state: GameState): void {
  const played = state.rounds.reduce((sum, round) => sum + round.turnsPlayed, 0);
  const assigned = state.rounds.reduce((sum, round) => sum + Object.values(round.wins).reduce((a, b) => a + b, 0), 0);
  const pending = Object.values(state.beef?.pending ?? {}).reduce((a, b) => a + b, 0);
  expect(assigned + pending).toBe(played);
  for (const round of state.rounds) {
    expect(Object.values(round.wins).reduce((a, b) => a + b, 0) + (state.beef?.pending[round.spec.id] ?? 0))
      .toBe(round.turnsPlayed);
  }
}

function rejected(game: GameRecord, action: GameAction): void {
  const before = JSON.stringify(game);
  expect(() => applyAction(game, action)).toThrow(GameRuleError);
  expect(JSON.stringify(game)).toBe(before);
}

describe('announcements and phase restrictions', () => {
  it('requires the cyclic bidder, prevents illegal bids, and forbids premature outcomes', () => {
    let game = createGame(setup(3));
    expect(replayGame(game).rounds.map((round) => round.scores)).toEqual([
      { p1: null, p2: null, p3: null },
      { p1: null, p2: null, p3: null },
      { p1: null, p2: null, p3: null },
    ]);
    rejected(game, { type: 'bid', playerId: 'p2', value: 0 });
    rejected(game, { type: 'bid', playerId: 'p1', value: -1 });
    rejected(game, { type: 'bid', playerId: 'p1', value: 3 });
    rejected(game, { type: 'bid', playerId: 'p1', value: 0.5 });
    rejected(game, { type: 'turn', playerIds: ['p1'] });
    game = bid(game, 'p1', 1);
    game = bid(game, 'p2', 0);
    expect(getLegalBids(replayGame(game))).toEqual([0, 2]);
    rejected(game, { type: 'bid', playerId: 'p3', value: 1 });
    game = bid(game, 'p3', 2);
    expect(replayGame(game).phase).toBe('playing');
    rejected(game, { type: 'bid', playerId: 'p3', value: 0 });
    rejected(game, { type: 'draw', playerIds: ['p1'] });
  });

  it('allows every value when earlier announcements already exceed the card count', () => {
    let game = createGame(setup(3));
    game = bid(game, 'p1', 2);
    game = bid(game, 'p2', 2);
    expect(getLegalBids(replayGame(game))).toEqual([0, 1, 2]);
  });

  it('forces zero for excluded players and one for an excluded last player when zero is forbidden', () => {
    let game = carriedBeef();
    expect(replayGame(game).nextBidderId).toBe('p1');
    game = bid(game, 'p1', 1);
    const beforeLastManualBid = game;
    game = bid(game, 'p2', 0);
    const state = replayGame(game);
    expect(state.phase).toBe('playing');
    expect(state.rounds[1]!.bids).toEqual({ p1: 1, p2: 0, p3: 0, p4: 1 });
    expect(state.eligibleIds).toEqual(['p1', 'p2']);
    expect(game.actions.length).toBe(beforeLastManualBid.actions.length + 1);
    rejected(game, { type: 'turn', playerIds: ['p4'] });
    const restored = replayGame(undoGame(game));
    expect(restored.nextBidderId).toBe('p2');
    expect(restored.rounds[1]!.bids).toEqual({ p1: 1, p2: null, p3: null, p4: null });
  });

  it('uses zero for the excluded last player when it is legal, including an overbid total', () => {
    for (const firstBid of [0, 1]) {
      let game = carriedBeef();
      game = bid(game, 'p1', firstBid);
      game = bid(game, 'p2', firstBid);
      expect(replayGame(game).rounds[1]!.bids).toEqual({ p1: firstBid, p2: firstBid, p3: 0, p4: 0 });
    }
  });

  it('automatically skips excluded players before and between manual bidders', () => {
    let game = announce(createGame(setup()));
    game = turn(game, 'p2', 'p4');
    game = turn(game, 'p2', 'p4');
    expect(replayGame(game).rounds[1]!.bids.p1).toBe(0);
    expect(replayGame(game).nextBidderId).toBe('p2');
    game = bid(game, 'p2', 1);
    expect(replayGame(game).rounds[1]!.bids.p3).toBe(0);
    expect(replayGame(game).nextBidderId).toBe('p4');
    expect(getLegalBids(replayGame(game))).toEqual([1]);
  });
});

describe('beef attribution, eligibility, and scoring', () => {
  it('credits two old Stiche to A and one to B, then finalizes both rounds', () => {
    let game = carriedBeef();
    let state = replayGame(game);
    expect(state.rounds[0]!.scores).toEqual({ p1: null, p2: null, p3: 7, p4: 7 });
    expect(state.totals).toEqual({ p1: 0, p2: 0, p3: 7, p4: 7 });
    const pendingTable = projectTable(state);
    expect(pendingTable[0]!.status).toBe('pending');
    expect(pendingTable[0]!.cells).toEqual([
      { playerId: 'p1', bid: 0, won: 0, points: null, cumulative: 0, provisional: true },
      { playerId: 'p2', bid: 0, won: 0, points: null, cumulative: 0, provisional: true },
      { playerId: 'p3', bid: 0, won: 0, points: 7, cumulative: 7, provisional: false },
      { playerId: 'p4', bid: 0, won: 0, points: 7, cumulative: 7, provisional: false },
    ]);
    expect(pendingTable[2]!.cells.every((cell) => cell.bid === null && cell.won === null && cell.cumulative === null)).toBe(true);
    game = bid(game, 'p1', 1);
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 7, p4: 7 });
    game = bid(game, 'p2', 0);
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 7, p4: 7 });
    game = turn(game, 'p1');
    state = replayGame(game);
    expect(state.rounds[0]!.wins).toEqual({ p1: 2, p2: 0, p3: 0, p4: 0 });
    expect(state.rounds[1]!.wins).toEqual({ p1: 1, p2: 0, p3: 0, p4: 0 });
    expect(state.rounds[0]!.scores).toEqual({ p1: -10, p2: 7, p3: 7, p4: 7 });
    expect(state.rounds[1]!.scores).toEqual({ p1: 11, p2: 7, p3: 7, p4: -5 });
    expect(state.totals).toEqual({ p1: 1, p2: 14, p3: 14, p4: 2 });
    expect(state.eligibleIds).toEqual(['p1', 'p2', 'p3', 'p4']);
    const table = projectTable(state);
    expect(table[0]!.cells[0]!.cumulative).toBe(-10);
    expect(table[1]!.cells[0]!.cumulative).toBe(1);
    expect(table[1]!.cells.every((cell) => !cell.provisional)).toBe(true);
    expectConservation(state);
  });

  it('narrows the tied subset and rejects dropped, unknown, duplicate, and empty choices', () => {
    let game = announce(createGame(setup(4, 3)));
    game = turn(game, 'p1', 'p2', 'p3');
    game = turn(game, 'p1', 'p2');
    rejected(game, { type: 'turn', playerIds: ['p3'] });
    rejected(game, { type: 'turn', playerIds: ['p1', 'p4'] });
    rejected(game, { type: 'turn', playerIds: ['p1', 'p1'] });
    rejected(game, { type: 'turn', playerIds: [] });
    rejected(game, { type: 'turn', playerIds: ['unknown'] });
    const narrowed = game;
    game = turn(game, 'p2');
    const state = replayGame(game);
    expect(state.rounds[0]!.wins.p2).toBe(3);
    expect(state.rounds[0]!.wins.p3).toBe(0);
    expect(state.beef).toBeNull();
    const restored = replayGame(undoGame(narrowed));
    expect(restored.beef?.eligibleIds).toEqual(['p1', 'p2', 'p3']);
    expectConservation(state);
  });

  it('restores full eligibility on the next turn after resolution within a round', () => {
    let game = announce(createGame(setup(4, 3)));
    game = turn(game, 'p1', 'p2');
    expect(replayGame(game).rounds[0]!.scores).toEqual({ p1: null, p2: null, p3: null, p4: null });
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 0, p4: 0 });
    game = turn(game, 'p1');
    expect(replayGame(game).rounds[0]!.scores).toEqual({ p1: null, p2: null, p3: null, p4: null });
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 0, p4: 0 });
    game = turn(game, 'p4');
    expect(replayGame(game).rounds[0]!.wins).toEqual({ p1: 2, p2: 0, p3: 0, p4: 1 });
    expect(replayGame(game).rounds[0]!.scores).toEqual({ p1: -10, p2: 7, p3: 7, p4: -5 });
    expect(replayGame(game).totals).toEqual({ p1: -10, p2: 7, p3: 7, p4: -5 });
  });

  it('keeps all announcements manual in a multi-card round entered with beef', () => {
    let game = announce(carriedBeef());
    game = turn(game, 'p1', 'p2');
    const state = replayGame(game);
    expect(state.phase).toBe('announcing');
    expect(state.nextBidderId).toBe('p2');
    expect(state.rounds[2]!.bids).toEqual({ p1: null, p2: null, p3: null, p4: null });
    game = bid(game, 'p2', 0);
    expect(replayGame(game).nextBidderId).toBe('p3');
    game = bid(game, 'p3', 1);
    expect(replayGame(game).rounds[2]!.bids.p3).toBe(1);
  });

  it('retains original-round ownership across consecutive one-card rounds and rotates their order', () => {
    let game = carriedBeef('per-player');
    for (let roundIndex = 1; roundIndex <= 4; roundIndex += 1) {
      const before = replayGame(game);
      expect(before.roundIndex).toBe(roundIndex);
      expect(before.rounds[roundIndex]!.spec.starterId).toBe(`p${roundIndex}`);
      game = announce(game);
      game = turn(game, 'p1', 'p2');
      expectConservation(replayGame(game));
    }
    game = announce(game);
    const unresolved = game;
    game = turn(game, 'p2');
    const state = replayGame(game);
    expect(state.rounds.map((round) => round.wins.p2)).toEqual([2, 1, 1, 1, 1, 1]);
    expect(state.rounds.at(-1)!.turnsPlayed).toBe(1);
    expect(state.rounds.at(-1)!.scores).toEqual({ p1: null, p2: null, p3: null, p4: null });
    expectConservation(state);
    expect(replayGame(undoGame(game))).toEqual(replayGame(unresolved));
    game = turn(game, 'p3');
    expect(replayGame(game).phase).toBe('complete');
    expect(replayGame(game).rounds.at(-1)!.wins.p3).toBe(1);
    expect(replayGame(game).rounds.at(-1)!.scores).toEqual({ p1: 7, p2: -5, p3: -5, p4: 7 });
    expect(replayGame(game).totals).toEqual({ p1: 42, p2: -35, p3: 30, p4: 42 });
  });

  it('settles a dropped player’s completed exact bid immediately, but not their unfinished current round', () => {
    let game = createGame(setup(4, 3));
    game = bid(game, 'p1', 0);
    game = bid(game, 'p2', 0);
    game = bid(game, 'p3', 1);
    game = bid(game, 'p4', 0);
    game = turn(game, 'p3');
    game = turn(game, 'p1', 'p2', 'p3');
    game = turn(game, 'p1', 'p2', 'p3');
    game = announce(game);
    const beforeDrop = game;
    expect(replayGame(game).rounds[0]!.scores).toEqual({ p1: null, p2: null, p3: null, p4: 7 });
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 0, p4: 7 });

    game = turn(game, 'p1', 'p2');
    const state = replayGame(game);
    expect(state.beef).toEqual({ eligibleIds: ['p1', 'p2'], pending: { 'round-1': 2, 'round-2': 1 } });
    expect(state.rounds[0]!.scores).toEqual({ p1: null, p2: null, p3: 11, p4: 7 });
    expect(state.rounds[1]!.scores).toEqual({ p1: null, p2: null, p3: null, p4: null });
    expect(state.totals).toEqual({ p1: 0, p2: 0, p3: 11, p4: 7 });
    const table = projectTable(state);
    expect(table[0]!.status).toBe('pending');
    expect(table[0]!.cells[2]).toEqual({
      playerId: 'p3', bid: 1, won: 1, points: 11, cumulative: 11, provisional: false,
    });
    expect(table[1]!.status).toBe('active');
    expect(table[1]!.cells[2]).toEqual({
      playerId: 'p3', bid: 0, won: 0, points: null, cumulative: 11, provisional: true,
    });
    const restored = replayGame(undoGame(game));
    expect(restored).toEqual(replayGame(beforeDrop));
    expect(restored.rounds[0]!.scores).toEqual({ p1: null, p2: null, p3: null, p4: 7 });
    expect(restored.totals).toEqual({ p1: 0, p2: 0, p3: 0, p4: 7 });

    game = turn(game, 'p1', 'p2');
    expect(replayGame(game).rounds[1]!.scores).toEqual({ p1: null, p2: null, p3: 7, p4: 7 });
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 18, p4: 14 });
    game = announce(game);
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 18, p4: 14 });
    expectConservation(replayGame(game));
  });

  it('keeps settled cumulative columns independent across consecutive carried one-card rounds', () => {
    let game = announce(createGame(setup(4, 2, 'per-player')));
    game = turn(game, 'p1', 'p2', 'p3', 'p4');
    game = turn(game, 'p1', 'p2', 'p3', 'p4');
    game = turn(announce(game), 'p1', 'p2', 'p3');
    let state = replayGame(game);
    expect(state.totals).toEqual({ p1: 0, p2: 0, p3: 0, p4: 14 });
    expect(projectTable(state).slice(0, 2).map((row) => row.cells.map((cell) => [
      cell.points, cell.cumulative, cell.provisional,
    ]))).toEqual([
      [[null, 0, true], [null, 0, true], [null, 0, true], [7, 7, false]],
      [[null, 0, true], [null, 0, true], [null, 0, true], [7, 14, false]],
    ]);

    game = turn(announce(game), 'p1', 'p2');
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 21, p4: 21 });
    game = turn(announce(game), 'p1', 'p2');
    game = announce(game);
    state = replayGame(game);
    expect(state.totals).toEqual({ p1: 0, p2: 0, p3: 28, p4: 28 });
    const table = projectTable(state);
    expect(table.map((row) => row.status)).toEqual(['pending', 'pending', 'pending', 'pending', 'active', 'future']);
    expect(table.slice(0, 4).map((row) => row.cells.map((cell) => [
      cell.points, cell.cumulative, cell.provisional,
    ]))).toEqual([
      [[null, 0, true], [null, 0, true], [7, 7, false], [7, 7, false]],
      [[null, 0, true], [null, 0, true], [7, 14, false], [7, 14, false]],
      [[null, 0, true], [null, 0, true], [7, 21, false], [7, 21, false]],
      [[null, 0, true], [null, 0, true], [7, 28, false], [7, 28, false]],
    ]);
    expect(table[4]!.cells).toEqual([
      { playerId: 'p1', bid: 0, won: 0, points: null, cumulative: 0, provisional: true },
      { playerId: 'p2', bid: 0, won: 0, points: null, cumulative: 0, provisional: true },
      { playerId: 'p3', bid: 0, won: 0, points: null, cumulative: 28, provisional: true },
      { playerId: 'p4', bid: 0, won: 0, points: null, cumulative: 28, provisional: true },
    ]);
    expect(table[5]!.cells).toEqual([
      { playerId: 'p1', bid: null, won: null, points: null, cumulative: null, provisional: false },
      { playerId: 'p2', bid: null, won: null, points: null, cumulative: null, provisional: false },
      { playerId: 'p3', bid: null, won: null, points: null, cumulative: null, provisional: false },
      { playerId: 'p4', bid: null, won: null, points: null, cumulative: null, provisional: false },
    ]);
    expectConservation(state);
  });
});

describe('final draws, replay, and undo', () => {
  function finalBeef(): GameRecord {
    let game = createGame(setup());
    while (replayGame(game).phase !== 'final-draw') {
      game = announce(game);
      game = turn(game, 'p1', 'p2', 'p3');
    }
    return game;
  }

  it('repeats final draws among tied subsets and awards no additional Stich', () => {
    let game = finalBeef();
    const before = replayGame(game);
    expect(before.rounds.reduce((sum, round) => sum + round.turnsPlayed, 0)).toBe(5);
    expect(before.rounds.map((round) => round.scores)).toEqual([
      { p1: null, p2: null, p3: null, p4: 7 },
      { p1: null, p2: null, p3: null, p4: 7 },
      { p1: null, p2: null, p3: null, p4: 7 },
    ]);
    expect(before.totals).toEqual({ p1: 0, p2: 0, p3: 0, p4: 21 });
    rejected(game, { type: 'turn', playerIds: ['p1'] });
    rejected(game, { type: 'draw', playerIds: ['p4'] });
    game = applyAction(game, { type: 'draw', playerIds: ['p1', 'p2'] });
    expect(replayGame(game).phase).toBe('final-draw');
    expect(replayGame(game).rounds.map((round) => round.scores)).toEqual([
      { p1: null, p2: null, p3: 7, p4: 7 },
      { p1: null, p2: null, p3: 7, p4: 7 },
      { p1: null, p2: null, p3: 7, p4: 7 },
    ]);
    expect(replayGame(game).totals).toEqual({ p1: 0, p2: 0, p3: 21, p4: 21 });
    expect(replayGame(undoGame(game))).toEqual(before);
    rejected(game, { type: 'draw', playerIds: ['p3'] });
    const unresolved = game;
    game = applyAction(game, { type: 'draw', playerIds: ['p2'] });
    const state = replayGame(game);
    expect(state.phase).toBe('complete');
    expect(state.rounds.map((round) => round.wins.p2)).toEqual([2, 1, 2]);
    expect(state.rounds.map((round) => round.scores)).toEqual([
      { p1: 7, p2: -10, p3: 7, p4: 7 },
      { p1: 7, p2: -5, p3: 7, p4: 7 },
      { p1: 7, p2: -10, p3: 7, p4: 7 },
    ]);
    expect(state.totals).toEqual({ p1: 21, p2: -25, p3: 21, p4: 21 });
    expectConservation(state);
    rejected(game, { type: 'draw', playerIds: ['p2'] });
    rejected(game, { type: 'turn', playerIds: ['p2'] });
    expect(replayGame(undoGame(game))).toEqual(replayGame(unresolved));
  });

  it('replays JSON data identically and removes all consequences when undoing across a boundary', () => {
    let game = carriedBeef();
    game = announce(game);
    const beforeResolution = game;
    game = turn(game, 'p1');
    expect(replayGame(JSON.parse(JSON.stringify(game)) as GameRecord)).toEqual(replayGame(game));
    expect(replayGame(undoGame(game))).toEqual(replayGame(beforeResolution));
    while (game.actions.length > 0) game = undoGame(game);
    expect(replayGame(game)).toEqual(replayGame(createGame(setup())));
    expect(undoGame(game)).toEqual(game);
  });

  it('owns caller-provided setup and action arrays without mutating previous records', () => {
    const input = { players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], maxCards: 2, oneCardRounds: 'single' as const };
    const initial = createGame(input);
    input.players[0]!.name = 'Changed';
    expect(initial.setup.players[0]!.name).toBe('A');
    let game = announce(initial);
    const original = JSON.stringify(game);
    const ids = ['a', 'b'];
    const next = applyAction(game, { type: 'turn', playerIds: ids });
    ids.pop();
    expect(replayGame(next).beef?.eligibleIds).toEqual(['a', 'b']);
    expect(JSON.stringify(game)).toBe(original);
    game = bid(initial, 'a', 1);
    expect(initial.actions).toEqual([]);
    expect(game.actions).toEqual([{ type: 'bid', playerId: 'a', value: 1 }]);
  });

  it('rejects unsupported versions, mismatched schedules, and illegal recorded histories', () => {
    const game = createGame(setup());
    for (const key of ['saveVersion', 'rulesVersion', 'scheduleVersion']) {
      expect(() => replayGame({ ...game, [key]: 2 } as GameRecord)).toThrow(GameRuleError);
    }
    expect(() => replayGame({ ...game, schedule: [] })).toThrow(GameRuleError);
    const broken = { ...game, schedule: game.schedule.map((round, i) => i === 0 ? { ...round, starterId: 'p2' } : round) };
    expect(() => replayGame(broken)).toThrow(GameRuleError);
    expect(() => replayGame({ ...game, actions: [{ type: 'turn', playerIds: ['p1'] }] })).toThrow(GameRuleError);
  });

  it('handles prototype-like IDs as distinct ordinary players throughout a complete game', () => {
    let game = createGame({ players: [{ id: '__proto__', name: 'A' }, { id: 'constructor', name: 'B' }], maxCards: 2, oneCardRounds: 'single' });
    while (replayGame(game).phase !== 'complete') {
      game = announce(game);
      game = turn(game, '__proto__');
    }
    const state = replayGame(game);
    expect(state.rounds.map((round) => round.wins.__proto__)).toEqual([2, 1, 2]);
    expect(state.totals.__proto__).toBe(-25);
    expect(state.totals.constructor).toBe(21);
    expectConservation(state);
  });
});

describe('complete games at deck and player-count boundaries', () => {
  it.each([
    [2, 18, 'single'],
    [2, 18, 'per-player'],
    [18, 2, 'per-player'],
    [4, 6, 'per-player'],
  ] as const)('settles a mixed-outcome game with %i players and maximum %i (%s)', (players, maximum, variant) => {
    let game = createGame(setup(players, maximum, variant));
    let step = 0;
    while (true) {
      game = announce(game);
      const state = replayGame(game);
      if (state.phase === 'complete') break;
      const eligible = state.eligibleIds;
      const tied = step % 3 === 0;
      const ids = tied
        ? eligible.slice(0, Math.min(3, eligible.length))
        : [eligible[step % eligible.length]!];
      game = applyAction(game, { type: state.phase === 'final-draw' ? 'draw' : 'turn', playerIds: ids });
      expectConservation(replayGame(game));
      step += 1;
      expect(step).toBeLessThan(500);
    }
    const state = replayGame(game);
    expect(state.beef).toBeNull();
    for (const round of state.rounds) {
      expect(round.turnsPlayed).toBe(round.spec.cards);
      expect(Object.values(round.wins).reduce((a, b) => a + b, 0)).toBe(round.spec.cards);
      expect(Object.values(round.bids).reduce<number>((a, b) => a + b!, 0)).not.toBe(round.spec.cards);
    }
    for (const { id } of state.setup.players) {
      expect(state.totals[id]).toBe(state.rounds.reduce((sum, round) => sum + round.scores[id]!, 0));
    }
    expect(projectTable(state).every((row) => row.status === 'final' && row.cells.every((cell) => !cell.provisional))).toBe(true);
    expect(replayGame(JSON.parse(JSON.stringify(game)) as GameRecord)).toEqual(state);
  });
});
