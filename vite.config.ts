/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Base path is /dock-runner-v2/ so the app can be hosted on GitHub Pages later without changes.
// Nothing is published from this repo yet.
const BASE = '/dock-runner-v2/'

export default defineConfig({
  base: BASE,
  build: { chunkSizeWarningLimit: 900 },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      scope: BASE,
      filename: 'sw.js',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', '.nojekyll'],
      manifest: {
        id: BASE,
        name: 'Dock Runner V2',
        short_name: 'Dock Runner V2',
        description:
          'Driver app: GPS photo stops, mud maps, address pinning, e-run sheets and end-of-shift checks.',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        lang: 'en-AU',
        orientation: 'portrait',
        background_color: '#0f1410',
        theme_color: '#0f1410',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        cacheId: 'dock-runner-v2',
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: 'index.html',
        navigateFallbackAllowlist: [/^\/dock-runner-v2\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/([abc]\.)?tile\.openstreetmap\.org\/.*/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'drv2-osm-tiles',
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
