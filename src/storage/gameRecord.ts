import { replayGame } from '../game/engine';
import type { GameRecord } from '../game/types';

function hasKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

/** Reject extra persisted state as well as invalid rules/history; never repair a save. */
function validateRecord(value: unknown): GameRecord {
  if (!hasKeys(value, ['saveVersion', 'rulesVersion', 'scheduleVersion', 'setup', 'schedule', 'actions'])
    || !hasKeys(value.setup, ['players', 'maxCards', 'oneCardRounds'])
    || !Array.isArray(value.setup.players)
    || !value.setup.players.every((player: unknown) => hasKeys(player, ['id', 'name']))
    || !Array.isArray(value.schedule)
    || !value.schedule.every((round: unknown) => hasKeys(round, ['id', 'index', 'cards', 'kind', 'starterId', 'order']))
    || !Array.isArray(value.actions)
    || !value.actions.every((action: unknown) => {
      if (typeof action !== 'object' || action === null || !('type' in action)) return false;
      return hasKeys(action, action.type === 'bid' ? ['type', 'playerId', 'value'] : ['type', 'playerIds']);
    })) {
    throw new Error('The saved data is not a canonical game record.');
  }
  // Runtime validation belongs to the engine, including versions, setup, schedule and every action.
  const game = value as unknown as GameRecord;
  replayGame(game);
  return game;
}

export function decodeGameRecord(raw: string): GameRecord {
  const value: unknown = JSON.parse(raw);
  return validateRecord(value);
}

export function encodeGameRecord(game: GameRecord): string {
  return JSON.stringify(validateRecord(game));
}
