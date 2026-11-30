import type { Account } from '@/ledger/accounts/Account.ts'
import { columnAmounts } from '@/ledger/reports/grouping.ts'
import type { RangeTotal } from '@/ledger/services/reports/IReportQrySvc.ts'

// The vendor report [RPT-LED-10]: what each vendor was paid (its expense entries) and paid you (its income
// entries), per range. Transfers and other entries with a vendor count toward neither.

export interface VendorTotal {
  vndrId: string
  spent: number[]
  received: number[]
}

export function vendorTotals(
  totals: readonly RangeTotal[],
  accounts: readonly Account[],
  columns: number,
): Map<string, VendorTotal> {
  const type = new Map(accounts.map((a) => [a.id as string, a.acctType]))
  const out = new Map<string, VendorTotal>()
  for (const [key, values] of columnAmounts(totals, accounts, columns, true)) {
    const [vndrId, acctId] = key.split('|') as [string, string]
    if (vndrId === 'none') continue
    const t = type.get(acctId)
    if (t !== 'EXPENSE' && t !== 'INCOME') continue
    let v = out.get(vndrId)
    if (!v) {
      v = { vndrId, spent: new Array<number>(columns).fill(0), received: new Array<number>(columns).fill(0) }
      out.set(vndrId, v)
    }
    const target = t === 'EXPENSE' ? v.spent : v.received
    for (let i = 0; i < columns; i++) target[i]! += values[i]!
  }
  return out
}
