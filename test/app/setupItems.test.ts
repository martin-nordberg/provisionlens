import { describe, expect, test } from 'bun:test'
import { SETUP_GROUPS, SETUP_ITEMS, setupItemTo } from '@/app/pages/setup/setupItems.ts'
import { completeness } from '@/app/views/setup/completeness.ts'
import { PlanScenario, SpendingChange } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// P12.2 [FR-UI-19, docs/setup-consolidation.md]: every Setup item has one route, and nothing from the old Building
// Years and Retiring Years Setup was left behind.

// The old Setup view's sections, and where each went.
const MOVED: Record<string, string[]> = {
  household: ['family', 'earningsHistory'], // the IRMAA lookback moved to Earnings history
  work: ['work'],
  earnings: ['earningsHistory', 'work'], // projected earnings are Work and pay's year table (P15.7)
  socialSecurity: ['socialSecurity'],
  accounts: ['investmentAccounts'],
  saving: ['saving'],
  debts: ['debts'],
  home: ['home'],
  inheritances: ['inheritances'],
  income: ['income'],
  expenses: ['expenses'],
  healthcare: ['healthCare'],
  assumptions: ['assumptions'],
  strategy: ['strategy'],
}

describe('Setup items', () => {
  test('ids and routes are unique, and every route is under /setup', () => {
    expect(new Set(SETUP_ITEMS.map((i) => i.id)).size).toBe(SETUP_ITEMS.length)
    expect(new Set(SETUP_ITEMS.map((i) => i.to)).size).toBe(SETUP_ITEMS.length)
    for (const i of SETUP_ITEMS) expect(i.to).toMatch(/^\/setup\/[a-z-]+$/)
    for (const g of SETUP_GROUPS) expect(SETUP_ITEMS.some((i) => i.group === g)).toBe(true)
  })

  test('every old Setup section has a home among the plan items', () => {
    const plan = new Set(SETUP_ITEMS.filter((i) => i.needs === 'plan').map((i) => i.id))
    for (const targets of Object.values(MOVED)) for (const t of targets) expect([t, plan.has(t)]).toEqual([t, true])
    expect([...plan].sort()).toEqual([...new Set(Object.values(MOVED).flat())].sort())
  })

  test('only plan-wide items say "(all scenarios)"', () => {
    expect(SETUP_ITEMS.filter((i) => i.shared).map((i) => i.id)).toEqual([
      'family',
      'earningsHistory',
      'socialSecurity',
    ])
  })

  test('living expenses: from the budget, or the scenario’s own amounts or changes (P15.10)', async () => {
    const yaml = await Bun.file(new URL('../fixtures/minimal.yaml', import.meta.url)).text()
    const parsed = parseHouseholdYaml(yaml)
    if (!parsed.ok) throw new Error('fixture')
    const s = PlanScenario.parse({ id: 'base', name: 'Base' })
    const living = (x: typeof s, budget = false) =>
      completeness(parsed.value, x, 1, budget).find((c) => c.label === 'Living expenses')!.done
    expect(living(s)).toBe(false)
    expect(living(s, true)).toBe(true)
    expect(living({ ...s, expenses: { ...s.expenses, override: { essential: 40_000 } } })).toBe(true)
    expect(
      living({ ...s, spendingChanges: [SpendingChange.parse({ group: 'essential', annual: 1, start: '2030-01' })] }),
    ).toBe(true)
  })

  test('the Console checklist points at plan items', async () => {
    const yaml = await Bun.file(new URL('../fixtures/minimal.yaml', import.meta.url)).text()
    const parsed = parseHouseholdYaml(yaml)
    if (!parsed.ok) throw new Error('fixture')
    const file = parsed.value
    for (const c of completeness(file, PlanScenario.parse({ id: 'base', name: 'Base' }), 0)) {
      const item = SETUP_ITEMS.find((i) => i.id === c.section)
      expect([c.label, item?.needs]).toEqual([c.label, 'plan'])
      expect(setupItemTo(c.section)).toBe(item!.to)
    }
  })
})
