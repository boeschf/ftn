import { GameRuleError } from './errors';
import { generateSchedule } from './schedule';
import { scoreRound } from './scoring';
import { validateSetup } from './setup';
import type {
  GameAction,
  GameRecord,
  GameSetup,
  GameState,
  RoundSpec,
  TableRow,
} from './types';

type MutableRound = {
  spec: RoundSpec;
  bids: Record<string, number | null>;
  wins: Record<string, number>;
  turnsPlayed: number;
  scores: Record<string, number | null>;
};

type MutableState = {
  setup: GameSetup;
  phase: GameState['phase'];
  roundIndex: number;
  rounds: MutableRound[];
  beef: { eligibleIds: string[]; pending: Record<string, number> } | null;
  nextBidderId: string | null;
  eligibleIds: string[];
  totals: Record<string, number>;
};

function playerValues<T>(setup: GameSetup, value: T): Record<string, T> {
  return Object.fromEntries(setup.players.map(({ id }) => [id, value]));
}

function currentRound(state: MutableState): MutableRound {
  const round = state.rounds[state.roundIndex];
  if (!round) throw new GameRuleError('There is no current round.');
  return round;
}

function legalBids(state: GameState): number[] {
  if (state.phase !== 'announcing' || state.nextBidderId === null) return [];
  const round = state.rounds[state.roundIndex]!;
  const total = Object.values(round.bids).reduce<number>((sum, bid) => sum + (bid ?? 0), 0);
  const isLast = round.spec.order.at(-1) === state.nextBidderId;
  return Array.from({ length: round.spec.cards + 1 }, (_, value) => value).filter(
    (value) => !isLast || total + value !== round.spec.cards,
  );
}

/** Legal choices for the next manual announcement, never for a future player. */
export function getLegalBids(state: GameState): readonly number[] {
  return legalBids(state);
}

function advanceAnnouncements(state: MutableState): void {
  const round = currentRound(state);
  while (state.phase === 'announcing') {
    const next = round.spec.order.find((id) => round.bids[id] === null);
    if (next === undefined) {
      state.phase = 'playing';
      state.nextBidderId = null;
      return;
    }
    state.nextBidderId = next;
    if (round.spec.cards !== 1 || !state.beef || state.beef.eligibleIds.includes(next)) {
      return;
    }
    // Excluded players announce zero unless the last-player restriction forbids it.
    round.bids[next] = legalBids(state).includes(0) ? 0 : 1;
  }
}

function refreshScores(state: MutableState): void {
  for (const round of state.rounds) {
    if (round.turnsPlayed !== round.spec.cards) continue;
    const pendingEligibleIds = state.beef?.pending[round.spec.id] ? state.beef.eligibleIds : null;
    for (const { id } of state.setup.players) {
      if (round.scores[id] !== null || pendingEligibleIds?.includes(id)) continue;
      const score = scoreRound(round.bids[id]!, round.wins[id]!);
      round.scores[id] = score;
      // Finalized personal scores cannot change; undo starts a fresh replay.
      state.totals[id]! += score;
    }
  }
  state.eligibleIds = state.beef
    ? [...state.beef.eligibleIds]
    : state.setup.players.map(({ id }) => id);
}

function initialState(setup: GameSetup, schedule: readonly RoundSpec[]): MutableState {
  const state: MutableState = {
    setup,
    phase: 'announcing',
    roundIndex: 0,
    rounds: schedule.map((spec) => ({
      spec,
      bids: playerValues<number | null>(setup, null),
      wins: playerValues(setup, 0),
      turnsPlayed: 0,
      scores: playerValues<number | null>(setup, null),
    })),
    beef: null,
    nextBidderId: null,
    eligibleIds: setup.players.map(({ id }) => id),
    totals: playerValues(setup, 0),
  };
  advanceAnnouncements(state);
  return state;
}

function validateOutcome(state: MutableState, ids: readonly string[]): void {
  if (!Array.isArray(ids) || ids.length === 0 || new Set(ids).size !== ids.length) {
    throw new GameRuleError('Choose a winner or at least two distinct tied players.');
  }
  if (ids.some((id) => typeof id !== 'string' || !state.eligibleIds.includes(id))) {
    throw new GameRuleError('Only eligible players can win or remain in beef.');
  }
}

function awardPool(state: MutableState, winnerId: string, pending: Record<string, number>): void {
  for (const round of state.rounds) {
    const count = pending[round.spec.id] ?? 0;
    round.wins[winnerId]! += count;
  }
  state.beef = null;
}

