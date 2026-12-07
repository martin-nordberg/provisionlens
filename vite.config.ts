import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

// Where the app is served [FR-PRD-1]: emmenwood.com/privateapps/provisionlens/ behind Cloudflare Access
// (docs/cloudflare-setup.md). The dev server, the preview and the e2e tests use the same path.
const BASE = '/privateapps/provisionlens/'

export default defineConfig({
  base: BASE,
  // The app's version, shown in About, diagnostics and release notes [FR-PRD-2, FR-HLP-12].
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    tailwindcss(),
    // Installable, offline-capable app [NFR-ARCH-7]. The service worker precaches the whole build (rule tables are
    // bundled into the JS), and a new build waits for the user to reload rather than swapping silently.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      // The manifest is fetched with the Cloudflare Access cookie, or Access would answer it with its sign-in page.
      useCredentials: true,
      manifest: {
        id: BASE,
        name: 'ProvisionLens',
        short_name: 'ProvisionLens',
        description: 'Your household’s money, past to future, in one file: ledger, budget, goals and retirement plan.',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        theme_color: '#1c4f94',
        background_color: '#ffffff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        // Double-clicking a .plens file opens it in the installed app [FR-STO-1, FR-UI-32].
        file_handlers: [{ action: BASE, accept: { 'application/x-provisionlens': ['.plens'] } }],
        launch_handler: { client_mode: 'focus-existing' },
      },
      workbox: {
        // .wasm: SQLite for the store worker, needed offline like everything else.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'],
        // The main chunk (engine, rule tables, charts) is ~1.4 MB; leave headroom above Workbox's 2 MiB default,
        // which would silently drop it from the precache.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        navigateFallback: `${BASE}index.html`,
        // "?signin" goes to the network so Cloudflare Access can renew an expired sign-in (usePwa.ts).
        navigateFallbackDenylist: [/[?&]signin(&|$)/],
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // SQLite WASM loads its .wasm file relative to its own module, which Vite's dependency pre-bundling would break.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 2000 },
})
