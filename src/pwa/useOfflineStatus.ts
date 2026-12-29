import { useEffect, useSyncExternalStore } from 'react';

export interface OfflineStatus {
  status: 'preparing' | 'ready' | 'unavailable' | 'error';
  updateWaiting: boolean;
  message: string | null;
}

let snapshot: OfflineStatus = import.meta.env.DEV
  ? { status: 'unavailable', updateWaiting: false, message: 'Offline erst im Produktionsbuild' }
  : { status: 'preparing', updateWaiting: false, message: 'Offline wird vorbereitet …' };
let started = false;
const listeners = new Set<() => void>();

function publish(change: Partial<OfflineStatus>) {
  snapshot = { ...snapshot, ...change };
  for (const listener of listeners) listener();
}

function registrationError(error: unknown) {
  const reason = error instanceof Error ? error.message : String(error);
  publish({ status: 'error', message: `Offline-Vorbereitung fehlgeschlagen: ${reason}. Bitte online neu öffnen.` });
}

function start() {
  if (started || import.meta.env.DEV) return;
  started = true;
  if (!window.isSecureContext) {
    publish({ status: 'unavailable', message: 'Offline benötigt HTTPS oder localhost.' });
    return;
  }
  if (!('serviceWorker' in navigator) || !('caches' in window)) {
    publish({ status: 'unavailable', message: 'Dieser Browser stellt keinen Offline-App-Speicher bereit.' });
    return;
  }

  let registration: ServiceWorkerRegistration | undefined;
  let expectedScript: string | undefined;
  const observed = new WeakSet<ServiceWorker>();

  async function inspect() {
    if (!registration || !expectedScript) return;
    publish({ updateWaiting: registration.waiting !== null });
    const active = registration.active;
    if (!active || active.state !== 'activated' || active.scriptURL !== expectedScript) return;
    try {
      // Workbox activation follows successful installation of the entire precache.
      // Also check the app shell: an online navigator alone is never offline readiness.
      const shell = await caches.match(new URL('index.html', registration.scope).href, { ignoreSearch: true });
      if (registration.active !== active || active.state !== 'activated') return;
      if (!shell?.ok) {
        publish({ status: 'error', message: 'Offline-App-Speicher fehlt. Bitte online alle FTN-Tabs schließen und neu öffnen.' });
        return;
      }
      publish({ status: 'ready', message: 'Offline bereit' });
    } catch (error) {
      registrationError(error);
    }
  }

  function observeWorker(worker: ServiceWorker | null) {
    if (!worker || observed.has(worker)) return;
    observed.add(worker);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !registration?.active) {
        registrationError(new Error('Die Offline-App konnte nicht vollständig gespeichert werden'));
        return;
      }
      void inspect();
    });
  }

  void import('virtual:pwa-register').then(({ registerSW }) => {
    // Never invoke the returned updater: an update waits until every old app tab closes.
    registerSW({
      immediate: true,
      onRegisteredSW(script, result) {
        if (!result) {
          registrationError(new Error('Keine Service-Worker-Registrierung erhalten'));
          return;
        }
        registration = result;
        expectedScript = new URL(script, window.location.href).href;
        observeWorker(result.installing);
        observeWorker(result.waiting);
        observeWorker(result.active);
        result.addEventListener('updatefound', () => observeWorker(result.installing));
        navigator.serviceWorker.addEventListener('controllerchange', () => { void inspect(); });
        void inspect();
      },
      onOfflineReady() { void inspect(); },
      onNeedRefresh() { publish({ updateWaiting: true }); },
      // The official helper otherwise reloads when another tab activates an update.
      // Even that external event must never interrupt a live game in this tab.
      onNeedReload() { void inspect(); },
      onRegisterError: registrationError,
    });
  }).catch(registrationError);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useOfflineStatus(): OfflineStatus {
  const status = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  useEffect(start, []);
  return status;
}
