import { acctIdNetWorth } from '@/ledger/accounts/NetWorthAccount.ts'

// Revaluations [FR-LED-9, D: OQ-LED-5]: investment and property accounts are tracked by balance, and market changes
// are recorded as an entry against Net Worth, typically from a monthly statement (as Checquery does for home
// values). Only ASSET accounts are revalued.

/** The entries that move an asset account from `current` to `value` (cents), or null when there's no change. */
export function revaluationEntries(
  acctId: string,
  current: number,
  value: number,
): { acctId: string; debit: number; credit: number }[] | null {
  const change = value - current
  if (change === 0) return null
  return change > 0
    ? [
        { acctId, debit: change, credit: 0 },
        { acctId: acctIdNetWorth, debit: 0, credit: change },
      ]
    : [
        { acctId, debit: 0, credit: -change },
        { acctId: acctIdNetWorth, debit: -change, credit: 0 },
      ]
}