function transition(state: MutableState, action: GameAction): void {
  if (!action || typeof action !== 'object') throw new GameRuleError('Invalid game action.');
  const round = currentRound(state);
  switch (action.type) {
    case 'bid': {
      if (state.phase !== 'announcing' || action.playerId !== state.nextBidderId) {
        throw new GameRuleError('Only the next announcing player can enter a bid.');
      }
      if (!Number.isInteger(action.value) || !legalBids(state).includes(action.value)) {
        throw new GameRuleError('This announcement is not allowed.');
      }
      round.bids[action.playerId] = action.value;
      advanceAnnouncements(state);
      break;
    }
    case 'turn': {
      if (state.phase !== 'playing' || round.turnsPlayed >= round.spec.cards) {
        throw new GameRuleError('Record turns only after announcements and within the round.');
      }
      validateOutcome(state, action.playerIds);
      const pending = { ...state.beef?.pending };
      pending[round.spec.id] = (pending[round.spec.id] ?? 0) + 1;
      round.turnsPlayed += 1;
      if (action.playerIds.length === 1) {
        awardPool(state, action.playerIds[0]!, pending);
      } else {
        state.beef = { eligibleIds: [...action.playerIds], pending };
      }
      if (round.turnsPlayed === round.spec.cards) {
        if (state.roundIndex + 1 < state.rounds.length) {
          state.roundIndex += 1;
          state.phase = 'announcing';
          advanceAnnouncements(state);
        } else {
          state.phase = state.beef ? 'final-draw' : 'complete';
        }
      }
      break;
    }
    case 'draw': {
      if (state.phase !== 'final-draw' || !state.beef) {
        throw new GameRuleError('Draw cards only to resolve beef after the final round.');
      }
      validateOutcome(state, action.playerIds);
      if (action.playerIds.length === 1) {
        awardPool(state, action.playerIds[0]!, state.beef.pending);
        state.phase = 'complete';
      } else {
        state.beef.eligibleIds = [...action.playerIds];
      }
      break;
    }
    default:
      throw new GameRuleError('Unknown game action.');
  }
  refreshScores(state);
}

function sameSchedule(actual: readonly RoundSpec[], expected: readonly RoundSpec[]): boolean {
  return Array.isArray(actual) && actual.length === expected.length && expected.every((round, i) => {
    const saved = actual[i];
    return saved !== null && typeof saved === 'object' && saved.id === round.id
      && saved.index === round.index && saved.cards === round.cards && saved.kind === round.kind
      && saved.starterId === round.starterId && Array.isArray(saved.order)
      && saved.order.length === round.order.length
      && saved.order.every((id: string, j: number) => id === round.order[j]);
  });
}

/** Rebuild all derived state. Unsupported versions or illegal histories are rejected. */
export function replayGame(game: GameRecord): GameState {
  if (!game || game.saveVersion !== 1 || game.rulesVersion !== 1 || game.scheduleVersion !== 1) {
    throw new GameRuleError('Unsupported game version.');
  }
  const setup = validateSetup(game.setup);
  const schedule = generateSchedule(setup);
  if (!sameSchedule(game.schedule, schedule)) throw new GameRuleError('The saved schedule does not match its setup.');
  if (!Array.isArray(game.actions)) throw new GameRuleError('The action history must be an array.');
  const state = initialState(setup, schedule);
  for (const action of game.actions) transition(state, action);
  return state;
}

export function createGame(setup: GameSetup): GameRecord {
  const normalized = validateSetup(setup);
  return {
    saveVersion: 1,
    rulesVersion: 1,
    scheduleVersion: 1,
    setup: normalized,
    schedule: generateSchedule(normalized),
    actions: [],
  };
}

function copyAction(action: GameAction): GameAction {
  return action.type === 'bid'
    ? { type: 'bid', playerId: action.playerId, value: action.value }
    : { type: action.type, playerIds: [...action.playerIds] };
}

/** Validate before recording; the original game remains unchanged on success or error. */
export function applyAction(game: GameRecord, action: GameAction): GameRecord {
  const state = replayGame(game) as MutableState;
  transition(state, action);
  return { ...game, actions: [...game.actions, copyAction(action)] };
}

/** Forced bids and automatic round changes disappear with their triggering user action. */
export function undoGame(game: GameRecord): GameRecord {
  replayGame(game);
  return { ...game, actions: game.actions.slice(0, -1) };
}

/** A table projection with blank future cells and explicitly provisional cumulative totals. */
export function projectTable(state: GameState): readonly TableRow[] {
  const cumulative = playerValues(state.setup, 0);
  const provisional = playerValues(state.setup, false);
  return state.rounds.map((round, index) => {
    const future = index > state.roundIndex;
    const final = state.setup.players.every(({ id }) => round.scores[id] !== null);
    const pending = round.turnsPlayed === round.spec.cards;
    const status = future ? 'future' : final ? 'final' : pending ? 'pending' : 'active';
    return {
      spec: round.spec,
      status,
      cells: state.setup.players.map(({ id }) => {
        const score = round.scores[id] ?? null;
        if (score !== null) cumulative[id]! += score;
        else if (!future) provisional[id] = true;
        return {
          playerId: id,
          bid: future ? null : round.bids[id]!,
          won: future ? null : round.wins[id]!,
          points: future ? null : score,
          cumulative: future ? null : cumulative[id]!,
          provisional: !future && provisional[id]!,
        };
      }),
    };
  });
}
