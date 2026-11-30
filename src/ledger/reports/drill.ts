import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { Transaction } from '@/ledger/transactions/Transaction.ts'

// Drill-down [FR-RPT-3, NFR-TEST-16]: a report amount opens the transactions behind it. Each transaction's amount
// there is its entries in the drilled accounts, in each account type's normal direction, so the listed amounts add
// up to the report's amount.

const debitNormal = (t: AcctTypeStr) => t === 'ASSET' || t === 'EXPENSE'

export function drilledAmount(
  txn: Transaction,
  acctIds: ReadonlySet<string>,
  typeOf: ReadonlyMap<string, AcctTypeStr>,
): number {
  let sum = 0
  for (const e of txn.entries) {
    if (!acctIds.has(e.acctId)) continue
    const t = typeOf.get(e.acctId)
    if (!t) continue
    sum += debitNormal(t) ? e.debit - e.credit : e.credit - e.debit
  }
  return sum
}
