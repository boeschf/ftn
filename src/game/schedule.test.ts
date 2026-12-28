import { describe, expect, it } from 'vitest';
import { GameRuleError } from './errors';
import { generateSchedule } from './schedule';
import type { GameSetup } from './types';

function setup(playerCount: number, maxCards: number, oneCardRounds: GameSetup['oneCardRounds']): GameSetup {
  return {
    players: Array.from({ length: playerCount }, (_, index) => ({ id: `p${index}`, name: 'Same name' })),
    maxCards,
    oneCardRounds,
  };
}

const configurations: GameSetup[] = [];
for (let count = 2; count <= 18; count += 1) {
  for (let maxCards = 2; maxCards <= Math.floor(36 / count); maxCards += 1) {
    for (const variant of ['single', 'per-player'] as const) {
      configurations.push(setup(count, maxCards, variant));
    }
  }
}

describe('generateSchedule version 1', () => {
  it.each(configurations)('preserves counts, gaps, order, and rotations for %j', (configuration) => {
    const rounds = generateSchedule(configuration);
    const { maxCards, players, oneCardRounds } = configuration;
    const oneCardCount = oneCardRounds === 'single' ? 1 : players.length;
    const normalCards = [
      ...Array.from({ length: maxCards - 1 }, (_, index) => maxCards - index),
      ...Array.from({ length: maxCards - 1 }, (_, index) => index + 2),
    ];
    expect(rounds).toHaveLength(normalCards.length + oneCardCount);
    expect(rounds.filter((round) => round.kind === 'normal').map((round) => round.cards)).toEqual(normalCards);
    expect(rounds.filter((round) => round.kind === 'one-card')).toHaveLength(oneCardCount);
    expect(rounds[0]!.cards).toBe(maxCards);
    expect(rounds[rounds.length - 1]!.cards).toBe(maxCards);
    expect(new Set(rounds.map((round) => round.id)).size).toBe(rounds.length);

    const gapCounts = Array<number>(normalCards.length - 1).fill(0);
    let normalSeen = 0;
    let oneCardSeen = 0;
    rounds.forEach((round, index) => {
      expect(round.index).toBe(index);
      expect(round.id).toBe(`round-${index + 1}`);
      expect(round.kind).toBe(round.cards === 1 ? 'one-card' : 'normal');
      const categoryIndex = round.kind === 'normal' ? normalSeen : oneCardSeen;
      const expectedOrder = players.map((_, offset) => players[(categoryIndex + offset) % players.length]!.id);
      expect(round.starterId).toBe(expectedOrder[0]);
      expect(round.order).toEqual(expectedOrder);
      if (round.kind === 'normal') normalSeen += 1;
      else {
        expect(normalSeen).toBeGreaterThan(0);
        expect(normalSeen).toBeLessThan(normalCards.length);
        gapCounts[normalSeen - 1] = gapCounts[normalSeen - 1]! + 1;
        oneCardSeen += 1;
      }
    });
    expect(gapCounts[maxCards - 2]).toBeGreaterThanOrEqual(1);
    expect(Math.max(...gapCounts) - Math.min(...gapCounts)).toBeLessThanOrEqual(1);
    if (oneCardCount <= gapCounts.length) expect(Math.max(...gapCounts)).toBe(1);
    expect(generateSchedule(configuration)).toEqual(rounds);
  });

  it('matches the documented four-player six-card schedule', () => {
    const rounds = generateSchedule(setup(4, 6, 'per-player'));
    expect(rounds.map((round) => round.cards)).toEqual([6, 5, 1, 4, 3, 2, 1, 2, 1, 3, 4, 1, 5, 6]);
    expect(rounds.filter((round) => round.kind === 'normal').map((round) => round.starterId))
      .toEqual(['p0', 'p1', 'p2', 'p3', 'p0', 'p1', 'p2', 'p3', 'p0', 'p1']);
    expect(rounds.filter((round) => round.kind === 'one-card').map((round) => round.starterId))
      .toEqual(['p0', 'p1', 'p2', 'p3']);
  });

  it('matches the documented single central one-card schedule', () => {
    expect(generateSchedule(setup(4, 6, 'single')).map((round) => round.cards))
      .toEqual([6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6]);
  });

  it('keeps consecutive one-card rotation independent and wraps cyclic announcement order', () => {
    const rounds = generateSchedule(setup(4, 2, 'per-player'));
    expect(rounds.map((round) => round.cards)).toEqual([2, 1, 1, 1, 1, 2]);
    expect(rounds.map((round) => round.starterId)).toEqual(['p0', 'p0', 'p1', 'p2', 'p3', 'p1']);
    expect(rounds[4]!.order).toEqual(['p3', 'p0', 'p1', 'p2']);
    expect(rounds[5]!.order).toEqual(['p1', 'p2', 'p3', 'p0']);
  });

  it('breaks equal-distance gap ties toward the lower gap', () => {
    expect(generateSchedule(setup(3, 4, 'per-player')).map((round) => round.cards))
      .toEqual([4, 1, 3, 2, 1, 2, 1, 3, 4]);
  });

  it('does not mutate the setup or share emitted orders between rounds or calls', () => {
    const configuration = setup(4, 6, 'per-player');
    const original = structuredClone(configuration);
    const first = generateSchedule(configuration);
    const second = generateSchedule(configuration);
    expect(configuration).toEqual(original);
    expect(first).not.toBe(second);
    expect(first[0]!.order).not.toBe(second[0]!.order);
    expect(first[0]!.order).not.toBe(first[1]!.order);
  });

  it('preserves arbitrary player IDs and repeated display names', () => {
    const configuration: GameSetup = {
      ...setup(2, 2, 'per-player'),
      players: [{ id: '__proto__', name: 'Alex' }, { id: 'constructor', name: 'Alex' }],
    };
    expect(generateSchedule(configuration).map((round) => round.order)).toEqual([
      ['__proto__', 'constructor'], ['__proto__', 'constructor'],
      ['constructor', '__proto__'], ['constructor', '__proto__'],
    ]);
  });

  it('rejects invalid setup instead of generating a partial schedule', () => {
    expect(() => generateSchedule(setup(19, 2, 'single'))).toThrow(GameRuleError);
    expect(() => generateSchedule(setup(4, 10, 'single'))).toThrow(GameRuleError);
  });
});
