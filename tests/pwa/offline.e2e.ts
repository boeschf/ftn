import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { decodeGameRecord } from '../../src/storage/gameRecord';
import { bid, scoreCell, start, undo } from '../ui/helpers';

async function expectOfflineReady(page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration?.active?.state !== 'activated') return false;
    return (await caches.match(new URL('index.html', registration.scope).href, { ignoreSearch: true }))?.ok === true;
  })).toBe(true);
  await expect(page.getByRole('status', { name: 'Speicherstatus', exact: true })).toContainText('offline bereit');
}

async function savedRecord(page: Page) {
  const raw = await page.evaluate(() => localStorage.getItem('ftn.current-game'));
  if (raw === null) throw new Error('The current game was not saved');
  return decodeGameRecord(raw);
}

test('first successful precache supports offline navigation, launch, and reload', async ({ page, context }) => {
  await page.goto('/');
  await expectOfflineReady(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
  await expectOfflineReady(page);
  await page.goto('/offline-entry');
  await expect(page.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
  await expectOfflineReady(page);
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/');
  expect(context.pages()).toHaveLength(1);
  await expect(reopened.getByRole('button', { name: 'Spiel starten', exact: true })).toBeVisible();
  await expectOfflineReady(reopened);
});

test('saved bidding resumes offline, accepts input, and preserves Undo through another reload', async ({ page, context }) => {
  await start(page, 2);
  await expectOfflineReady(page);
  await bid(page, 1);
  await bid(page, 0);
  const before = await savedRecord(page);
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  await expect(scoreCell(page, 0, 1).getByLabel('Ansage 0', { exact: true })).toHaveText('0');

  await context.setOffline(true);
  await page.reload();
  await expectOfflineReady(page);
  await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  await expect(scoreCell(page, 0, 1).getByLabel('Ansage 0', { exact: true })).toHaveText('0');
  expect(await savedRecord(page)).toEqual(before);
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await bid(page, 0);
  await expect(page.getByRole('heading', { name: /David.*Platz 4/ })).toBeVisible();
  await expect(scoreCell(page, 0, 2).getByLabel('Ansage 0', { exact: true })).toHaveText('0');
  await undo(page);
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(scoreCell(page, 0, 2).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
  expect(await savedRecord(page)).toEqual(before);
  await page.reload();
  await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  await expect(scoreCell(page, 0, 1).getByLabel('Ansage 0', { exact: true })).toHaveText('0');
  expect(await savedRecord(page)).toEqual(before);
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await undo(page);
  await expect(page.getByRole('heading', { name: /Beat.*Platz 2/ })).toBeVisible();
  await expect(scoreCell(page, 0, 0).getByLabel('Ansage 1', { exact: true })).toHaveText('1');
  await expect(scoreCell(page, 0, 1).getByLabel('Ansage offen', { exact: true })).toHaveText('?');
  await expect(page.getByRole('button', { name: '0 Stiche', exact: true })).toBeVisible();
});

test('German standalone manifest and local install icons are valid and precached', async ({ page }) => {
  await page.goto('/');
  await expectOfflineReady(page);
  const result = await page.evaluate(async () => {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifestLink) throw new Error('Manifest link is missing');
    const response = await fetch(manifestLink.href);
    if (!response.ok) throw new Error(`Manifest HTTP ${response.status}`);
    function isObject(value: unknown): value is Record<string, unknown> {
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    }
    function text(value: Record<string, unknown>, field: string): string {
      const entry = value[field];
      if (typeof entry !== 'string') throw new Error(`Manifest field ${field} must be a string`);
      return entry;
    }
    const data: unknown = await response.json();
    if (!isObject(data) || !Array.isArray(data.icons)) throw new Error('Manifest must contain an icons array');
    const manifest = {
      id: text(data, 'id'), name: text(data, 'name'), short_name: text(data, 'short_name'),
      lang: text(data, 'lang'), start_url: text(data, 'start_url'), scope: text(data, 'scope'),
      display: text(data, 'display'),
      icons: data.icons.map((icon: unknown) => {
        if (!isObject(icon)) throw new Error('Manifest icon must be an object');
        return { src: text(icon, 'src'), sizes: text(icon, 'sizes'), type: text(icon, 'type'), purpose: text(icon, 'purpose') };
      }),
    };
    const icons = manifest.icons.map((icon) => ({ ...icon, url: new URL(icon.src, manifestLink.href).href }));
    const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (!apple) throw new Error('Apple touch icon is missing');
    icons.push({ src: apple.href, url: apple.href, sizes: '180x180', type: 'image/png', purpose: 'apple' });
    const decoded = await Promise.all(icons.map(async (icon) => {
      const iconResponse = await fetch(icon.url);
      if (!iconResponse.ok) throw new Error(`Icon HTTP ${iconResponse.status}: ${icon.url}`);
      const image = new Image();
      image.src = icon.url;
      await image.decode();
      return {
        ...icon, width: image.naturalWidth, height: image.naturalHeight,
        local: new URL(icon.url).origin === location.origin,
        contentType: iconResponse.headers.get('content-type'),
        cached: (await caches.match(icon.url, { ignoreSearch: true }))?.ok === true,
      };
    }));
    const appAssets = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[rel="stylesheet"]')]
      .map((element) => element instanceof HTMLScriptElement ? element.src : element.href);
    const cachedAppAssets = await Promise.all(appAssets.map(async (url) => (await caches.match(url, { ignoreSearch: true }))?.ok === true));
    const scope = new URL(manifest.scope, manifestLink.href);
    const start = new URL(manifest.start_url, manifestLink.href);
    const id = new URL(manifest.id, manifestLink.href);
    return {
      manifest, decoded, cachedAppAssets,
      localScope: scope.origin === location.origin,
      localStart: start.origin === location.origin && start.href.startsWith(scope.href),
      localId: id.origin === location.origin,
    };
  });
  expect(result.manifest).toMatchObject({ short_name: 'FTN', lang: 'de', display: 'standalone' });
  expect(result.manifest.name).toContain('FTN');
  expect(result.manifest.name).toMatch(/Punkte|zählen/);
  expect(result.localScope).toBe(true);
  expect(result.localStart).toBe(true);
  expect(result.localId).toBe(true);
  expect(result.manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: '192x192', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
  ]));
  for (const icon of result.decoded) {
    expect(`${icon.width}x${icon.height}`).toBe(icon.sizes);
    expect(icon.local).toBe(true);
    expect(icon.contentType).toContain('image/png');
    expect(icon.cached).toBe(true);
  }
  expect(result.cachedAppAssets.length).toBeGreaterThan(0);
  expect(result.cachedAppAssets.every(Boolean)).toBe(true);
});

