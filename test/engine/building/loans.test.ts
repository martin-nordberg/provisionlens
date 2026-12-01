import { describe, expect, test } from 'bun:test'
import { amortize, type LoanSpec, levelPayment, scheduleDebts } from '@/engine/building/loans.ts'

// FR-GOAL-5, FR-GOAL-6, FR-GOAL-7, D: OQ-BLD-7, D: OQ-BLD-9: payoff dates and total interest match amortization tables
// for each strategy. Month indexes: 0 is the statement month; payments start the month after.

const sum = (rows: { interest: number }[]) => rows.reduce((s, r) => s + r.interest, 0)
const loan = (o: Partial<LoanSpec> & Pick<LoanSpec, 'id' | 'balance' | 'annualRate' | 'payment'>): LoanSpec => ({
  asOf: 0,
  ...o,
})

describe('one loan', () => {
  test('minimum payments follow the amortization table: $20,000 at 6% over 60 months', () => {
    const payment = levelPayment(20_000, 0.06, 60) // $386.66
    expect(payment).toBeCloseTo(386.66, 2)
    const s = scheduleDebts(
      [loan({ id: 'car', balance: 20_000, annualRate: 0.06, payment })],
      { kind: 'minimum', extraMonthly: 0 },
      200,
    )
    const table = amortize({ balance: 20_000, annualRate: 0.06, payment }, 100)
    const o = s.outcomes.get('car')!
    expect(o.payoff).toBe(60)
    expect(o.totalInterest).toBeCloseTo(sum(table), 6)
    expect(o.totalInterest).toBeCloseTo(3_199.36, 1) // 60 × 386.66 − 20,000
    // By year: 12 payments in year 0 (months 1–11) … the first year holds months 1–11.
    const y0 = s.years.get(0)!.get('car')!
    expect(y0.interest).toBeCloseTo(sum(table.slice(0, 11)), 6)
    expect(y0.balance).toBeCloseTo(table[10]!.balance, 6)
  })

  test('a mortgage with extra principal and a lump sum pays off sooner, saving interest [FR-GOAL-6]', () => {
    const base = { id: 'm', balance: 300_000, annualRate: 0.06, payment: levelPayment(300_000, 0.06, 360) }
    const plain = scheduleDebts([loan(base)], { kind: 'minimum', extraMonthly: 0 }, 400).outcomes.get('m')!
    const extra = scheduleDebts(
      [loan({ ...base, extraMonthly: 200 })],
      { kind: 'minimum', extraMonthly: 0 },
      400,
    ).outcomes.get('m')!
    const table = amortize({ balance: 300_000, annualRate: 0.06, payment: base.payment, extra: 200 }, 400)
    expect(plain.payoff).toBe(360)
    expect(extra.payoff).toBe(table.length)
    expect(extra.totalInterest).toBeCloseTo(sum(table), 6)
    const lump = scheduleDebts(
      [loan({ ...base, lumpSums: [{ month: 12, amount: 20_000 }] })],
      { kind: 'minimum', extraMonthly: 0 },
      400,
    )
    expect(lump.outcomes.get('m')!.payoff!).toBeLessThan(360)
    expect(lump.outcomes.get('m')!.totalInterest).toBeLessThan(plain.totalInterest)
  })

  test('a refinance changes the rate and payment from its month, with closing costs [D: OQ-BLD-9]', () => {
    const payment = levelPayment(200_000, 0.07, 360)
    const s = scheduleDebts(
      [
        loan({
          id: 'm',
          balance: 200_000,
          annualRate: 0.07,
          payment,
          refinances: [{ month: 25, rate: 0.05, termMonths: 300, closingCosts: 3_000 }],
        }),
      ],
      { kind: 'minimum', extraMonthly: 0 },
      500,
    )
    const before = amortize({ balance: 200_000, annualRate: 0.07, payment }, 24)
    const after = amortize(
      { balance: before[23]!.balance, annualRate: 0.05, payment: levelPayment(before[23]!.balance, 0.05, 300) },
      400,
    )
    const o = s.outcomes.get('m')!
    expect(o.payoff).toBe(24 + after.length)
    expect(after.length).toBe(300)
    expect(o.totalInterest).toBeCloseTo(sum(before) + sum(after), 4)
    expect(s.years.get(2)!.get('m')!.closingCosts).toBe(3_000)
  })

  test('forgiveness removes the rest of the balance at its date [D: OQ-BLD-7]', () => {
    const s = scheduleDebts(
      [loan({ id: 'fed', balance: 60_000, annualRate: 0.05, payment: 400, forgiveness: { month: 120 } })],
      { kind: 'minimum', extraMonthly: 0 },
      400,
    )
    const table = amortize({ balance: 60_000, annualRate: 0.05, payment: 400 }, 119)
    const o = s.outcomes.get('fed')!
    expect(o.forgiven).toBeCloseTo(table[118]!.balance, 6)
    expect(o.payoff).toBe(120)
    expect(o.totalInterest).toBeCloseTo(sum(table), 6)
  })
})

