import { describe, expect, test } from 'bun:test'
import { amortize, scheduleDebts } from '@/engine/building/loans.ts'
import { debtSpecs } from '@/engine/building/prepareBuilding.ts'
import { parseYM } from '@/engine/core/dates.ts'
import {
  balancesByYear,
  chosenLoans,
  compareStrategies,
  debtGoalMet,
  extraNeeded,
  mortgagePaydown,
  planOutcome,
} from '@/engine/goals/debtFree.ts'
import { Goal, Scenario } from '@/schema/model.ts'

// P9.6 [FR-GOAL-5, FR-GOAL-6, FR-GOAL-7, FR-GOAL-22, RPT-BLD-4, RPT-BLD-5]: the debt-free date and the extra payment
// needed match P8.2's loan engine; the mortgage paydown's interest saved matches amortization.

const base = parseYM('2027-01')
const scenario = Scenario.parse({
  id: 's',
  name: 'S',
  debts: [
    { id: 'car', label: 'Car', kind: 'auto', balance: 18_000, asOf: '2026-12', rate: 0.07, payment: 450 },
    { id: 'card', label: 'Card', kind: 'credit-card', balance: 6_000, asOf: '2026-12', rate: 0.22, payment: 180 },
    {
      id: 'school',
      label: 'School',
      kind: 'federal-student',
      balance: 30_000,
      asOf: '2026-12',
      rate: 0.05,
      payment: 320,
    },
  ],
  debtStrategy: { kind: 'avalanche', extraMonthly: 300 },
  home: {
    value: 400_000,
    mortgage: { balance: 250_000, asOf: '2026-12', rate: 0.06, payment: 1_800, extraMonthly: 200 },
  },
})

describe('the debt-free date [FR-GOAL-22]', () => {
  const specs = chosenLoans(scenario, { debts: [], includeMortgage: false })

  test('equals the last payoff in P8.2’s schedule, for each strategy', () => {
    for (const row of compareStrategies(specs, 300, base)) {
      const sched = scheduleDebts(specs, { kind: row.kind, extraMonthly: 300 }, base + 600)
      const last = Math.max(...[...sched.outcomes.values()].map((o) => o.payoff!))
      expect(row.payoff).toBe(last)
    }
    // Avalanche pays the least interest; minimum payments the most.
    const [min, aval, snow] = compareStrategies(specs, 300, base)
    expect(aval!.interest).toBeLessThan(snow!.interest + 1e-6)
    expect(min!.interest).toBeGreaterThan(aval!.interest)
    expect(min!.payoff!).toBeGreaterThan(aval!.payoff!)
  })

  test('the extra payment needed: the smallest whole dollar that meets the target', () => {
    const target = parseYM('2030-12')
    const x = extraNeeded(specs, 'avalanche', target, base)!
    expect(x).toBeGreaterThan(0)
    const meets = (e: number) => planOutcome(specs, { kind: 'avalanche', extraMonthly: e }, base).payoff! <= target
    expect(meets(x)).toBe(true)
    expect(meets(x - 1)).toBe(false)
    // Already met: nothing extra.
    expect(extraNeeded(specs, 'avalanche', parseYM('2060-01'), base)).toBe(0)
  })

  test('chosen debts, and the mortgage included by default', () => {
    expect(chosenLoans(scenario, { debts: ['Card'], includeMortgage: false }).map((l) => l.id)).toEqual(['card'])
    expect(chosenLoans(scenario, { debts: [], includeMortgage: true }).map((l) => l.id)).toEqual([
      'car',
      'card',
      'school',
      'mortgage',
    ])
    expect(debtSpecs(scenario)).toHaveLength(3)
  })

  test('balances by year fall to zero (RPT-BLD-4)', () => {
    const rows = balancesByYear(specs, { kind: 'avalanche', extraMonthly: 300 }, base)
    expect(rows[0]!.year).toBe(2027)
    expect(Object.values(rows.at(-1)!.balances).every((b) => b <= 0.005)).toBe(true)
  })

  test('the goal is met when the plan’s own strategy pays off its debts by its date', () => {
    const g = (date: string) => Goal.parse({ id: 'd', kind: 'debt-free', date, debtFree: { includeMortgage: false } })
    const payoff = debtGoalMet(scenario, g('2040-01'), base)!.payoff!
    expect(debtGoalMet(scenario, g('2040-01'), base)!.met).toBe(true)
    expect(debtGoalMet(scenario, g('2027-06'), base)!.met).toBe(false)
    const loans = chosenLoans(scenario, { debts: [], includeMortgage: false })
    expect(payoff).toBe(planOutcome(loans, { kind: 'avalanche', extraMonthly: 300 }, base).payoff!)
  })
})

describe('mortgage paydown [FR-GOAL-6, RPT-BLD-5]', () => {
  const m = scenario.home!.mortgage!
  const r = mortgagePaydown(m, base, 0.06)

  test('interest saved matches amortization tables with and without the extra principal', () => {
    const plain = amortize({ balance: 250_000, annualRate: 0.06, payment: 1_800 }, 600)
    const extra = amortize({ balance: 250_000, annualRate: 0.06, payment: 1_800, extra: 200 }, 600)
    const sum = (rows: typeof plain) => rows.reduce((t, x) => t + x.interest, 0)
    expect(r.baseInterest).toBeCloseTo(sum(plain), 4)
    expect(r.interest).toBeCloseTo(sum(extra), 4)
    expect(r.interestSaved).toBeCloseTo(sum(plain) - sum(extra), 4)
    expect(r.basePayoff).toBe(base - 1 + plain.length)
    expect(r.payoff).toBe(base - 1 + extra.length)
  })

  test('paying down vs. investing the extra, valued at the original payoff', () => {
    expect(r.payDownThenInvest).toBeGreaterThan(0)
    expect(r.investInstead).toBeGreaterThan(0)
    // At a 6% return, the same as the loan's rate, the two come out close.
    expect(Math.abs(r.payDownThenInvest - r.investInstead) / r.investInstead).toBeLessThan(0.05)
  })

  test('the schedule by year ends at payoff', () => {
    expect(r.schedule[0]!.year).toBe(2027)
    expect(r.schedule.at(-1)!.balance).toBeLessThan(0.01)
  })
})
