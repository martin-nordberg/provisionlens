import { expect, test } from 'bun:test'
import { parseYM, type YM } from '@/engine/core/dates.ts'
import { prepare } from '@/engine/model/prepare.ts'
import type { CandidateMetrics } from '@/engine/recommend/metrics.ts'
import {
  breakEvenMonth,
  explainOption,
  pendingChoices,
  recommendOption,
  withOption,
} from '@/engine/recommend/pension.ts'
import { deterministicDraws } from '@/engine/sim/deterministic.ts'
import { runPath } from '@/engine/sim/path.ts'
import type { EngineHousehold, PensionChoiceT } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// P15.12 [Q23, FR-RET-7]: a pension's pending choice. Each option's cash flows (a lump sum into a traditional IRA,
// single life, joint and survivor), what the survivor keeps, the same account list for every option, and the
// recommendation and its Explain text.

const base = await (async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  return r.value
})()

const choice: PensionChoiceT = {
  label: 'Pension',
  owner: 'person1',
  colaPercent: 0.02,
  options: [
    { kind: 'annuity', monthly: 3_000, start: '2028-01', survivorPercent: 0 },
    { kind: 'annuity', monthly: 2_700, start: '2028-01', survivorPercent: 0.5 },
    { kind: 'lump-sum', amount: 450_000, date: '2028-01' },
  ],
  picked: 0,
  decided: false,
}

function household(picked: number | null): EngineHousehold {
  const f = structuredClone(base)
  const s = f.scenarios[0]!
  s.assumptions.mortality.mode = 'fixed'
  s.income.annuities = []
  s.income.choices = picked === null ? [] : [{ ...choice, picked }]
  return f
}

/** Runs the deterministic path with person 1 dying in `death1` (person 2 living on). */
function run(picked: number | null, death1?: YM) {
  const p = prepare(household(picked))
  const draws = deterministicDraws(p)
  if (death1 !== undefined) draws.deathMonth = [death1, draws.deathMonth[1]]
  return { p, rows: runPath(p, p.people[0].age.fraMonth, draws, { recordRows: true }).rows! }
}

const yearRow = <R extends { year: number }>(rows: R[], y: number): R => rows.find((r) => r.year === y)!

test('every option has the same accounts, so the comparison draws the same returns', () => {
  const labels = [0, 1, 2].map((i) => prepare(household(i)).accounts.map((a) => a.label))
  expect(labels[1]).toEqual(labels[0]!)
  expect(labels[2]).toEqual(labels[0]!)
  expect(labels[0]).toContain('Pension (rollover IRA)')
  // Only the picked option is paid.
  expect(prepare(household(0)).annuities).toHaveLength(1)
  expect(prepare(household(2)).annuities).toHaveLength(0)
  expect(prepare(household(2)).rollovers).toHaveLength(1)
})

test('single life pays the monthly amount with its COLA, and nothing after the owner dies', () => {
  const none = run(null).rows
  const single = run(0).rows
  // 2029: the second year of payments, with one COLA.
  expect(yearRow(single, 2029).otherIncome - yearRow(none, 2029).otherIncome).toBeCloseTo(3_000 * 12 * 1.02, 2)
  // Person 1 dies at the end of 2030: in 2031 the spouse gets nothing.
  const died = parseYM('2030-12')
  expect(yearRow(run(0, died).rows, 2031).otherIncome).toBeCloseTo(yearRow(run(null, died).rows, 2031).otherIncome, 2)
})

test('joint and survivor pays less, and the spouse keeps the survivor share after the owner dies', () => {
  const died = parseYM('2030-12')
  const none = run(null, died).rows
  const joint = run(1, died).rows
  expect(yearRow(joint, 2029).otherIncome - yearRow(none, 2029).otherIncome).toBeCloseTo(2_700 * 12 * 1.02, 2)
  // 2031: the fourth year of payments (three COLAs), at half.
  expect(yearRow(joint, 2031).otherIncome - yearRow(none, 2031).otherIncome).toBeCloseTo(
    2_700 * 0.5 * 12 * 1.02 ** 3,
    2,
  )
})

