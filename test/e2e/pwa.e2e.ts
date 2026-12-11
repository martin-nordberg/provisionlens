import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { openPlan } from './plensHelpers.ts'

// Installable, offline-capable app [NFR-ARCH-7, FR-FILE-9].

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8').replace(
  'paths: 5000',
  'paths: 600',
)

test('manifest is linked and installable', async ({ page, request }) => {
  await page.goto('/')
  // Fetched with credentials, so Cloudflare Access lets it through (docs/cloudflare-setup.md).
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('crossorigin', 'use-credentials')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({
    display: 'standalone',
    id: '/',
    start_url: '/',
    scope: '/',
    name: 'ProvisionLens',
    short_name: 'ProvisionLens',
    theme_color: '#1c4f94',
  })
  expect(manifest.description).toContain('in one file')
  const sizes = manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`)
  expect(sizes).toEqual(expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']))
  for (const icon of manifest.icons) {
    const res = await request.get(icon.src)
    expect(res.ok()).toBe(true)
    // The new icons: PNGs at their stated size, and the SVG mark with its title.
    if (icon.type === 'image/png') {
      const bytes = await res.body()
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual(icon.sizes.split('x').map(Number))
    } else expect(await res.text()).toContain('<title>ProvisionLens</title>')
  }
  // .plens is the only file the installed app opens.
  expect(manifest.file_handlers).toEqual([{ action: '/', accept: { 'application/x-provisionlens': ['.plens'] } }])
  await expect(page).toHaveTitle('ProvisionLens')
  await expect(page.getByRole('img', { name: 'ProvisionLens' }).first()).toBeVisible()
})

// The store worker's SQLite build must be precached, or .plens files can't open offline [NFR-ARCH-7].
test('the service worker precaches SQLite WASM', async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text()
  expect(sw).toMatch(/assets\/sqlite3-[\w-]+\.wasm/)
})

// Behind Cloudflare Access an expired sign-in turns update checks into redirects; the app says so and offers to sign
// in again past the service worker [FR-PRD-1].
test('offers to sign in again when the host sign-in has expired', async ({ page }) => {
  await page.route('**/sw.js', (route) =>
    route.fulfill({ status: 302, headers: { location: 'https://example.cloudflareaccess.com/login' } }),
  )
  await page.goto('/')
  const toast = page.getByText('Your sign-in to the app’s site has expired')
  await expect(toast).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
})

test('no sign-in notice when the host answers normally', async ({ page }) => {
  await page.goto('/?signin')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible()
  // "?signin" is dropped once the app has loaded.
  await expect.poll(() => page.evaluate(() => window.location.search)).toBe('')
  await page.waitForTimeout(1000)
  await expect(page.getByText('Your sign-in to the app’s site has expired')).toHaveCount(0)
})

// "?signin" must reach the network, not the cached app, so Access can sign the user in.
test('the service worker sends ?signin to the network', async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text()
  expect(sw).toContain('signin')
})

// Access finishes signing in at its callback, which sets its cookie; the cached app must not answer it.
test('the service worker lets Cloudflare’s sign-in callback reach the network', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  // Only a request that reaches the network meets this route; one the service worker answers never does.
  await page.route('**/cdn-cgi/access/authorized*', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Access callback</p>' }),
  )
  await page.goto('/cdn-cgi/access/authorized?redirect_url=%2F%3Fsignin')
  await expect(page.getByText('Access callback')).toBeVisible()
})

test('runs offline once loaded', async ({ page, context }) => {
  await installFsaMock(page)
  await page.goto('/?poolSize=2')
  // The first load installs the service worker; it controls the page from the next navigation.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible()
  // Creating a file, opening its plan and running the Monte Carlo need the worker chunks, which must come from the
  // cache.
  await openPlan(page, full, { params: 'poolSize=2' })
  await openPage(page, 'Retiring Years', 'Console')
  await expect(page.getByTestId('recommendation')).toContainText('Claim at', { timeout: 30_000 })
})
