import { expect, test } from 'bun:test'
import {
  hasValues,
  limitColumns,
  retirementSummary,
  toCsv,
  WORKING_GROUPS,
  workingSummary,
  yearColumns,
} from '@/app/views/results/yearTable.ts'
import { netWorthOf } from '@/engine/building/outputs.ts'
import { readinessByYear } from '@/engine/goals/independence.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import type { YearRow } from '@/engine/sim/path.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

test('CSV export has one line per year and converts to real dollars on request', async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/full.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const cols = yearColumns(prep.accounts)
  const nominal = toCsv(res.rows!, cols, false).trim().split('\n')
  const real = toCsv(res.rows!, cols, true).trim().split('\n')
  expect(nominal.length).toBe(res.rows!.length + 1)
  expect(nominal[0]).toStartWith('Year,Ages,SS Person 1')
  const liquidIdx = cols.findIndex((c) => c.id === 'liquid')
  const last = res.rows!.at(-1)!
  expect(Number(nominal.at(-1)!.split(',')[liquidIdx])).toBe(Math.round(last.liquid))
  expect(Number(real.at(-1)!.split(',')[liquidIdx])).toBe(Math.round(last.liquid / last.price))
})

// D: OQ-UI-16: each Results page shows its phase. Building Years drops the columns that mean nothing while working,
// marks the hand-off year, and Retiring Years' tiles cover retirement only.
test('working years: no retirement-only columns, and the hand-off year is marked', async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/working.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const ids = yearColumns(prep.accounts, { phase: 'working', handOff: 2057 }).map((c) => c.id)
  for (const gone of ['irmaa', 'rmd', 'short', 'w0']) expect(ids).not.toContain(gone)
  expect(ids).toContain('wagesP')
  expect(ids).not.toContain('earnings')
  const all = yearColumns(prep.accounts).map((c) => c.id)
  expect(all).toContain('rmd')
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const ages = yearColumns(prep.accounts, { phase: 'working', handOff: 2057 }).find((c) => c.id === 'ages')!
  expect(String(ages.value(res.rows!.find((x) => x.year === 2057)!))).toEndWith(' · retires')
  expect(String(ages.value(res.rows!.find((x) => x.year === 2056)!))).not.toContain('retires')
})

test('the retirement summary covers only the rows given', async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/working.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const retired = res.rows!.filter((x) => x.year >= 2057)
  const s = retirementSummary(res.summary, retired)
  expect(s.lifetimeTaxReal).toBeCloseTo(
    retired.reduce((t, x) => t + (x.totalTax + x.irmaa) / x.price, 0),
    6,
  )
  expect(s.lifetimeTaxReal).toBeLessThan(res.summary.lifetimeTaxReal)
  expect(s.minLiquidReal).toBe(Math.min(...retired.map((x) => x.liquid / x.price)))
  expect(s.terminalRealAfterTax).toBe(res.summary.terminalRealAfterTax)
  expect(s.lifetimeSsReal).toBe(res.summary.lifetimeSsReal)
})

// D: OQ-UI-16, FR-BLD-5: the working years' own columns, from fields the engine records in each year row.
test('working years: saving, surplus, debt, goals and net worth columns, grouped in order', async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/working.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const cols = yearColumns(prep.accounts, { phase: 'working', handOff: 2057, goals: prep.goals })
  const groups = [...new Set(cols.map((c) => c.group))]
  expect(groups).toEqual([...WORKING_GROUPS].filter((g) => groups.includes(g)))
  const col = (id: string) => cols.find((c) => c.id === id)!
  const first = res.rows![0]!
  // Sam saves 4% of pay, matched in full by the employer; in the first year the surplus goes to the car loan and the
  // emergency fund, not to retirement accounts.
  expect(col('own').value(first)).toBeCloseTo(0.04 * first.earnings, 0)
  expect(col('employer').value(first)).toBeCloseTo(0.04 * first.earnings, 0)
  expect(col('rate').value(first)).toBeCloseTo((first.saved ?? 0) / first.earnings, 9)
  // The 7% car loan takes its $450 payments and is paid off from the first year's surplus (FR-BLD-4).
  expect(col('debtPay').value(first)).toBeCloseTo(5400, 0)
  expect(col('alDebt').value(first)).toBeGreaterThan(0)
  expect(col('debtOwed').value(first)).toBe(0)
  expect(col('netWorth').value(first)).toBeCloseTo(netWorthOf(first), 6)
  // Breakdowns add up to the value.
  for (const id of ['saved', 'netWorth', 'alEmergency', 'alRetirement']) {
    const e = col(id).explain!(first)!
    expect(e.value).toBeCloseTo(Number(col(id).value(first)), 6)
  }
  // No goals, children's accounts or mortgage in this plan.
  const working = res.rows!.filter((x) => x.year <= 2057)
  expect(hasValues(col('debtPay'), working)).toBe(true)
  expect(hasValues(col('goalPaid'), working)).toBe(false)
  expect(hasValues(col('mortgageOwed'), working)).toBe(false)
  expect(hasValues(col('ages'), working)).toBe(true)
  // CSV writes a share as a percentage.
  const csv = toCsv([first], [col('rate')], true)
    .trim()
    .split('\n')
  expect(csv[1]).toMatch(/^\d+(\.\d)?%$/)
})

