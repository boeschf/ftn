import { describe, expect, it } from 'vitest';
import { GameRuleError } from './errors';
import { defaultMaxCards, validateSetup } from './setup';
import type { GameSetup } from './types';

function setup(playerCount = 4): GameSetup {
  return {
    players: Array.from({ length: playerCount }, (_, index) => ({
      id: `player-${index}`,
      name: `Player ${index + 1}`,
    })),
    maxCards: 2,
    oneCardRounds: 'single',
  };
}

function unchecked(value: unknown): GameSetup {
  return value as GameSetup;
}

describe('validateSetup', () => {
  it('accepts every allowed player count and maximum-card boundary', () => {
    for (let count = 2; count <= 18; count += 1) {
      for (let maxCards = 2; maxCards <= Math.floor(36 / count); maxCards += 1) {
        for (const oneCardRounds of ['single', 'per-player'] as const) {
          const input = { ...setup(count), maxCards, oneCardRounds };
          expect(validateSetup(input)).toEqual(input);
        }
      }
    }
  });

  it('normalizes whitespace and copies the setup, players, and each player', () => {
    const input = {
      ...setup(2),
      players: [{ id: ' first ', name: '  Same name  ' }, { id: 'second', name: ' Same name ' }],
    };
    const output = validateSetup(input);
    expect(output).toEqual({
      ...input,
      players: [{ id: 'first', name: 'Same name' }, { id: 'second', name: 'Same name' }],
    });
    expect(output).not.toBe(input);
    expect(output.players).not.toBe(input.players);
    output.players.forEach((player, index) => expect(player).not.toBe(input.players[index]));
    expect(input.players[0]).toEqual({ id: ' first ', name: '  Same name  ' });
  });

  it('allows repeated names and arbitrary distinct IDs, including prototype property names', () => {
    const players = ['__proto__', 'constructor', 'toString', 'a/b:custom-id'].map((id) => ({ id, name: 'Alex' }));
    expect(validateSetup({ ...setup(), players }).players).toEqual(players);
  });

  it.each([0, 1, 19])('rejects %i players', (count) => {
    expect(() => validateSetup(setup(count))).toThrow(GameRuleError);
  });

  it.each([null, undefined, {}, { players: null }, { players: {} }])('rejects malformed setup %j', (input) => {
    expect(() => validateSetup(unchecked(input))).toThrow(GameRuleError);
  });

  it.each([null, undefined, {}, { id: 1, name: 'A' }, { id: 'a', name: 1 },
    { id: '', name: 'A' }, { id: ' \t ', name: 'A' }, { id: 'a', name: '' }, { id: 'a', name: '\n ' },
  ])('rejects malformed or blank player %j', (player) => {
    expect(() => validateSetup(unchecked({ ...setup(2), players: [player, { id: 'b', name: 'B' }] })))
      .toThrow(GameRuleError);
  });

  it('rejects sparse player lists', () => {
    expect(() => validateSetup({ ...setup(2), players: Array(2) })).toThrow(GameRuleError);
  });

  it('rejects duplicate IDs after trimming even when names differ', () => {
    expect(() => validateSetup({
      ...setup(2),
      players: [{ id: 'same', name: 'A' }, { id: ' same ', name: 'B' }],
    })).toThrow(GameRuleError);
  });

  it.each([NaN, Infinity, -Infinity, -1, 0, 1, 2.5, 10, '2', null, undefined])(
    'rejects invalid four-player maximum %j', (maxCards) => {
      expect(() => validateSetup(unchecked({ ...setup(), maxCards }))).toThrow(GameRuleError);
    },
  );

  it('applies the deck limit for eighteen players', () => {
    expect(() => validateSetup({ ...setup(18), maxCards: 3 })).toThrow(GameRuleError);
  });

  it.each(['', 'all', 'SINGLE', 1, null, undefined])('rejects invalid variant %j', (oneCardRounds) => {
    expect(() => validateSetup(unchecked({ ...setup(), oneCardRounds }))).toThrow(GameRuleError);
  });
});

describe('defaultMaxCards', () => {
  it('clamps the default to six cards and the deck capacity', () => {
    for (let count = 2; count <= 18; count += 1) {
      expect(defaultMaxCards(count)).toBe(Math.min(6, Math.floor(36 / count)));
    }
    expect(defaultMaxCards(6)).toBe(6);
    expect(defaultMaxCards(7)).toBe(5);
    expect(defaultMaxCards(18)).toBe(2);
  });

  it.each([0, 1, 19, -1, 2.5, NaN, Infinity, -Infinity, '4', null, undefined])(
    'rejects invalid player count %j', (count) => {
      expect(() => defaultMaxCards(count as number)).toThrow(GameRuleError);
    },
  );
});
