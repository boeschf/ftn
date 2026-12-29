export interface BeefDraft {
  readonly beefMode: boolean;
  readonly selectedIds: readonly string[];
}

export interface TableInteraction {
  readonly beefMode: boolean;
  readonly readOnly: boolean;
  readonly onPlayerTap: (playerId: string) => void;
  readonly onPlayerHold: (playerId: string) => void;
  readonly onDetails: (roundId: string, playerId?: string) => void;
}
