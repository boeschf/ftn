import { describe, expect, it } from 'vitest';
import { GameRuleError } from './errors';
import { scoreRound } from './scoring';

describe('scoreRound', () => {
  it.each([
    [0, 0, 7],
    [1, 1, 11],
    [2, 2, 14],
    [6, 6, 46],
    [18, 18, 334],
    [0, 1, -5],
    [1, 0, -5],
    [2, 5, -15],
    [5, 2, -15],
    [0, 18, -90],
    [18, 0, -90],
  ])('scores bid %i and won %i as %i', (bid, won, points) => {
    expect(scoreRound(bid, won)).toBe(points);
  });

  it('does not impose a setup-specific card limit on standalone scoring', () => {
    expect(scoreRound(36, 36)).toBe(1306);
    expect(scoreRound(40, 0)).toBe(-200);
  });

  it('scores exact negative zero as exact zero', () => {
    expect(scoreRound(-0, 0)).toBe(7);
  });

  it.each([-1, -0.5, 0.5, NaN, Infinity, -Infinity, '1', null, undefined])(
    'rejects invalid bid or achieved value %j', (value) => {
      expect(() => scoreRound(value as number, 0)).toThrow(GameRuleError);
      expect(() => scoreRound(0, value as number)).toThrow(GameRuleError);
    },
  );
});
