import { GameRuleError } from './errors';
import type { GameSetup } from './types';

function validatePlayerCount(playerCount: number): void {
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 18) {
    throw new GameRuleError('Player count must be an integer from 2 through 18.');
  }
}

export function defaultMaxCards(playerCount: number): number {
  validatePlayerCount(playerCount);
  return Math.min(6, Math.floor(36 / playerCount));
}

export function validateSetup(setup: GameSetup): GameSetup {
  if (typeof setup !== 'object' || setup === null || !Array.isArray(setup.players)) {
    throw new GameRuleError('Setup must contain an ordered player list.');
  }
  validatePlayerCount(setup.players.length);

  const ids = new Set<string>();
  const players = Array.from(setup.players, (player) => {
    if (
      typeof player !== 'object' || player === null ||
      typeof player.id !== 'string' || typeof player.name !== 'string'
    ) {
      throw new GameRuleError('Each player must have a string ID and name.');
    }
    const id = player.id.trim();
    const name = player.name.trim();
    if (id.length === 0 || name.length === 0) {
      throw new GameRuleError('Player IDs and names must not be blank.');
    }
    if (ids.has(id)) {
      throw new GameRuleError('Player IDs must be unique.');
    }
    ids.add(id);
    return { id, name };
  });

  const limit = Math.floor(36 / players.length);
  if (!Number.isInteger(setup.maxCards) || setup.maxCards < 2 || setup.maxCards > limit) {
    throw new GameRuleError(`Maximum cards must be an integer from 2 through ${limit}.`);
  }
  if (setup.oneCardRounds !== 'single' && setup.oneCardRounds !== 'per-player') {
    throw new GameRuleError('One-card rounds must be single or per-player.');
  }
  return { players, maxCards: setup.maxCards, oneCardRounds: setup.oneCardRounds };
}
