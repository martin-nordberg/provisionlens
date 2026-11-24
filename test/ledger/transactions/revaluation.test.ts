import { describe, expect, test } from 'bun:test'
import { acctIdNetWorth } from '@/ledger/accounts/NetWorthAccount.ts'
import { revaluationEntries } from '@/ledger/transactions/revaluation.ts'

// FR-LED-9, D: OQ-LED-5: market changes are entered against Net Worth.

describe('revaluations', () => {
  test('a gain debits the account and credits Net Worth; a loss the reverse', () => {
    expect(revaluationEntries('a', 100_000, 112_345)).toEqual([
      { acctId: 'a', debit: 12_345, credit: 0 },
      { acctId: acctIdNetWorth, debit: 0, credit: 12_345 },
    ])
    expect(revaluationEntries('a', 100_000, 90_000)).toEqual([
      { acctId: 'a', debit: 0, credit: 10_000 },
      { acctId: acctIdNetWorth, debit: 10_000, credit: 0 },
    ])
  })

  test('no change, no entries', () => {
    expect(revaluationEntries('a', 5, 5)).toBeNull()
  })
})
