export interface EntryDraft {
  readonly bid: number | null;
  readonly beefMode: boolean;
  readonly selectedIds: readonly string[];
}

export interface TableInteraction {
  readonly beefMode: boolean;
  readonly draftBid: number | null;
  readonly onPlayerTap: (playerId: string) => void;
  readonly onPlayerHold: (playerId: string) => void;
  readonly onDetails: (roundId: string, playerId?: string) => void;
}
