import type { Ledger } from '@/ledger/reports/grouping.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'
import { reportLedgerCommands, rid } from '../../fixtures/reports/reportLedger.ts'

// The report fixture ledger (test/fixtures/reports/reportLedger.ts) in a fresh in-memory store.

export { rid }
export const acct = (key: string) => rid('acct', key)
export const ctg = (name: string) => rid('actg', name)
export const vndr = (key: string) => rid('vndr', key)

export async function reportFixture() {
  const opened = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Test' })
  const session = new LedgerSession(opened.store, opened.origId, () => {})
  await session.commandBatch(reportLedgerCommands)
  const svcs = opened.store.svcs
  const [categories, accounts, vendors] = await Promise.all([
    svcs.accountCategories.findAccountCategoriesAll(),
    svcs.accounts.findAccountsAll(),
    svcs.vendors.findVendorsAll(),
  ])
  const ledger: Ledger = { categories, accounts, vendors }
  return { svcs, ledger, session }
}
