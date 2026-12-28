export interface Player {
  readonly id: string;
  readonly name: string;
}

export interface GameSetup {
  readonly players: readonly Player[];
  readonly maxCards: number;
  readonly oneCardRounds: 'single' | 'per-player';
}

export interface RoundSpec {
  readonly id: string;
  readonly index: number;
  readonly cards: number;
  readonly kind: 'normal' | 'one-card';
  readonly starterId: string;
  readonly order: readonly string[];
}

export type GameAction =
  | { readonly type: 'bid'; readonly playerId: string; readonly value: number }
  | { readonly type: 'turn'; readonly playerIds: readonly string[] }
  | { readonly type: 'draw'; readonly playerIds: readonly string[] };

export interface GameRecord {
  readonly saveVersion: 1;
  readonly rulesVersion: 1;
  readonly scheduleVersion: 1;
  readonly setup: GameSetup;
  readonly schedule: readonly RoundSpec[];
  readonly actions: readonly GameAction[];
}

export interface RoundProgress {
  readonly spec: RoundSpec;
  readonly bids: Readonly<Record<string, number | null>>;
  readonly wins: Readonly<Record<string, number>>;
  readonly turnsPlayed: number;
  readonly scores: Readonly<Record<string, number | null>>;
}

export interface Beef {
  readonly eligibleIds: readonly string[];
  readonly pending: Readonly<Record<string, number>>;
}

export interface GameState {
  readonly setup: GameSetup;
  readonly phase: 'announcing' | 'playing' | 'final-draw' | 'complete';
  readonly roundIndex: number;
  readonly rounds: readonly RoundProgress[];
  readonly beef: Beef | null;
  readonly nextBidderId: string | null;
  readonly eligibleIds: readonly string[];
  readonly totals: Readonly<Record<string, number>>;
}

export interface TableCell {
  readonly playerId: string;
  readonly bid: number | null;
  readonly won: number | null;
  readonly points: number | null;
  readonly cumulative: number | null;
  readonly provisional: boolean;
}

export interface TableRow {
  readonly spec: RoundSpec;
  readonly status: 'future' | 'active' | 'pending' | 'final';
  readonly cells: readonly TableCell[];
}
