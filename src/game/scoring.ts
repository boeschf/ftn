import { GameRuleError } from './errors';

export function scoreRound(bid: number, won: number): number {
  if (!Number.isInteger(bid) || bid < 0 || !Number.isInteger(won) || won < 0) {
    throw new GameRuleError('Announcements and achieved Stiche must be nonnegative integers.');
  }
  if (bid === won) return won === 0 ? 7 : won * won + 10;
  return -5 * Math.abs(won - bid);
}
