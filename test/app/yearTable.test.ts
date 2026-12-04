import { expect, test } from 'bun:test'
import { retirementSummary, toCsv, yearColumns } from '@/app/views/results/yearTable.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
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
  expect(ids).toContain('earnings')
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