test('a lump sum is rolled into a traditional IRA and pays no income', () => {
  const { p, rows } = run(2)
  const none = run(null).rows
  const ira = p.accounts.findIndex((a) => a.label === 'Pension (rollover IRA)')
  expect(p.accounts[ira]!.kind).toBe('traditional')
  expect(yearRow(rows, 2027).endBalances[ira]).toBe(0)
  expect(yearRow(rows, 2028).endBalances[ira]).toBeGreaterThan(400_000)
  expect(yearRow(rows, 2028).otherIncome).toBeCloseTo(yearRow(none, 2028).otherIncome, 2)
  // Without the lump sum the IRA stays empty.
  expect(yearRow(run(0).rows, 2028).endBalances[ira]).toBe(0)
})

test('a lump sum is lost only when both spouses have died before it is paid', () => {
  const f = household(2)
  const p = prepare(f)
  const draws = deterministicDraws(p)
  const ira = p.accounts.findIndex((a) => a.label === 'Pension (rollover IRA)')
  draws.deathMonth = [parseYM('2027-06'), draws.deathMonth[1]]
  const survivor = runPath(p, p.people[0].age.fraMonth, draws, { recordRows: true }).rows!
  expect(yearRow(survivor, 2028).endBalances[ira]).toBeGreaterThan(400_000)
})

test('pending choices exclude decided ones, and withOption picks one without touching the rest', () => {
  const f = household(0)
  expect(pendingChoices(f, f.scenarios[0]!.id)).toHaveLength(1)
  const v = withOption(f, f.scenarios[0]!.id, 0, 2)
  expect(v.scenarios[0]!.income.choices[0]!.picked).toBe(2)
  expect(f.scenarios[0]!.income.choices[0]!.picked).toBe(0)
  f.scenarios[0]!.income.choices[0]!.decided = true
  expect(pendingChoices(f, f.scenarios[0]!.id)).toHaveLength(0)
})

const m = (successProb: number, p50: number): CandidateMetrics =>
  ({ claim: 0, paths: 100, successProb, bequestProb: 1, terminal: { p10: p50 / 2, p50 } }) as CandidateMetrics
const objective = { successFloor: 0.85, bequestFloor: 0.5, runnerUpTolerance: 0.02, bequestTarget: 0 }

test('the recommendation: the highest median among options that meet the floor, else the highest success', () => {
  expect(recommendOption([m(0.9, 1e6), m(0.95, 1.1e6), m(0.8, 2e6)], objective)).toMatchObject({
    best: 1,
    floorsMet: true,
  })
  expect(recommendOption([m(0.7, 1e6), m(0.8, 0.9e6), m(0.6, 2e6)], objective)).toMatchObject({
    best: 1,
    floorsMet: false,
  })
  expect(recommendOption([], objective)).toBeNull()
})

test('break-even: the month an annuity has paid as much as the lump sum, before inflation', () => {
  const lump = choice.options[2] as Extract<PensionChoiceT['options'][number], { kind: 'lump-sum' }>
  const single = choice.options[0] as Extract<PensionChoiceT['options'][number], { kind: 'annuity' }>
  const be = breakEvenMonth(lump, single, 0, parseYM('2080-01'))
  // 450,000 / 3,000 = 150 payments: the 150th is 149 months after the first.
  expect(be).toBe(parseYM('2028-01') + 149)
  expect(breakEvenMonth(lump, single, 0, parseYM('2030-01'))).toBeNull()
})

test('Explain names the recommended option, compares the others and says what the survivor keeps', () => {
  const rec = recommendOption([m(0.9, 1e6), m(0.93, 1.2e6), m(0.91, 1.1e6)], objective)!
  const lines = explainOption(rec, choice, {
    name: (o) =>
      o.kind === 'lump-sum'
        ? 'Lump sum'
        : o.kind === 'annuity' && o.survivorPercent
          ? 'Joint and 50% survivor'
          : 'Single life',
    money: (x) => `$${Math.round(x).toLocaleString('en-US')}`,
    when: (mm) => String(mm),
    until: parseYM('2061-05'),
    owner: 'Chris',
  })
  expect(lines[0]).toContain('Joint and 50% survivor gives the highest median')
  expect(lines).toContain('Single life: $1,000,000 (−$200,000), success 90%.')
  expect(lines).toContain('After Chris’s death the spouse keeps 50% of the payment, for life.')
  expect(lines.filter((l) => l.includes('pays as much as the lump sum'))).toHaveLength(2)
})
