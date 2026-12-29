import type { GameRecord } from '../game/types';
import { decodeGameRecord, encodeGameRecord } from './gameRecord';

export const SAVE_KEY = 'ftn.current-game';
export const WRITER_LOCK_NAME = 'ftn.current-game.writer';

export type StorageStatus = 'loading' | 'saved' | 'unsaved' | 'blocked' | 'invalid';
export interface GameStorageSnapshot {
  readonly game: GameRecord | null;
  readonly status: StorageStatus;
  readonly canEdit: boolean;
  readonly hasUnsavedChanges: boolean;
  readonly message: string | null;
  readonly exportData: string | null;
}

type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type AccessMode = 'writer' | 'reader' | 'memory';
type WriteResult = 'saved' | 'failed' | 'conflict' | 'memory';

const MEMORY_WARNING = 'Dieser Browser bietet keine verlässliche Tab-Sperre. Spielen ist nur im Arbeitsspeicher möglich; es wird nichts automatisch gespeichert. Daten vor dem Schließen herunterladen.';
const READ_WARNING = 'Der lokale Speicher ist nicht lesbar. Spielen ist vorerst nur im Arbeitsspeicher möglich. Erneut speichern versuchen und ungesicherte Daten vor dem Schließen herunterladen.';
const WRITE_WARNING = 'Speichern fehlgeschlagen. Das aktuelle Spiel bleibt im Arbeitsspeicher. Erneut speichern versuchen oder die Daten vor dem Schließen herunterladen.';
const READER_WARNING = 'Ein anderer Tab bearbeitet das gespeicherte Spiel. Dieser Tab ist schreibgeschützt. Den bearbeitenden Tab schließen und diese Seite neu laden.';
const CONFLICT_WARNING = 'Die gespeicherten Daten wurden außerhalb dieses Tabs geändert. Zum Schutz beider Spielstände ist die Eingabe gesperrt. Die aktuellen Daten herunterladen und die Seite neu laden; es wird nichts überschrieben.';
const INVALID_WARNING = 'Die gespeicherten Spieldaten sind beschädigt oder ihre Version wird nicht unterstützt. Die Originaldaten bleiben unverändert. Daten herunterladen oder nach Bestätigung zurücksetzen.';

export function loadingStorageSnapshot(): GameStorageSnapshot {
  return { game: null, status: 'loading', canEdit: false, hasUnsavedChanges: false, message: null, exportData: null };
}

/** One mounted page's synchronous save state. The hook alone grants/revokes writer ownership. */
export class GameStorageSession {
  private current = loadingStorageSnapshot();
  private mode: AccessMode = 'reader';
  private expectedRaw: string | null | undefined;
  private initialized = false;

  constructor(
    private readonly getStorage: () => StorageAccess,
    private readonly publish: (snapshot: GameStorageSnapshot) => void,
  ) {}

  get snapshot(): GameStorageSnapshot {
    return this.current;
  }

  get canRetrySave(): boolean {
    return this.mode === 'writer' && this.current.status === 'unsaved' && this.current.canEdit;
  }

  get canResetStorage(): boolean {
    return this.mode === 'writer' && this.current.status === 'invalid' && typeof this.expectedRaw === 'string';
  }

  private update(next: GameStorageSnapshot): void {
    this.current = next;
    this.publish(next);
  }

