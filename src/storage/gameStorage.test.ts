import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../game/engine';
import type { GameRecord } from '../game/types';
import { decodeGameRecord, encodeGameRecord } from './gameRecord';
import { GameStorageSession, SAVE_KEY } from './gameStorage';

function freshGame(): GameRecord {
  return createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], maxCards: 2, oneCardRounds: 'single' });
}

class TestStorage {
  raw: string | null;
  failRead = false;
  failWrite = false;
  writes = 0;
  removals = 0;

  constructor(raw: string | null = null) {
    this.raw = raw;
  }

  getItem(key: string): string | null {
    expect(key).toBe(SAVE_KEY);
    if (this.failRead) throw new DOMException('Denied', 'SecurityError');
    return this.raw;
  }

  setItem(key: string, raw: string): void {
    expect(key).toBe(SAVE_KEY);
    if (this.failWrite) throw new DOMException('Full', 'QuotaExceededError');
    this.writes += 1;
    this.raw = raw;
  }

  removeItem(key: string): void {
    expect(key).toBe(SAVE_KEY);
    if (this.failWrite) throw new DOMException('Denied', 'SecurityError');
    this.removals += 1;
    this.raw = null;
  }
}

function session(storage: TestStorage, mode: 'writer' | 'reader' | 'memory' = 'writer'): GameStorageSession {
  const result = new GameStorageSession(() => storage, () => {});
  result.initialize(mode);
  return result;
}

