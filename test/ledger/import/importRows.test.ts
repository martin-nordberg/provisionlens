import { describe, expect, test } from 'bun:test'
import { type ExistingLine, findDuplicates, type ImportRow, importTransaction } from '@/ledger/import/importRows.ts'

// FR-IMP-2: duplicates by bank id, or by amount, date and description; never dropped silently (the page shows them).

const row = (line: number, postDate: string, amount: number, description: string, fitId?: string): ImportRow => ({
  line,
  postDate,
  clearedDate: postDate,
  description,
  code: '',
  amount,
  ...(fitId ? { fitId } : {}),
})
const existing = (
  txnId: string,
  postDate: string,
  amount: number,
  description: string,
  fitId?: string,
): ExistingLine => ({
  txnId,
  postDate,
  amount,
  description,
  ...(fitId ? { fitId } : {}),
})

describe('duplicate detection', () => {
  test('the same amount within three days is a possible duplicate; further apart, or a different amount, is not', () => {
    const dups = findDuplicates(
      [
        row(2, '2025-01-05', -5_000, 'CORNER GROCER #12'),
        row(3, '2025-01-20', -5_000, 'Corner Grocer'),
        row(4, '2025-01-05', -5_001, 'x'),
      ],
      [existing('t1', '2025-01-03', -5_000, 'Corner Grocer')],
    )
    expect([...dups.keys()]).toEqual([2])
  })

  test('a shared description word decides between candidates; each existing transaction matches once', () => {
    const dups = findDuplicates(
      [row(2, '2025-01-05', -2_000, 'Shell fuel'), row(3, '2025-01-05', -2_000, 'Pizza place')],
      [existing('a', '2025-01-05', -2_000, 'Pizza'), existing('b', '2025-01-06', -2_000, 'Shell')],
    )
    expect(dups.get(2)?.txnId).toBe('b')
    expect(dups.get(3)?.txnId).toBe('a')
  })

  test('bank ids match exactly, whatever the dates', () => {
    const dups = findDuplicates(
      [row(2, '2025-02-01', -100, 'A', 'FIT1')],
      [existing('t', '2024-12-01', -999, 'B', 'FIT1')],
    )
    expect(dups.get(2)?.txnId).toBe('t')
  })
})

describe('the transaction for a row', () => {
  test('money out credits the account and debits the counter account; flagged for review when guessed', () => {
    expect(
      importTransaction(
        row(2, '2025-01-05', -5_000, 'Grocer'),
        'chk',
        { kind: 'transfer', counterAcctId: 'food', needsReview: true },
        'txn1',
      ),
    ).toEqual({
      id: 'txn1',
      postDate: '2025-01-05',
      clearedDate: '2025-01-05',
      description: 'Grocer',
      code: '',
      needsReview: true,
      entries: [
        { acctId: 'chk', debit: 0, credit: 5_000 },
        { acctId: 'food', debit: 5_000, credit: 0 },
      ],
    })
  })

  test('a matched paycheck is entered as the template’s split; skipped rows make nothing', () => {
    const paycheck = { gross: 300_000, deposit: 'chk', deductions: [{ acctId: 'fed', amount: 41_250 }], employer: [] }
    const t = importTransaction(
      row(3, '2025-01-15', 258_750, 'ACME'),
      'chk',
      { kind: 'paycheck', wagesAcctId: 'sal', paycheck },
      'txn2',
    )
    expect(t?.entries).toEqual([
      { acctId: 'sal', debit: 0, credit: 300_000 },
      { acctId: 'fed', debit: 41_250, credit: 0 },
      { acctId: 'chk', debit: 258_750, credit: 0 },
    ])
    expect(importTransaction(row(4, '2025-01-15', 1, 'x'), 'chk', { kind: 'skip' }, 'txn3')).toBeNull()
  })
})
