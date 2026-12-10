import { describe, expect, test } from 'bun:test'
import {
  dateMove,
  type ExistingLine,
  findDuplicates,
  type ImportRow,
  importTransaction,
} from '@/ledger/import/importRows.ts'

// FR-IMP-2: duplicates by bank id, a check's number, or by amount, date and description; never dropped silently (the
// page shows them). A matched transaction on another date moves to the bank's date (D: OQ-LED-10).

const row = (
  line: number,
  date: string,
  amount: number,
  description: string,
  fitId?: string,
  code = '',
): ImportRow => ({
  line,
  date,
  description,
  code,
  amount,
  ...(fitId ? { fitId } : {}),
})
const existing = (
  txnId: string,
  date: string,
  amount: number,
  description: string,
  fitId?: string,
  code = '',
): ExistingLine => ({
  txnId,
  date,
  code,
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

  test('a check matches its number and amount for up to 90 days, ahead of a same-amount match nearer the date', () => {
    const dups = findDuplicates(
      [
        row(2, '2025-02-03', -80_000, 'CHECK 1043', undefined, '1043'),
        row(3, '2025-05-01', -90_000, 'CHECK 1044', undefined, '1044'),
        row(4, '2025-02-03', -70_000, 'CHECK 1045', undefined, '1045'),
      ],
      [
        existing('rent', '2025-01-02', -80_000, 'Rent', undefined, '1043'),
        existing('same', '2025-02-02', -80_000, 'Something else'),
        existing('late', '2025-01-15', -90_000, 'Roof', undefined, '1044'), // 106 days: too long
        existing('other', '2025-01-20', -71_000, 'Wrong amount', undefined, '1045'),
      ],
    )
    expect(dups.get(2)?.txnId).toBe('rent')
    expect(dups.has(3)).toBe(false)
    expect(dups.has(4)).toBe(false)
  })
})

describe('moving a matched transaction to the bank’s date', () => {
  test('a different date moves; the same date doesn’t', () => {
    const check = row(2, '2025-02-03', -80_000, 'CHECK 1043', undefined, '1043')
    expect(dateMove(check, existing('rent', '2025-01-02', -80_000, 'Rent', undefined, '1043'))).toEqual({
      id: 'rent',
      date: '2025-02-03',
    })
    expect(dateMove(check, existing('rent', '2025-02-03', -80_000, 'Rent', undefined, '1043'))).toBeNull()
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
      date: '2025-01-05',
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
