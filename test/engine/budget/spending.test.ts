import { describe, expect, test } from 'bun:test'
import { type ExpandLine, expandBudget } from '@/engine/budget/expand.ts'
import { assemblePlan, budgetPlanFor } from '@/engine/model/assemble.ts'
import type { LedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { type Pattern, patternSchema } from '@/ledger/budget/pattern.ts'
import {
  CURRENT_SCHEMA_VERSION,
  type EngineHousehold,
  type ExpenseItemT,
  PlanDocument,
  type PlanScenarioT,
  SpendingChange,
  type SpendingChangeT,
} from '@/schema/model.ts'

// P15.9, U5, Q11, Q19, FR-BUD-23: spending is the budget's planning groups carried forward, with the scenario's dated
// changes on top; a base plus changes assembles to the items a hand-written plan has.

const roles: Record<string, string> = {
  groceries: 'essential-living',
  childcare: 'childcare',
  rent: 'rent',
  fun: 'discretionary',
  church: 'charitable-giving',
  federal: 'federal-income-tax',
}
const typeOf = () => 'EXPENSE' as const
const monthly = (id: string, amount: number): ExpandLine => ({
  id,
  acctId: id as never,
  pattern: patternSchema.parse({
    kind: 'recurring',
    amount,
    frequency: { unit: 'month', every: 1 },
    anchor: '2027-01-01',
  }) as Pattern,
})
// A year: groceries $7,200, childcare $12,000, rent $18,000, fun $3,600, church $6,000 and federal tax (the engine's).
const lines = [
  monthly('groceries', 60_000),
  monthly('childcare', 100_000),
  monthly('rent', 150_000),
  monthly('fun', 30_000),
  monthly('church', 50_000),
  monthly('federal', 90_000),
]
const roleMap = new Map(Object.entries(roles))
const budget = {
  year1: { year: 2027, lines, occurrences: expandBudget(lines, 2027, { roles: roleMap }).occurrences },
  year2: null,
  types: new Map(Object.keys(roles).map((t) => [t, typeOf()])),
  roles: roleMap,
}
const facts: LedgerFacts = {
  asOf: '2026-12-31',
  accounts: [],
  balances: new Map(),
  lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
  budget,
}

const change = (c: Record<string, unknown>): SpendingChangeT => SpendingChange.parse(c)
const changes: SpendingChangeT[] = [
  // Childcare ends in 2031.
  change({ label: 'Childcare ends', ledgerAcctId: 'childcare', percent: -1, start: '2031-01' }),
  // Needs +$6,000 a year from retirement.
  change({ label: 'Retired', group: 'essential', annual: 6_000, start: '2040-01' }),
  // Wants −20% at 75.
  change({ label: 'Slower', group: 'discretionary', percent: -0.2, start: '2045-06' }),
  // Housing +$1,200 a year for five years, not indexed.
  change({
    label: 'Storage unit',
    group: 'housing',
    annual: 1_200,
    start: '2030-01',
    end: '2034-12',
    indexing: 'none',
  }),
  // Needs −10% from 2050: scales groceries and the retirement change, which started before it.
  change({ group: 'essential', percent: -0.1, start: '2050-01' }),
  // $500 a year more to the church from 2028.
  change({ ledgerAcctId: 'church', annual: 500, start: '2028-01' }),
  // Left out: off.
  change({ group: 'essential', annual: 99_999, start: '2027-01', included: false }),
]

const item = (i: Partial<ExpenseItemT> & Pick<ExpenseItemT, 'label' | 'annual' | 'start'>): ExpenseItemT => ({
  indexing: 'inflation',
  oneTime: false,
  perPerson: false,
  included: true,
  ...i,
})
const needs = (i: Parameters<typeof item>[0]) => item({ perPerson: true, ...i })
// The same spending written out by hand.
const handItems: ExpenseItemT[] = [
  needs({ label: 'Needs', annual: 7_200, start: '2027-01', end: '2049-12' }),
  needs({ label: 'Needs', annual: 7_200 * 0.9, start: '2050-01' }),
  needs({ label: 'Needs', ledgerAcctId: 'childcare', annual: 12_000, start: '2027-01', end: '2030-12' }),
  item({ label: 'Housing', annual: 18_000, start: '2027-01' }),
  item({ label: 'Giving', ledgerAcctId: 'church', annual: 6_000, start: '2027-01', deductible: 'charity' }),
  item({ label: 'Storage unit', annual: 1_200, start: '2030-01', end: '2034-12', indexing: 'none' }),
  needs({ label: 'Retired', annual: 6_000, start: '2040-01', end: '2049-12' }),
  needs({ label: 'Retired', annual: 6_000 * 0.9, start: '2050-01' }),
  item({ label: 'Giving change', ledgerAcctId: 'church', annual: 500, start: '2028-01', deductible: 'charity' }),
]
const handWants: ExpenseItemT[] = [
  needs({ label: 'Wants', annual: 3_600, start: '2027-01', end: '2045-05' }),
  needs({ label: 'Wants', annual: 3_600 * 0.8, start: '2045-06' }),
]

const key = (i: ExpenseItemT) => `${i.label}|${i.start}|${i.ledgerAcctId ?? ''}`
const sorted = (xs: readonly ExpenseItemT[]) => [...xs].sort((a, b) => (key(a) < key(b) ? -1 : 1))
const scenarioBase = { assumptions: { inflation: { mean: 0.025 } } } as unknown as Pick<PlanScenarioT, 'assumptions'>

describe('spending by planning group with dated changes', () => {
  test('a base plus changes assembles to the hand-written items', () => {
    const p = budgetPlanFor({ ...scenarioBase, home: undefined, spendingChanges: changes }, budget)!
    expect(p.ignoredChanges).toEqual([])
    expect(p.excluded.map((e) => e.lineId)).toEqual(['federal'])
    expect(sorted(p.items).map((i) => ({ ...i, annual: Math.round(i.annual * 100) / 100 }))).toEqual(sorted(handItems))
    expect(sorted(p.discretionary)).toEqual(sorted(handWants))
  })

  test('without changes the base is the budget’s groups, as before', () => {
    const p = budgetPlanFor({ ...scenarioBase, home: undefined }, budget)!
    expect(p.items.map((i) => [i.label, i.annual, i.ledgerAcctId])).toEqual([
      ['Needs', 19_200, undefined],
      ['Housing', 18_000, undefined],
      ['Giving', 6_000, undefined],
    ])
  })

  test('the engine runs the same years on the base plus changes as on the hand-written plan', () => {
    const doc = (s: object) =>
      PlanDocument.parse({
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
            accounts: [{ type: 'taxable', owner: 'joint', balance: 3_000_000 }],
            assumptions: { mortality: { mode: 'fixed' } },
            ...s,
          },
        ],
      })
    const run = (file: EngineHousehold) => {
      const prep = prepare(file)
      return runDeterministic(prep, prep.people[0].age.fraMonth).rows!.map((r) => [r.year, r.expenses])
    }
    const assembled = assemblePlan(doc({ spendingChanges: changes }), facts)
    const fromBudget = run(assembled)
    // The same household with the hand-written items as the engine's spending.
    const sc = assembled.scenarios[0]!
    const byHand = run({
      ...assembled,
      scenarios: [{ ...sc, expenses: { ...sc.expenses, items: handItems, discretionary: handWants } }],
    })
    expect(fromBudget.length).toBeGreaterThan(40)
    fromBudget.forEach(([year, amount], i) => {
      expect(year).toBe(byHand[i]![0]!)
      expect(amount).toBeCloseTo(byHand[i]![1]!, 6)
    })
    // Childcare's end shows: 2031's spending is $12,000 (in today's dollars) below 2030's, less the storage unit's
    // fixed $1,200 that doesn't grow.
    const y = (yr: number) => fromBudget.find(([year]) => year === yr)![1]!
    expect(y(2031)).toBeLessThan(y(2030) - 10_000)
  })

  test('changes on what the plan models itself are left out, with why', () => {
    const p = budgetPlanFor(
      {
        ...scenarioBase,
        home: undefined,
        spendingChanges: [
          change({ ledgerAcctId: 'federal', percent: -0.5, start: '2030-01' }),
          change({ group: 'housing', percent: 0.5, start: '2030-01' }),
        ],
      },
      budget,
    )!
    expect(p.ignoredChanges).toEqual([{ index: 0, reason: 'The plan computes taxes itself.' }])
    expect(p.items.filter((i) => i.label === 'Housing').map((i) => [i.annual, i.start, i.end])).toEqual([
      [18_000, '2027-01', '2029-12'],
      [27_000, '2030-01', undefined],
    ])
  })

  test('a group’s own amount replaces the budget’s, and changes apply to it', () => {
    const p = budgetPlanFor(
      {
        ...scenarioBase,
        home: undefined,
        expenses: { override: { essential: 30_000, housing: 0 } },
        spendingChanges: [change({ group: 'essential', percent: -0.5, start: '2040-01' })],
      },
      budget,
      true,
      true,
      2027,
    )!
    expect(p.items.map((i) => [i.label, i.annual, i.start, i.end])).toEqual([
      ['Giving', 6_000, '2027-01', undefined],
      ['Needs', 30_000, '2027-01', '2039-12'],
      ['Needs', 15_000, '2040-01', undefined],
    ])
    // The budget's figures by group, before the scenario's.
    expect(p.baseByGroup).toEqual({ essential: 19_200, housing: 18_000, discretionary: 3_600, giving: 6_000 })
  })

  test('without a budget, the scenario’s own amounts and changes are its spending', () => {
    const d = PlanDocument.parse({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      household: {
        baseDate: '2027-01',
        people: { person1: { birthDate: '1975-05-01', sex: 'male', ss: { status: 'not_claiming' } } },
      },
      scenarios: [
        {
          id: 'base',
          name: 'Base',
          expenses: { override: { essential: 10_000 } },
          spendingChanges: [{ group: 'essential', annual: 6_000, start: '2030-01' }],
        },
      ],
    })
    const s = assemblePlan(d, { ...facts, budget: null }).scenarios[0]!
    expect(s.expenses.items.map((i) => [i.label, i.annual, i.start])).toEqual([
      ['Needs', 10_000, '2027-01'],
      ['Needs change', 6_000, '2030-01'],
    ])
    expect('spendingChanges' in s).toBe(false)
    expect('override' in s.expenses).toBe(false)
  })
})

describe('the stored change', () => {
  test('targets a group or an account, and is an amount or a percent', () => {
    const ok = (c: object) => SpendingChange.safeParse({ start: '2030-01', ...c }).success
    expect(ok({ group: 'essential', annual: -2_000 })).toBe(true)
    expect(ok({ ledgerAcctId: 'a', percent: -1 })).toBe(true)
    expect(ok({ group: 'essential', ledgerAcctId: 'a', annual: 1 })).toBe(false)
    expect(ok({ annual: 1 })).toBe(false)
    expect(ok({ group: 'essential', annual: 1, percent: 0.1 })).toBe(false)
    expect(ok({ group: 'essential', percent: 0.1, indexing: 'none' })).toBe(false)
    expect(ok({ group: 'essential', percent: -1.5 })).toBe(false)
    expect(ok({ group: 'taxes', annual: 1 })).toBe(false)
    expect(ok({ group: 'essential', annual: 1, end: '2029-12' })).toBe(false)
  })
})
