import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { openPage } from './nav.ts'
import { createFile, openPlan, plensMenu } from './plensHelpers.ts'

const full = readFileSync(new URL('../fixtures/full.yaml', import.meta.url), 'utf8')

// S4 (code review 2026-12-15): the app runs under a strict Content-Security-Policy (public/_headers, served by
// `vite preview` too), and nothing it does at startup, in a file, or in the workers trips it.

test('the app is served with a Content-Security-Policy and violates none of it', async ({ page }) => {
  const violations: string[] = []
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      ;(window as unknown as { __csp: string[] }).__csp ??= []
      ;(window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`)
    })
  })
  page.on('console', (m) => {
    if (/Content.Security.Policy/i.test(m.text())) violations.push(m.text())
  })
  await installFsaMock(page)
  const res = await page.goto('/?e2e&autosaveMs=300')
  const csp = res?.headers()['content-security-policy'] ?? ''
  expect(csp).toContain("default-src 'self'")
  expect(csp).toContain("connect-src 'self'")
  // An encrypted file: the store worker runs SQLite's WASM and scrypt.
  await createFile(page, 'correct horse')
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved')
  const fromFile = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
  await plensMenu(page, 'Close file')
  // A plan: the engine workers run it.
  await openPlan(page, full, { at: '/setup/family' })
  await openPage(page, 'Retiring Years', 'Results')
  await expect(page.getByRole('columnheader', { name: 'Deduction' })).toBeVisible({ timeout: 60_000 })
  const fromPage = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
  expect([...violations, ...fromFile, ...fromPage]).toEqual([])
})
