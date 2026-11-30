import { describe, expect, test } from 'bun:test'
import { type ExpandLine, expandBudget } from '@/engine/budget/expand.ts'
import { loanStates } from '@/engine/budget/loanPayment.ts'
import { percentageTarget } from '@/engine/budget/percentage.ts'
import { amortize, levelPayment } from '@/engine/building/loans.ts'
import { type Pattern, patternSchema } from '@/ledger/budget/pattern.ts'

// FR-BUD-6 (loan payment, percentage), FR-BUD-22, D: OQ-BUD-11, D: OQ-BUD-16: a mortgage payment splits into interest
// and principal by its amortization; giving at 10% of gross follows budgeted income, and its tracking target follows
// actual income.

const line = (id: string, acctId: string, pattern: object): ExpandLine => ({
  id,
  acctId: acctId as never,
  pattern: patternSchema.parse(pattern) as Pattern,
})

const accounts = [
  { id: 'mortgage', role: 'mortgage', roleAttrs: { rate: 0.06, payment: 179_865 } },
  { id: 'mtgInterest', role: 'mortgage-interest', roleAttrs: { loan: 'mortgage' } },
  { id: 'wages', role: 'wages', roleAttrs: {} },
  { id: 'fedTax', role: 'federal-income-tax', roleAttrs: {} },
  { id: 'church', role: 'charitable-giving', roleAttrs: {} },
] as never
const roles = new Map((accounts as { id: string; role: string }[]).map((a) => [a.id, a.role]))

describe('loan payments', () => {
  test('a $300,000 mortgage at 6% over 30 years: the payment and the first rows of its table', () => {
    // Standard amortization: payment $1,798.65; month 1 interest $1,500.00, principal $298.65; month 2 interest
    // $1,498.51, principal $300.14.
    expect(Math.round(levelPayment(30_000_000, 0.06, 360))).toBe(179_865)
    const rows = amortize({ balance: 30_000_000, annualRate: 0.06, payment: 179_865, round: Math.round }, 360)
    expect(rows.slice(0, 2).map((r) => [r.interest, r.principal])).toEqual([
      [150_000, 29_865],
      [149_851, 30_014],
    ])
    // The rounded payment leaves a residual of a few cents to a dollar or two, which one more (small) payment clears.
    expect(rows.at(-1)!.balance).toBeLessThan(200)
    const all = amortize({ balance: 30_000_000, annualRate: 0.06, payment: 179_865, round: Math.round }, 400)
    expect(all).toHaveLength(361)
    expect(all.at(-1)!.balance).toBe(0)
  })

  test('the budget splits each payment into principal on the loan and interest on its interest account', () => {
    const loans = loanStates(accounts, new Map([['mortgage', 30_000_000]]), '2026-12-31')
    const lines = [line('pay', 'mortgage', { kind: 'loan-payment', day: 1 })]
    const y = expandBudget(lines, 2027, { loans, roles })
    const principal = y.byTarget.get('mortgage')!
    const interest = y.byTarget.get('mtgInterest')!
    expect([interest[0], principal[0], interest[1], principal[1]]).toEqual([150_000, 29_865, 149_851, 30_014])
    // Each month's parts add up to the payment, and the year's principal matches the closed-form balance.
    for (let m = 0; m < 12; m++) expect(principal[m]! + interest[m]!).toBe(179_865)
    const g = 1.005 ** 12
    const balance12 = 30_000_000 * g - (179_865 * (g - 1)) / 0.005
    expect(Math.abs(principal.reduce((s, v) => s + v, 0) - (30_000_000 - balance12))).toBeLessThan(5)
    // The line's own total is the principal; interest is on the interest account.
    expect(y.byLine.get('pay')).toEqual(principal)

    // Next year's draft starts from the balance the loan will have by then: its January is payment 13.
    const table = amortize({ balance: 30_000_000, annualRate: 0.06, payment: 179_865, round: Math.round }, 13)
    const y2028 = expandBudget(lines, 2028, { loans, roles })
    expect(y2028.byTarget.get('mtgInterest')![0]).toBe(table[12]!.interest)

    // Extra principal shortens the loan; an override replaces the role's payment.
    const extra = expandBudget([line('pay', 'mortgage', { kind: 'loan-payment', day: 1, extra: 10_000 })], 2027, {
      loans,
      roles,
    })
    expect(extra.byTarget.get('mortgage')![0]).toBe(39_865)
  })

  test('a loan paid off within the year stops; one without an interest account budgets principal only', () => {
    const loans = loanStates(accounts, new Map([['mortgage', 500_000]]), '2026-12-31')
    const y = expandBudget([line('pay', 'mortgage', { kind: 'loan-payment', day: 15 })], 2027, { loans, roles })
    const principal = y.byTarget.get('mortgage')!
    expect(principal.slice(0, 3).every((v) => v > 0)).toBe(true)
    expect(principal[3]).toBe(0)
    expect(principal.reduce((s, v) => s + v, 0)).toBe(500_000)

    const alone = loanStates([accounts[0]] as never, new Map([['mortgage', 30_000_000]]), '2026-12-31')
    const y2 = expandBudget([line('pay', 'mortgage', { kind: 'loan-payment', day: 1 })], 2027, { loans: alone })
    expect([...y2.byTarget.keys()]).toEqual(['mortgage'])
  })
})

describe('percentage lines', () => {
  const pay = { kind: 'recurring', amount: 325_000, frequency: { unit: 'week', every: 2 }, anchor: '2027-01-01' }
  const lines = [
    line('salary', 'wages', pay),
    line('withholding', 'fedTax', { ...pay, amount: 50_000 }),
    line('giving', 'church', { kind: 'percentage', rate: 0.1, base: 'gross-income' }),
  ]

  test('giving at 10% of gross follows budgeted income, three-paycheck months included', () => {
    const y = expandBudget(lines, 2027, { roles })
    const giving = y.byLine.get('giving')!
    expect(giving[0]).toBe(97_500) // three paychecks in January
    expect(giving[1]).toBe(65_000)
    expect(giving.reduce((s, v) => s + v, 0)).toBe(27 * 32_500)
    expect(y.occurrences.find((o) => o.lineId === 'giving')?.date).toBe('2027-01-31')
  })

  test('of net income: gross less the taxes taken from it', () => {
    const net = [...lines.slice(0, 2), line('giving', 'church', { kind: 'percentage', rate: 0.1, base: 'net-income' })]
    expect(expandBudget(net, 2027, { roles }).byLine.get('giving')![1]).toBe(2 * 27_500)
  })

  test('tracking follows actual income', () => {
    const actualGross = [975_000, 650_000, 700_000, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    expect(percentageTarget(0.1, actualGross).slice(0, 3)).toEqual([97_500, 65_000, 70_000])
  })
})
