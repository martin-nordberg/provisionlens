// Renders the app icons from their SVG sources [FR-UI-33]: the PNG sizes the manifest and iOS need, drawn by
// Playwright's Chromium so they're reproducible without other image tools.
// Usage: bun scripts/icons.ts
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const dir = new URL('../public/icons/', import.meta.url)
const jobs: [string, string, number][] = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
  ['icon-maskable.svg', 'apple-touch-icon.png', 180],
]
const browser = await chromium.launch()
const page = await browser.newPage()
for (const [src, out, size] of jobs) {
  const svg = readFileSync(new URL(src, dir), 'utf8').replace('<svg ', `<svg width="${size}" height="${size}" `)
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
  await page.screenshot({
    path: new URL(out, dir).pathname,
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  })
  console.log(`Wrote ${out}`)
}
await browser.close()
