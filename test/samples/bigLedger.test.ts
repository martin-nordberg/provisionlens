import { expect, test } from 'bun:test'
import { bigLedgerCommands } from '../../scripts/samples/bigLedger.ts'

// NFR-TEST-17: the speed check's generated household is the same every run, and about 3,000 transactions a year.
test('the generated household is deterministic and about the right size', () => {
  const a = bigLedgerCommands({ end: '2026-11-30', years: 1 })
  const b = bigLedgerCommands({ end: '2026-11-30', years: 1 })
  expect(a).toEqual(b)
  const transactions = a.filter((c) => c.entity === 'transactions')
  expect(transactions.length).toBeGreaterThan(2_700)
  expect(transactions.length).toBeLessThan(3_300)
  // Every transaction balances.
  for (const t of transactions) {
    const entries = t.input.entries as { debit: number; credit: number }[]
    expect(entries.reduce((s, e) => s + e.debit - e.credit, 0)).toBe(0)
  }
})