describe('payoff strategies', () => {
  // A: $2,000 at 4%, $100 a month; B: $8,000 at 9%, $200 a month; $150 extra a month.
  const A = loan({ id: 'A', balance: 2_000, annualRate: 0.04, payment: 100 })
  const B = loan({ id: 'B', balance: 8_000, annualRate: 0.09, payment: 200 })
  /** Expected by phases from the amortization table: `first` gets `firstPay` until paid off; then the other. */
  function phases(first: LoanSpec, firstPay: number, second: LoanSpec, secondPay: number, combined: number) {
    const one = amortize({ balance: first.balance, annualRate: first.annualRate, payment: firstPay }, 600)
    const n = one.length
    const twoA = amortize({ balance: second.balance, annualRate: second.annualRate, payment: secondPay }, n - 1)
    // In the first loan's last month, the extra it didn't need goes to the second.
    const last = one[n - 1]!
    // Only the strategy's extra moves on: the part of the first loan's own minimum it didn't need is not redirected.
    const extra = firstPay - first.payment
    const spill = extra - Math.max(0, last.principal + last.interest - first.payment)
    const mid = amortize(
      { balance: twoA[n - 2]!.balance, annualRate: second.annualRate, payment: secondPay + spill },
      1,
    )
    const twoB = amortize({ balance: mid[0]!.balance, annualRate: second.annualRate, payment: combined }, 600)
    return {
      firstPayoff: n,
      secondPayoff: n + twoB.length,
      interest: sum(one) + sum(twoA) + sum(mid) + sum(twoB),
    }
  }
  const run = (plan: Parameters<typeof scheduleDebts>[1]) => {
    const s = scheduleDebts([A, B], plan, 600)
    return { A: s.outcomes.get('A')!, B: s.outcomes.get('B')! }
  }

  test('avalanche: the highest rate first, then the freed payment rolls over', () => {
    // B first: B pays 350 while A pays 100; A finishes first anyway (month 21), then B gets 450.
    const r = run({ kind: 'avalanche', extraMonthly: 150 })
    const one = amortize({ balance: 2_000, annualRate: 0.04, payment: 100 }, 600)
    const nA = one.length
    const b1 = amortize({ balance: 8_000, annualRate: 0.09, payment: 350 }, nA)
    const b2 = amortize({ balance: b1[nA - 1]!.balance, annualRate: 0.09, payment: 450 }, 600)
    expect(r.A.payoff).toBe(nA)
    expect(r.B.payoff).toBe(nA + b2.length)
    expect(r.A.totalInterest + r.B.totalInterest).toBeCloseTo(sum(one) + sum(b1) + sum(b2), 6)
  })

  test('snowball: the smallest balance first', () => {
    const e = phases(A, 250, B, 200, 450)
    const r = run({ kind: 'snowball', extraMonthly: 150 })
    expect(r.A.payoff).toBe(e.firstPayoff)
    expect(r.B.payoff).toBe(e.secondPayoff)
    expect(r.A.totalInterest + r.B.totalInterest).toBeCloseTo(e.interest, 6)
  })

  test('targeted: a chosen loan first; minimum: no extra and no rollover', () => {
    const t = run({ kind: 'targeted', extraMonthly: 150, target: 'A' })
    const s = run({ kind: 'snowball', extraMonthly: 150 })
    expect([t.A.payoff, t.B.payoff]).toEqual([s.A.payoff, s.B.payoff])
    const m = run({ kind: 'minimum', extraMonthly: 150 })
    expect(m.A.payoff).toBe(amortize({ balance: 2_000, annualRate: 0.04, payment: 100 }, 600).length)
    expect(m.B.payoff).toBe(amortize({ balance: 8_000, annualRate: 0.09, payment: 200 }, 600).length)
    // Avalanche saves interest over snowball here (B's rate is higher), and both over minimums.
    const av = run({ kind: 'avalanche', extraMonthly: 150 })
    const total = (x: typeof av) => x.A.totalInterest + x.B.totalInterest
    expect(total(av)).toBeLessThan(total(s))
    expect(total(s)).toBeLessThan(total(m))
  })
})