test('goal columns add up each goal, named', () => {
  const cols = yearColumns([], { phase: 'working', goals: [{ name: 'Car' }, { name: 'Trip' }] })
  const goal = (paid: number, reserve: number) => ({
    need: paid,
    paid,
    reserve,
    contributed: 0,
    fromReserve: 0,
    skipped: false,
  })
  const row = { goals: [goal(5000, 1000), goal(0, 2500)] } as unknown as YearRow
  const reserves = cols.find((c) => c.id === 'goalReserve')!
  expect(reserves.value(row)).toBe(3500)
  expect(reserves.explain!(row)!.sections[0]!.lines.map((l) => l.label)).toEqual(['Car', 'Trip'])
  expect(cols.find((c) => c.id === 'goalPaid')!.value(row)).toBe(5000)
})

// FR-BLD-5, RPT-BLD-8, D: OQ-UI-16: Building Years' tiles and its Limits used tab.
test("the working-years summary: savings rates, total saved and the employer's part, debt-free year", async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/working.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const w = workingSummary(res.rows!, res.summary)
  const working = res.rows!.filter((x) => x.saved !== undefined)
  expect(w.totalSavedReal).toBeCloseTo(
    working.reduce((t, x) => t + (x.saved ?? 0) / x.price, 0),
    6,
  )
  expect(w.employerReal).toBeGreaterThan(0)
  expect(w.employerReal).toBeLessThan(w.totalSavedReal)
  expect(w.savingsRate).toBeCloseTo((res.rows![0]!.saved ?? 0) / res.rows![0]!.earnings, 9)
  // The car loan is paid off from the first year's surplus.
  expect(w.hadDebt).toBe(true)
  expect(w.debtFreeYear).toBe(2027)
  expect(w.goalsPaid).toBeNull()
})

test('limits used: each adult and limit, what was put in and the share of the limit', async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/working.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const cols = limitColumns(res.rows!, ['Sam', 'Pat'], 2057)
  expect(cols.map((c) => c.header)).toContain('Sam: 401(k) deferrals')
  expect(cols.map((c) => c.header)).toContain('Sam: 401(k) deferrals, share of limit')
  const first = res.rows![0]!
  const d = first.limits!.find((l) => l.kind === 'deferral' && l.person === 0)!
  const share = cols.find((c) => c.id === 'deferral0Share')!
  expect(share.value(first)).toBeCloseTo(d.used / d.limit, 9)
  expect(cols.find((c) => c.id === 'deferral0Limit')!.value(first)).toBe(d.limit)
  // No limits after retirement.
  expect(share.value(res.rows!.at(-1)!)).toBe('')
})

// P13.4: the columns on the new engine fields.
test('working years: wages per adult, self-employment, interest, tax saved and readiness', async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/working.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const readiness = readinessByYear(prep, res.rows!, 2057)
  const cols = yearColumns(prep.accounts, {
    phase: 'working',
    handOff: 2057,
    names: ['Sam', 'Pat'],
    readiness,
  })
  const ids = cols.map((c) => c.id)
  expect(ids).not.toContain('earnings')
  for (const id of ['wagesP', 'wagesS', 'seProfit', 'interest', 'seTax', 'taxSaved', 'readiness'])
    expect(ids).toContain(id)
  const col = (id: string) => cols.find((c) => c.id === id)!
  const first = res.rows![0]!
  expect(col('wagesP').header).toBe('Wages, Sam')
  expect(col('wagesP').value(first)).toBeCloseTo(first.earnings, 6)
  expect(col('interest').value(first)).toBeGreaterThan(0)
  expect(col('interest').explain!(first)!.value).toBeCloseTo(Number(col('interest').value(first)), 6)
  expect(col('taxSaved').value(first)).toBeGreaterThan(0)
  expect(col('readiness').value(first)).toBe(readiness.get(2027)!)
  expect(col('readiness').explain!(first)!.unit).toBe('share')
  // Readiness is for the working years only.
  expect(col('readiness').value(res.rows!.at(-1)!)).toBe('')
})

test('every Building Years column and limit column has a tooltip', async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../fixtures/working.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  const prep = prepare(r.value)
  const res = runDeterministic(prep, prep.people[0].age.fraMonth)
  const before = new Set(yearColumns(prep.accounts).map((c) => c.id))
  const added = yearColumns(prep.accounts, { phase: 'working', handOff: 2057 }).filter((c) => !before.has(c.id))
  expect(added.length).toBe(26)
  for (const c of added) expect(c.tip, c.id).toBeTruthy()
  for (const c of limitColumns(res.rows!, ['Sam', 'Pat'], 2057).filter((c) => c.group === 'Limits'))
    expect(c.tip, c.id).toBeTruthy()
})
