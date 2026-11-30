import type { Page } from '@playwright/test'
import { reportLedgerCommands } from '../fixtures/reports/reportLedger.ts'
import { installFsaMock } from './fsaMock.ts'
import { createFile, store } from './plensHelpers.ts'

// The report fixture ledger (test/fixtures/reports/reportLedger.ts) in a new file, through the store worker.

export async function openReportLedger(page: Page) {
  await installFsaMock(page)
  await page.goto('/?e2e')
  await createFile(page, undefined)
  await store(page, 'request', 'commandBatch', { commands: reportLedgerCommands })
}

export async function go(page: Page, hash: string) {
  await page.evaluate((h) => {
    location.hash = h
  }, hash)
}
