import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameRecord } from '../game/types';
import { GameStorageSession, loadingStorageSnapshot, SAVE_KEY, WRITER_LOCK_NAME } from './gameStorage';

const RESUME_WARNING = 'Diese Seite wurde angehalten und besitzt keine sichere Schreibsperre mehr. Die aktuellen Daten bei Bedarf herunterladen und die Seite neu laden, bevor weitergespielt wird.';

export function useGameStorage() {
  const [snapshot, setSnapshot] = useState(loadingStorageSnapshot);
  const sessionRef = useRef<GameStorageSession | null>(null);
  // StrictMode cleanup must finish relinquishing its request before this hook requests again.
  const previousShutdown = useRef<Promise<void> | null>(null);

  useEffect(() => {
    let cancelled = false;
    let releaseLock: (() => void) | undefined;
    const session = new GameStorageSession(() => window.localStorage, setSnapshot);
    sessionRef.current = session;

    const stopWriting = () => {
      cancelled = true;
      session.pause(RESUME_WARNING);
      releaseLock?.();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) stopWriting();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== SAVE_KEY) return;
      try {
        if (event.storageArea !== null && event.storageArea !== window.localStorage) return;
      } catch {
        // The session handles a revoked localStorage getter without losing the live record.
      }
      session.storageChanged();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pagehide', stopWriting);
    window.addEventListener('pageshow', onPageShow);

    const acquire = async () => {
      await previousShutdown.current;
      if (cancelled) return;
      let locks: LockManager | undefined;
      try {
        locks = navigator.locks;
      } catch {
        // Some privacy/security policies deny the API getter itself.
      }
      if (!locks) {
        session.initialize('memory');
        return;
      }
      try {
        await locks.request(WRITER_LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
          if (cancelled) return;
          if (lock === null) {
            session.initialize('reader');
            return;
          }
          await new Promise<void>((resolve) => {
            releaseLock = resolve;
            session.initialize('writer');
            if (cancelled) resolve();
          });
        });
      } catch {
        if (!cancelled) {
          if (session.snapshot.status === 'loading') session.initialize('memory');
          else session.pause(RESUME_WARNING);
        }
      }
    };
    const requestFinished = acquire();

    return () => {
      cancelled = true;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pagehide', stopWriting);
      window.removeEventListener('pageshow', onPageShow);
      if (sessionRef.current === session) sessionRef.current = null;
      releaseLock?.();
      // Includes the native request's completion, not merely our release promise resolution.
      previousShutdown.current = requestFinished.catch(() => {});
    };
  }, []);

  const replaceGame = useCallback((next: GameRecord | null): boolean => sessionRef.current?.replaceGame(next) ?? false, []);
  const retrySave = useCallback(() => { sessionRef.current?.retrySave(); }, []);
  const resetStorage = useCallback((): boolean => sessionRef.current?.resetStorage() ?? false, []);

  return {
    ...snapshot,
    canRetrySave: sessionRef.current?.canRetrySave ?? false,
    canResetStorage: sessionRef.current?.canResetStorage ?? false,
    replaceGame,
    retrySave,
    resetStorage,
  };
}
