import type { Page } from '@playwright/test'
import { reportLedgerCommands } from '../fixtures/reports/reportLedger.ts'
import { installFsaMock } from './fsaMock.ts'
import { createFile, store } from './plensHelpers.ts'

// The report fixture ledger (test/fixtures/reports/reportLedger.ts) in a new file, through the store worker.

/** Report pages count back from today, so the tests fix today: Nov 30, 2026 (local time). */
export const today = '2026-11-30'

export async function openReportLedger(page: Page) {
  await page.clock.setFixedTime(new Date(`${today}T12:00:00`))
  await installFsaMock(page)
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await store(page, 'request', 'commandBatch', { commands: reportLedgerCommands })
}

export async function go(page: Page, hash: string) {
  await page.evaluate((h) => {
    location.hash = h
  }, hash)
}