  initialize(mode: AccessMode): void {
    this.mode = mode;
    this.initialized = true;
    let raw: string | null;
    try {
      raw = this.getStorage().getItem(SAVE_KEY);
    } catch {
      this.update({
        ...loadingStorageSnapshot(),
        status: mode === 'reader' ? 'blocked' : 'unsaved',
        canEdit: mode !== 'reader',
        message: mode === 'reader' ? `${READER_WARNING} ${READ_WARNING}` : mode === 'memory' ? `${READ_WARNING} ${MEMORY_WARNING}` : READ_WARNING,
      });
      return;
    }
    this.expectedRaw = raw;
    let game: GameRecord | null = null;
    if (raw !== null) {
      try {
        game = decodeGameRecord(raw);
      } catch {
        this.update({
          ...loadingStorageSnapshot(),
          status: 'invalid',
          exportData: raw,
          message: mode === 'writer' ? INVALID_WARNING : `${INVALID_WARNING} ${mode === 'reader' ? READER_WARNING : MEMORY_WARNING} Zurücksetzen ist hier nicht möglich.`,
        });
        return;
      }
    }
    this.update({
      game,
      status: mode === 'writer' ? 'saved' : mode === 'reader' ? 'blocked' : 'unsaved',
      canEdit: mode !== 'reader',
      hasUnsavedChanges: false,
      message: mode === 'writer' ? null : mode === 'reader' ? READER_WARNING : MEMORY_WARNING,
      exportData: game === null ? null : encodeGameRecord(game),
    });
  }

  private conflict(): void {
    this.update({
      ...this.current,
      status: 'blocked',
      canEdit: false,
      hasUnsavedChanges: this.current.hasUnsavedChanges || (this.mode === 'writer' && this.current.game !== null),
      message: CONFLICT_WARNING,
    });
  }

  /** Compare immediately before writing: the Web Lock does not protect against older/rogue clients. */
  private write(raw: string | null): WriteResult {
    if (this.mode !== 'writer') return 'memory';
    let storage: StorageAccess;
    let observed: string | null;
    try {
      storage = this.getStorage();
      observed = storage.getItem(SAVE_KEY);
    } catch {
      return 'failed';
    }
    // A failed initial read never authorizes overwriting a subsequently discovered save.
    if (this.expectedRaw === undefined && observed === null) this.expectedRaw = null;
    if (observed !== this.expectedRaw) {
      this.conflict();
      return 'conflict';
    }
    try {
      if (raw === null) storage.removeItem(SAVE_KEY);
      else storage.setItem(SAVE_KEY, raw);
    } catch {
      return 'failed';
    }
    this.expectedRaw = raw;
    return 'saved';
  }

  replaceGame(next: GameRecord | null): boolean {
    if (!this.current.canEdit) return false;
    const raw = next === null ? null : encodeGameRecord(next);
    const result = this.write(raw);
    if (result === 'conflict') return false;
    this.update({
      game: next,
      status: result === 'saved' ? 'saved' : 'unsaved',
      canEdit: true,
      hasUnsavedChanges: result !== 'saved',
      message: result === 'saved' ? null : result === 'memory' ? MEMORY_WARNING : WRITE_WARNING,
      exportData: raw,
    });
    return true;
  }

  retrySave(): void {
    if (!this.canRetrySave) return;
    // With no live edits, a recovered initial read can safely resume the existing record.
    if (this.expectedRaw === undefined && !this.current.hasUnsavedChanges) {
      this.initialize(this.mode);
      return;
    }
    this.replaceGame(this.current.game);
  }

  /** Called only after UI confirmation. A failed reset leaves even invalid raw data downloadable. */
  resetStorage(): boolean {
    if (!this.canResetStorage) return false;
    const result = this.write(null);
    if (result === 'conflict') return false;
    if (result !== 'saved') {
      this.update({ ...this.current, message: `Zurücksetzen fehlgeschlagen; die gespeicherten Daten wurden nicht entfernt. ${INVALID_WARNING}` });
      return false;
    }
    this.update({ game: null, status: 'saved', canEdit: true, hasUnsavedChanges: false, message: null, exportData: null });
    return true;
  }

  storageChanged(): void {
    if (!this.initialized || this.current.status === 'blocked') return;
    try {
      if (this.getStorage().getItem(SAVE_KEY) !== this.expectedRaw) this.conflict();
    } catch {
      this.pause('Der Speicher konnte nach einer Änderung in einem anderen Tab nicht geprüft werden. Die aktuellen Daten herunterladen und diese Seite neu laden; es wird nichts überschrieben.');
    }
  }

  pause(message: string): void {
    this.mode = 'reader';
    this.update({ ...this.current, status: 'blocked', canEdit: false, message });
  }
}
