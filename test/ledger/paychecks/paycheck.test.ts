import { describe, expect, test } from 'bun:test'
import {
  netPay,
  type Paycheck,
  type PaycheckAccount,
  paycheckEntries,
  paycheckProblems,
  paycheckSummary,
} from '@/ledger/paychecks/paycheck.ts'

// FR-LED-10, D: OQ-LED-6, D: OQ-ROLE-6: a paycheck as one split transaction, and the savings rate's inputs.

const accounts: PaycheckAccount[] = [
  { id: 'wages', name: 'Salary', acctType: 'INCOME', role: 'wages' },
  { id: 'match', name: 'Employer match', acctType: 'INCOME', role: 'employer-contributions' },
  { id: 'chk', name: 'Checking', acctType: 'ASSET', role: 'checking' },
  { id: '401k', name: '401(k)', acctType: 'ASSET', role: 'traditional-employer-plan' },
  { id: 'hsa', name: 'HSA', acctType: 'ASSET', role: 'hsa' },
  { id: 'fed', name: 'Federal', acctType: 'EXPENSE', role: 'federal-income-tax' },
  { id: 'state', name: 'State', acctType: 'EXPENSE', role: 'state-income-tax' },
  { id: 'ss', name: 'Social Security', acctType: 'EXPENSE', role: 'social-security-tax' },
  { id: 'med', name: 'Medicare', acctType: 'EXPENSE', role: 'medicare-tax' },
  { id: 'ins', name: 'Health insurance', acctType: 'EXPENSE', role: 'health-insurance' },
]

/** A $4,000.00 biweekly paycheck: 6% to the 401(k) with a 4% match, $100 to the HSA, taxes and a premium. */
const paycheck: Paycheck = {
  gross: 400_000,
  deposit: 'chk',
  deductions: [
    { acctId: '401k', amount: 24_000 },
    { acctId: 'hsa', amount: 10_000 },
    { acctId: 'fed', amount: 38_500 },
    { acctId: 'state', amount: 15_000 },
    { acctId: 'ss', amount: 24_800 },
    { acctId: 'med', amount: 5_800 },
    { acctId: 'ins', amount: 12_500 },
  ],
  employer: [{ incomeAcctId: 'match', planAcctId: '401k', amount: 16_000 }],
}

describe('paychecks', () => {
  test('net pay is gross less every deduction', () => {
    // 4000 − (240 + 100 + 385 + 150 + 248 + 58 + 125) = 2694
    expect(netPay(paycheck)).toBe(269_400)
  })

  test('the savings rate’s inputs: gross income includes the employer contribution; contributions count both sides', () => {
    expect(paycheckSummary(paycheck, accounts)).toEqual({
      grossIncome: 416_000,
      gross: 400_000,
      employerContributions: 16_000,
      employeeContributions: 34_000,
      taxes: 84_100,
      otherDeductions: 12_500,
      net: 269_400,
    })
  })

  test('the entries balance: gross and the match are credits, everything else debits', () => {
    const entries = paycheckEntries('wages', paycheck)
    const debits = entries.reduce((s, e) => s + e.debit, 0)
    const credits = entries.reduce((s, e) => s + e.credit, 0)
    expect(debits).toBe(credits)
    expect(credits).toBe(416_000)
    expect(entries[0]).toEqual({ acctId: 'wages', debit: 0, credit: 400_000 })
    expect(entries.find((e) => e.acctId === 'chk')).toEqual({ acctId: 'chk', debit: 269_400, credit: 0 })
    expect(entries.slice(-2)).toEqual([
      { acctId: '401k', debit: 16_000, credit: 0 },
      { acctId: 'match', debit: 0, credit: 16_000 },
    ])
  })

  test('zero lines are left out', () => {
    const p = { ...paycheck, deductions: [{ acctId: 'fed', amount: 0 }], employer: [] }
    expect(paycheckEntries('wages', p).map((e) => e.acctId)).toEqual(['wages', 'chk'])
  })

  test('problems: deductions over gross, missing accounts, and accounts of the wrong type', () => {
    expect(paycheckProblems(paycheck, accounts)).toEqual([])
    expect(paycheckProblems({ ...paycheck, gross: 100_000 }, accounts)).toEqual([
      'The deductions are more than the gross pay.',
    ])
    expect(paycheckProblems({ ...paycheck, deposit: 'fed' }, accounts)).toEqual([
      'Net pay can only go to an asset account, not Federal.',
    ])
    expect(
      paycheckProblems({ ...paycheck, employer: [{ incomeAcctId: 'chk', planAcctId: 'gone', amount: 1 }] }, accounts),
    ).toEqual(['An employer contribution’s account no longer exists.'])
  })
})