describe('guarded local game storage', () => {
  it('loads a validated save without rewriting it and persists even a zero-action game synchronously', () => {
    const raw = `\n${encodeGameRecord(freshGame())}\n`;
    const storage = new TestStorage(raw);
    const state = session(storage);
    expect(state.snapshot.status).toBe('saved');
    expect(state.snapshot.game).toEqual(freshGame());
    expect(storage.raw).toBe(raw);
    expect(storage.writes).toBe(0);
    expect(state.replaceGame(freshGame())).toBe(true);
    expect(storage.raw).toBe(encodeGameRecord(freshGame()));
    expect(storage.writes).toBe(1);
    expect(state.snapshot.hasUnsavedChanges).toBe(false);
  });

  it.each(['{broken', JSON.stringify({ ...freshGame(), saveVersion: 99 })])('preserves invalid raw data until an explicit successful reset', (raw) => {
    const storage = new TestStorage(raw);
    const state = session(storage);
    expect(state.snapshot).toMatchObject({ status: 'invalid', game: null, canEdit: false, exportData: raw });
    expect(state.snapshot.message).not.toBeNull();
    expect(state.replaceGame(freshGame())).toBe(false);
    state.retrySave();
    expect(storage.raw).toBe(raw);
    expect(storage.writes).toBe(0);
    storage.failWrite = true;
    expect(state.resetStorage()).toBe(false);
    expect(state.snapshot).toMatchObject({ status: 'invalid', exportData: raw });
    expect(storage.raw).toBe(raw);
    storage.failWrite = false;
    expect(state.resetStorage()).toBe(true);
    expect(storage.raw).toBeNull();
    expect(state.snapshot).toMatchObject({ status: 'saved', game: null, canEdit: true, exportData: null });
  });

  it('keeps play usable through write failure and retries only the latest action history', () => {
    const storage = new TestStorage();
    const state = session(storage);
    storage.failWrite = true;
    let game = freshGame();
    expect(state.replaceGame(game)).toBe(true);
    game = applyAction(game, { type: 'bid', playerId: 'a', value: 1 });
    expect(state.replaceGame(game)).toBe(true);
    expect(state.snapshot).toMatchObject({ game, status: 'unsaved', canEdit: true, hasUnsavedChanges: true });
    expect(decodeGameRecord(state.snapshot.exportData!)).toEqual(game);
    expect(storage.raw).toBeNull();
    storage.failWrite = false;
    state.retrySave();
    expect(storage.raw).toBe(encodeGameRecord(game));
    expect(state.snapshot).toMatchObject({ status: 'saved', hasUnsavedChanges: false });
    expect(storage.writes).toBe(1);
  });

  it('retries a failed deletion rather than accidentally restoring the old game', () => {
    const storage = new TestStorage(encodeGameRecord(freshGame()));
    const state = session(storage);
    storage.failWrite = true;
    expect(state.replaceGame(null)).toBe(true);
    expect(state.snapshot).toMatchObject({ game: null, status: 'unsaved', hasUnsavedChanges: true, exportData: null });
    expect(storage.raw).not.toBeNull();
    storage.failWrite = false;
    state.retrySave();
    expect(storage.raw).toBeNull();
    expect(state.snapshot.status).toBe('saved');
  });

  it('checks raw immediately before writing even without a storage event', () => {
    const game = freshGame();
    const storage = new TestStorage(encodeGameRecord(game));
    const state = session(storage);
    const external = `${storage.raw}\n`;
    storage.raw = external;
    expect(state.replaceGame(applyAction(game, { type: 'bid', playerId: 'a', value: 0 }))).toBe(false);
    expect(state.snapshot).toMatchObject({ game, status: 'blocked', canEdit: false, exportData: encodeGameRecord(game) });
    expect(storage.raw).toBe(external);
    expect(storage.writes).toBe(0);
    expect(state.resetStorage()).toBe(false);
    state.retrySave();
    expect(storage.raw).toBe(external);
  });

  it('retains unsaved live data when another client changes or clears the key', () => {
    const storage = new TestStorage();
    const state = session(storage);
    storage.failWrite = true;
    const game = freshGame();
    state.replaceGame(game);
    storage.failWrite = false;
    storage.raw = 'external data';
    state.storageChanged();
    expect(state.snapshot).toMatchObject({ status: 'blocked', canEdit: false, hasUnsavedChanges: true, game, exportData: encodeGameRecord(game) });
    state.retrySave();
    expect(storage.raw).toBe('external data');
    const savedStorage = new TestStorage(encodeGameRecord(game));
    const savedState = session(savedStorage);
    savedStorage.raw = null;
    savedState.storageChanged();
    expect(savedState.snapshot).toMatchObject({ status: 'blocked', hasUnsavedChanges: true });
  });

  it('does not erase concurrently replaced invalid data on reset', () => {
    const storage = new TestStorage('{broken');
    const state = session(storage);
    storage.raw = encodeGameRecord(freshGame());
    expect(state.resetStorage()).toBe(false);
    expect(storage.raw).toBe(encodeGameRecord(freshGame()));
    expect(storage.removals).toBe(0);
    expect(state.snapshot).toMatchObject({ status: 'blocked', exportData: '{broken' });
  });

  it('keeps a second tab read-only even when the first tab later closes', () => {
    const storage = new TestStorage(encodeGameRecord(freshGame()));
    const state = session(storage, 'reader');
    expect(state.snapshot).toMatchObject({ status: 'blocked', canEdit: false, game: freshGame() });
    expect(state.replaceGame(null)).toBe(false);
    expect(state.resetStorage()).toBe(false);
    state.retrySave();
    storage.raw = null;
    state.storageChanged();
    expect(state.snapshot.hasUnsavedChanges).toBe(false);
    expect(storage.writes + storage.removals).toBe(0);
  });

  it('never writes or resets without reliable tab coordination, but allows memory play', () => {
    const original = encodeGameRecord(freshGame());
    const storage = new TestStorage(original);
    const state = session(storage, 'memory');
    expect(state.snapshot).toMatchObject({ status: 'unsaved', canEdit: true, hasUnsavedChanges: false });
    state.retrySave();
    expect(state.snapshot.hasUnsavedChanges).toBe(false);
    const game = applyAction(freshGame(), { type: 'bid', playerId: 'a', value: 1 });
    expect(state.replaceGame(game)).toBe(true);
    state.retrySave();
    expect(state.resetStorage()).toBe(false);
    expect(state.snapshot).toMatchObject({ game, status: 'unsaved', hasUnsavedChanges: true });
    expect(storage.raw).toBe(original);
    expect(storage.writes + storage.removals).toBe(0);
    const invalid = session(new TestStorage('{broken'), 'memory');
    expect(invalid.snapshot.status).toBe('invalid');
    expect(invalid.resetStorage()).toBe(false);
  });

  it('catches a denied storage getter, plays in memory, and does not overwrite a newly accessible save', () => {
    const storage = new TestStorage(encodeGameRecord(freshGame()));
    let denied = true;
    const state = new GameStorageSession(() => {
      if (denied) throw new DOMException('Denied', 'SecurityError');
      return storage;
    }, () => {});
    state.initialize('writer');
    expect(state.snapshot).toMatchObject({ status: 'unsaved', canEdit: true, hasUnsavedChanges: false });
    const game = applyAction(freshGame(), { type: 'bid', playerId: 'a', value: 0 });
    expect(state.replaceGame(game)).toBe(true);
    denied = false;
    state.retrySave();
    expect(state.snapshot).toMatchObject({ game, status: 'blocked', canEdit: false, hasUnsavedChanges: true });
    expect(storage.raw).toBe(encodeGameRecord(freshGame()));
  });

  it('recovers a failed read safely when storage is empty or no live edits were made', () => {
    const empty = new TestStorage();
    empty.failRead = true;
    const state = session(empty);
    state.replaceGame(freshGame());
    empty.failRead = false;
    state.retrySave();
    expect(state.snapshot).toMatchObject({ status: 'saved', hasUnsavedChanges: false });
    expect(empty.raw).toBe(encodeGameRecord(freshGame()));
    const existing = new TestStorage(encodeGameRecord(freshGame()));
    existing.failRead = true;
    const untouched = session(existing);
    expect(untouched.resetStorage()).toBe(false);
    existing.failRead = false;
    untouched.retrySave();
    expect(untouched.snapshot).toMatchObject({ game: freshGame(), status: 'saved' });
    expect(existing.writes).toBe(0);
  });

  it('offers retry only when a writer can recover a read or persist live changes', () => {
    const storage = new TestStorage();
    const state = new GameStorageSession(() => storage, () => {});
    expect(state.canRetrySave).toBe(false);
    expect(state.canResetStorage).toBe(false);
    storage.failRead = true;
    state.initialize('writer');
    expect(state.canRetrySave).toBe(true);
    expect(state.canResetStorage).toBe(false);
    storage.failRead = false;
    state.retrySave();
    expect(state.canRetrySave).toBe(false);
    storage.failWrite = true;
    state.replaceGame(freshGame());
    expect(state.canRetrySave).toBe(true);
    expect(state.canResetStorage).toBe(false);
    storage.failWrite = false;
    state.retrySave();
    expect(state.canRetrySave).toBe(false);
    storage.raw = null;
    state.storageChanged();
    expect(state.canRetrySave).toBe(false);
    expect(state.canResetStorage).toBe(false);
  });

  it.each(['writer', 'reader', 'memory'] as const)('offers invalid-data reset only with writer ownership: %s', (mode) => {
    const storage = new TestStorage('{broken');
    const state = session(storage, mode);
    expect(state.canRetrySave).toBe(false);
    expect(state.canResetStorage).toBe(mode === 'writer');
    storage.failWrite = true;
    expect(state.resetStorage()).toBe(false);
    expect(state.canResetStorage).toBe(mode === 'writer');
    expect(storage.raw).toBe('{broken');
    state.pause('Reload required.');
    expect(state.canRetrySave).toBe(false);
    expect(state.canResetStorage).toBe(false);
  });

  it.each(['reader', 'memory'] as const)('never offers ineffective saving actions without writer ownership: %s', (mode) => {
    const state = session(new TestStorage(encodeGameRecord(freshGame())), mode);
    expect(state.canRetrySave).toBe(false);
    expect(state.canResetStorage).toBe(false);
    state.replaceGame(freshGame());
    expect(state.canRetrySave).toBe(false);
    expect(state.canResetStorage).toBe(false);
  });

  it('revokes editing after a lifecycle pause without discarding unsaved data', () => {
    const storage = new TestStorage();
    const state = session(storage);
    storage.failWrite = true;
    state.replaceGame(freshGame());
    state.pause('Reload required.');
    storage.failWrite = false;
    expect(state.snapshot).toMatchObject({ status: 'blocked', game: freshGame(), canEdit: false, hasUnsavedChanges: true });
    expect(state.replaceGame(null)).toBe(false);
    expect(state.resetStorage()).toBe(false);
    state.retrySave();
    expect(storage.writes + storage.removals).toBe(0);
  });
});
