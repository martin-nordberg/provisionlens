import { describe, expect, test } from 'bun:test'
import { estimateBudgetTax } from '@/engine/budget/estimatedTax.ts'
import { type ExpandLine, expandBudget } from '@/engine/budget/expand.ts'
import { budgetPlanItems, excludedBecause, homeCosts } from '@/engine/budget/toPlan.ts'
import { assemblePlan } from '@/engine/model/assemble.ts'
import type { LedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { centsToDollars } from '@/engine/money/index.ts'
import { federalRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { emptyFederalInput, federalTax } from '@/engine/tax/federal.ts'
import { type Pattern, patternSchema } from '@/ledger/budget/pattern.ts'
import { CURRENT_SCHEMA_VERSION, PlanDocument } from '@/schema/model.ts'

// FR-BUD-23, FR-BUD-25, FR-TAX-12, D: OQ-BUD-8, D: OQ-BUD-12: next year's budget is the plan's year 1, by planning group;
// the estimated tax sits beside withholding.

const roles: Record<string, string> = {
  salary: 'wages',
  federal: 'federal-income-tax',
  groceries: 'essential-living',
  fun: 'discretionary',
  church: 'charitable-giving',
  repairs: 'other-expense',
  roof: 'other-expense',
  propTax: 'property-tax',
  doctor: 'medical-out-of-pocket',
  gym: 'other-expense',
}
const typeOf = (t: string) => (t === 'salary' ? 'INCOME' : 'EXPENSE') as never
const line = (id: string, pattern: object, description = '', acctId = id): ExpandLine & { description: string } => ({
  id,
  acctId: acctId as never,
  description,
  pattern: patternSchema.parse(pattern) as Pattern,
})
const monthly = (amount: number, year: number, extra: object = {}) => ({
  kind: 'recurring',
  amount,
  frequency: { unit: 'month', every: 1 },
  anchor: `${year}-01-01`,
  ...extra,
})
const lines = (year: number) => [
  line('salary', monthly(800_000, year)),
  line('federal', monthly(90_000, year)),
  line('groceries', monthly(60_000, year)),
  line('fun', { kind: 'seasonal', annual: 360_000, profile: 'Holidays' }),
  line('church', { kind: 'percentage', rate: 0.1, base: 'gross-income' }),
  line('repairs', { kind: 'irregular', annual: 120_000 }),
  line('trip', { kind: 'one-time', date: `${year}-06-15`, amount: 500_000 }, 'Trip', 'fun'),
  line(
    'roof',
    { kind: 'recurring', amount: 1_000_000, frequency: { unit: 'year', every: 5 }, anchor: `${year}-03-01` },
    'Roof',
  ),
  line('gym', monthly(5_000, year, { end: `${year}-06-30` }), 'Gym'),
  line('propTax', monthly(30_000, year)),
  line('doctor', { kind: 'irregular', annual: 240_000 }),
]
const ctx = { typeOf, roleOf: (t: string) => roles[t], inflation: 0.025 }
const budgetYear = (year: number) => {
  const ls = lines(year)
  return { year, lines: ls, occurrences: expandBudget(ls, year, { roles: new Map(Object.entries(roles)) }).occurrences }
}
// Year 1's spending the plan takes: groceries 7,200, fun 3,600 + trip 5,000, giving 9,600, repairs 1,200, roof 10,000,
// gym 300, and property tax since the plan has no home; not federal tax (the engine's) or the doctor (healthcare's).
const joined = 7_200 + 3_600 + 5_000 + 9_600 + 1_200 + 10_000 + 300 + 3_600 // property tax: no home in the plan

const plan = PlanDocument.parse({
  schemaVersion: CURRENT_SCHEMA_VERSION,
  household: {
    baseDate: '2027-01',
    people: {
      person1: { birthDate: '1975-05-01', sex: 'male', ss: { status: 'not_claiming' } },
      person2: { birthDate: '1976-07-01', sex: 'female', ss: { status: 'not_claiming' } },
    },
  },
  scenarios: [
    {
      id: 'base',
      name: 'Base',
      expensesFrom: 'budget',
      accounts: [{ type: 'taxable', owner: 'joint', balance: 2_000_000 }],
      expenses: { items: [{ label: 'Entered', annual: 99_999, start: '2027-01' }] },
      assumptions: { mortality: { mode: 'fixed' } },
    },
  ],
})

describe('the budget as the plan’s year 1', () => {
  test('items by planning group; one-time, ending and every-N-years lines; excluded costs', () => {
    const p = budgetPlanItems(budgetYear(2027), null, ctx, false)
    const sumIn = (items: typeof p.items, y: number) =>
      items
        .filter((i) =>
          i.oneTime ? i.start.startsWith(`${y}`) : i.start <= `${y}-12` && (!i.end || i.end >= `${y}-01`),
        )
        .reduce((s, i) => s + i.annual, 0)
    expect(sumIn([...p.items, ...p.discretionary], 2027)).toBeCloseTo(joined, 6)
    expect(p.excluded.map((e) => e.lineId).sort()).toEqual(['doctor', 'federal'])
    // With a home, the home model carries property tax.
    expect(budgetPlanItems(budgetYear(2027), null, ctx, true).excluded.map((e) => e.lineId)).toContain('propTax')
    expect(p.discretionary.map((i) => [i.label, i.oneTime])).toEqual([
      ['Trip', true],
      ['Wants', false],
    ])
    // The gym ends this year; the trip doesn't repeat; the roof comes back every 5 years.
    expect(sumIn([...p.items, ...p.discretionary], 2028)).toBeCloseTo(joined - 300 - 5_000 - 10_000, 6)
    expect(
      p.items
        .filter((i) => i.label === 'Roof')
        .map((i) => i.start)
        .slice(0, 3),
    ).toEqual(['2027-03', '2032-03', '2037-03'])
    expect(p.items.find((i) => i.label === 'Giving')?.deductible).toBe('charity')
  })

  test('the engine’s year 1 expenses equal the budget’s annual totals', () => {
    // The ledger's facts: no accounts, only the budget for year 1 (P15.2's assemblePlan joins it).
    const facts: LedgerFacts = {
      asOf: '2026-12-31',
      accounts: [],
      balances: new Map(),
      lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
      budget: {
        year1: budgetYear(2027),
        year2: null,
        types: new Map(Object.keys(roles).map((t) => [t, typeOf(t)])),
        roles: new Map(Object.entries(roles)),
      },
    }
    const prep = prepare(assemblePlan(plan, facts))
    const rows = runDeterministic(prep, prep.people[0].age.fraMonth).rows!
    const year1 = rows.find((r) => r.year === 2027)!
    expect(year1.expenses).toBeCloseTo(joined, 4)
    // A scenario that keeps its entered expenses is untouched.
    const entered = assemblePlan({ ...plan, scenarios: [{ ...plan.scenarios[0]!, expensesFrom: 'entered' }] }, facts)
    expect(entered.scenarios[0]!.expenses.items[0]!.annual).toBe(99_999)
  })

  test('the year after’s draft is year 2, in base-date dollars', () => {
    const y2 = budgetYear(2028)
    // Year 2 budgets groceries at $660 a month.
    const groceries = y2.lines.find((l) => l.id === 'groceries')!
    ;(groceries.pattern as { amount: number }).amount = 66_000
    y2.occurrences.splice(
      0,
      y2.occurrences.length,
      ...expandBudget(y2.lines, 2028, { roles: new Map(Object.entries(roles)) }).occurrences,
    )
    const p = budgetPlanItems(budgetYear(2027), y2, ctx, false)
    const essentials = p.items.filter((i) => i.label === 'Needs')
    expect(essentials.map((i) => [i.start, i.end])).toEqual([
      ['2027-01', '2027-12'],
      ['2028-01', undefined],
    ])
    expect(essentials[1]!.annual).toBeCloseTo(7_920 / 1.025, 6)
  })
})

describe('the estimated tax beside withholding', () => {
  test('matches the tax engine on the budget’s income, with the refund or amount owed', () => {
    const year = federalRules.latestYear
    const occ = budgetYear(year).occurrences
    const est = estimateBudgetTax(
      year,
      occ,
      (a) => roles[a],
      () => 0,
      { status: 'mfj', birthYears: [1975, 1976] },
      0.025,
    )
    const direct = federalTax({
      ...emptyFederalInput(year, 'mfj'),
      taxableMax: est.payrollTax > 0 ? 1e9 : 0,
      wagesByPerson: [96_000, 0],
      seByPerson: [0, 0],
      itemized: { propertyTax: 3_600, mortgageInterest: 0, medical: 2_400, charity: 9_600 },
    })
    expect(centsToDollars(est.federalIncomeTax)).toBeCloseTo(direct.incomeTax, 2)
    expect(est.federalPaid).toBe(1_080_000)
    expect(est.federalBalance).toBe(est.federalPaid - est.federalIncomeTax)
    expect(est.stateIncomeTax).toBe(0) // no state given
    // Payroll: 7.65% of $96,000 under the wage base.
    expect(centsToDollars(est.payrollTax)).toBeCloseTo(96_000 * 0.0765, 2)
  })

  test('South Carolina’s tax is added when the household lives there', () => {
    const year = federalRules.latestYear
    const est = estimateBudgetTax(
      year,
      budgetYear(year).occurrences,
      (a) => roles[a],
      () => 0,
      { status: 'mfj', birthYears: [1975, 1976], state: 'SC' },
      0.025,
    )
    expect(est.stateIncomeTax).toBeGreaterThan(0)
    expect(est.stateBalance).toBe(-est.stateIncomeTax)
  })
})

// P15.3: the plan's debts are the loan accounts and pay their own interest, so the budget's loan interest isn't also
// spending; a mortgage's interest stays out only while the home models the mortgage (with no home, it isn't a debt).
describe('loan interest in the budget', () => {
  test('is left out once debts come from the loan accounts', () => {
    expect(excludedBecause('student-loan-interest', false, true)).toContain('debts carry their interest')
    expect(excludedBecause('other-interest', true, true)).toContain('debts carry their interest')
    expect(excludedBecause('mortgage-interest', true, true)).toContain('home model')
    expect(excludedBecause('mortgage-interest', false, true)).toBeNull()
    // Before schema 6 (the reference join), it was spending.
    expect(excludedBecause('student-loan-interest', false)).toBeNull()
  })
})

// P15.4: with a home, the budget's ongoing home lines are its costs; a one-off home cost stays spending.
describe('home lines in the budget', () => {
  const lines = [
    {
      id: 'tax',
      acctId: 'accttax',
      pattern: patternSchema.parse({
        kind: 'recurring',
        amount: 30_000,
        frequency: { unit: 'month', every: 1 },
        anchor: '2027-01-15',
      }),
    },
    { id: 'hoa', acctId: 'accthoa', pattern: patternSchema.parse({ kind: 'irregular', annual: 120_000 }) },
    {
      id: 'roof',
      acctId: 'acctfix',
      pattern: patternSchema.parse({ kind: 'one-time', date: '2027-05-01', amount: 1_500_000 }),
    },
  ] as ExpandLine[]
  const year1 = { year: 2027, lines, occurrences: expandBudget(lines, 2027).occurrences }
  const roles = new Map([
    ['accttax', 'property-tax'],
    ['accthoa', 'hoa-dues'],
    ['acctfix', 'home-maintenance'],
  ])
  const ctx = { typeOf: () => 'EXPENSE' as const, roleOf: (t: string) => roles.get(t), inflation: 0.025 }

  test('ongoing lines are the home’s costs (dues as upkeep); a one-time roof is spending', () => {
    expect(homeCosts(year1, ctx)).toEqual({ propertyTax: 3_600, insurance: 0, maintenance: 1_200 })
    const plan = budgetPlanItems(year1, null, { ...ctx, homeCostsFromBudget: true }, true)
    expect(plan.excluded.map((e) => e.lineId).sort()).toEqual(['hoa', 'tax'])
    expect(plan.items.map((i) => [i.annual, i.oneTime])).toEqual([[15_000, true]])
    // Without a home they're all spending; before schema 7 a home left them all out.
    expect(budgetPlanItems(year1, null, { ...ctx, homeCostsFromBudget: true }, false).excluded).toEqual([])
    expect(budgetPlanItems(year1, null, ctx, true).excluded.length).toBe(3)
  })
})
