// Assembles the Cloudflare Pages site (docs/cloudflare-setup.md): the site root from site/ and the app's build (dist/)
// under privateapps/provisionlens/, the path vite.config.ts builds for.
// Usage: bun run build:pages (builds the app first), or bun scripts/pages.ts after bun run build.
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs'

const root = new URL('../', import.meta.url).pathname
const out = `${root}dist-pages`
const app = `${out}/privateapps/provisionlens`

if (!existsSync(`${root}dist/index.html`)) throw new Error('No build in dist/: run bun run build first.')
rmSync(out, { recursive: true, force: true })
for (const f of readdirSync(`${root}site`)) if (f !== 'README.md') cpSync(`${root}site/${f}`, `${out}/${f}`)
cpSync(`${root}dist`, app, { recursive: true })
console.log(`Pages site written to ${out}`)