test('a real updated worker waits without skipWaiting, claiming clients, or reloading either active tab', async ({ page, context }) => {
  await start(page, 2);
  await expectOfflineReady(page);
  // clientsClaim is disabled: the initial page remains uncontrolled until its next navigation.
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  await page.reload();
  await expectOfflineReady(page);
  await bid(page, 1);
  const record = await savedRecord(page);
  const other = await context.newPage();
  await other.goto('/');
  await expectOfflineReady(other);
  for (const tab of [page, other]) {
    await tab.evaluate(() => {
      document.documentElement.dataset.pwaMarker = 'live-game';
      document.documentElement.dataset.pwaSkipWaiting = 'no';
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.ftnTest === 'skip-waiting') document.documentElement.dataset.pwaSkipWaiting = 'yes';
        if (event.data?.ftnTest === 'pong') document.documentElement.dataset.pwaPing = 'pong';
      });
    });
  }
  const activeScript = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) throw new Error('No real production registration');
    const script = new URL('sw.js?ftn-test-update=1', registration.scope);
    await navigator.serviceWorker.register(script.href, { scope: registration.scope, updateViaCache: 'none' });
  });
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state)).toBe('installed');
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.waiting) throw new Error('Updated production worker is not waiting');
    registration.waiting.postMessage('FTN_TEST_PING');
  });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.pwaPing)).toBe('pong');
  await expect(page.getByRole('status', { name: 'Speicherstatus', exact: true })).toContainText('Update bereit');
  await page.getByText('Menü', { exact: true }).click();
  await expect(page.getByText(/alle FTN-Tabs schließen und neu öffnen/i).first()).toBeVisible();
  await page.getByText('Menü', { exact: true }).click();
  // Allow asynchronous Workbox refresh notifications in both documents to settle.
  await page.waitForTimeout(1_100);
  for (const tab of [page, other]) {
    expect(await tab.evaluate(() => document.documentElement.dataset.pwaMarker)).toBe('live-game');
    expect(await tab.evaluate(() => document.documentElement.dataset.pwaSkipWaiting)).toBe('no');
    const state = await tab.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return { active: registration?.active?.scriptURL, waiting: registration?.waiting?.state, controller: navigator.serviceWorker.controller?.scriptURL };
    });
    expect(state).toEqual({ active: activeScript, waiting: 'installed', controller: activeScript });
  }
  expect(await savedRecord(page)).toEqual(record);
  await bid(page, 0);
  await expect(page.getByRole('heading', { name: /Carla.*Platz 3/ })).toBeVisible();
  await expect(scoreCell(page, 0, 1).getByLabel('Ansage 0', { exact: true })).toHaveText('0');
});
