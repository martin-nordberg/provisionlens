import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { buildVersion } from './src/lib/buildVersion.ts'

/** The headers public/_headers gives every path (its `/*` block), so `vite preview` serves what Cloudflare does. */
function siteHeaders(): Record<string, string> {
  const lines = readFileSync(new URL('./public/_headers', import.meta.url), 'utf8').split('\n')
  const out: Record<string, string> = {}
  let inAll = false
  for (const line of lines) {
    if (/^\S/.test(line)) inAll = line.trim() === '/*'
    else if (inAll && line.trim()) {
      const at = line.indexOf(':')
      out[line.slice(0, at).trim()] = line.slice(at + 1).trim()
    }
  }
  return out
}

export default defineConfig({
  // The app's version is the build's date and time, YY.MM.DD.HH.MM, shown in About, diagnostics and the "updated"
  // notice [FR-PRD-2, FR-HLP-12]. package.json's version isn't used.
  define: { __APP_VERSION__: JSON.stringify(buildVersion()) },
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
        id: '/',
        name: 'ProvisionLens',
        short_name: 'ProvisionLens',
        description: 'Your household’s money, past to future, in one file: ledger, budget, goals and retirement plan.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#1c4f94',
        background_color: '#ffffff',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        // Double-clicking a .plens file opens it in the installed app [FR-STO-1, FR-UI-32].
        file_handlers: [{ action: '/', accept: { 'application/x-provisionlens': ['.plens'] } }],
        launch_handler: { client_mode: 'focus-existing' },
      },
      workbox: {
        // .wasm: SQLite for the store worker, needed offline like everything else.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'],
        // The main chunk (engine, rule tables, charts) is ~1.4 MB; leave headroom above Workbox's 2 MiB default,
        // which would silently drop it from the precache.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        navigateFallback: '/index.html',
        // "?signin" goes to the network so Cloudflare Access can renew an expired sign-in (usePwa.ts), and so does
        // everything under /cdn-cgi/: Access finishes a sign-in at /cdn-cgi/access/authorized, which sets its cookie.
        // Answered with the cached app instead, the sign-in never completes and the app keeps asking for it.
        navigateFallbackDenylist: [/[?&]signin(&|$)/, /^\/cdn-cgi\//],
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
  // Source maps only for the e2e coverage run (bun run e2e:coverage), which maps the bundles back to src/.
  build: { chunkSizeWarningLimit: 2000, sourcemap: !!process.env.E2E_COVERAGE },
  // The production headers, the Content-Security-Policy among them, so the e2e tests run under them.
  preview: { headers: siteHeaders() },
})
