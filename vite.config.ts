import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      strategies: 'generateSW',
      devOptions: { enabled: false },
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        id: './',
        name: 'FTN · Punkte zählen',
        short_name: 'FTN',
        description: 'Punkte, Ansagen und Stiche für eine lokale FTN-Partie.',
        lang: 'de',
        start_url: './',
        scope: './',
        display: 'standalone',
        theme_color: '#007f8b',
        background_color: '#f5f8fc',
        icons: [
          { src: 'icons/ftn-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/ftn-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/ftn-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
        runtimeCaching: [],
      },
    }),
    {
      name: 'ftn-production-update-test',
      configurePreviewServer(server) {
        if (process.env.FTN_PWA_TEST !== '1') return;
        // Serve a byte-different, real generated worker only in the isolated PWA test server.
        server.middlewares.use(async (request, response, next) => {
          const url = new URL(request.url ?? '/', 'http://localhost');
          if (!url.pathname.endsWith('/sw.js') || url.searchParams.get('ftn-test-update') !== '1') {
            next();
            return;
          }
          try {
            const worker = await readFile(resolve(server.config.root, server.config.build.outDir, 'sw.js'), 'utf8');
            response.setHeader('Content-Type', 'application/javascript');
            response.setHeader('Cache-Control', 'no-store');
            response.end(`${worker}\nself.addEventListener('message', (event) => {
              if (event.data?.type === 'SKIP_WAITING') event.source?.postMessage({ ftnTest: 'skip-waiting' });
              if (event.data === 'FTN_TEST_PING') event.source?.postMessage({ ftnTest: 'pong' });
            });\n`);
          } catch (error) {
            next(error);
          }
        });
      },
    },
  ],
  test: {
    environment: 'node',
  },
});
