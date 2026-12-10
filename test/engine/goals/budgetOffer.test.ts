import { expect, test } from 'bun:test'
import { goalSpendingIn } from '@/engine/goals/budgetOffer.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { type EngineHousehold, Goal } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// P15.8 [Q12, FR-BUD-24]: goals that spend in a year are offered to that year's budget at their expected cost (growth
// at the mean rates) in the month each falls due.

const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
if (!r.ok) throw new Error('fixture')
const base: EngineHousehold = r.value

test('a goal that spends in the year, at its cost then, in its month; none in other years', () => {
  const s = base.scenarios[0]!
  const goals = [
    Goal.parse({ id: 'car', kind: 'major-purchase', name: 'Car', amount: 30_000, date: '2029-06', index: 'none' }),
    Goal.parse({ id: 'trip', kind: 'trip', name: 'Trip', amount: 5_000, date: '2029-09', index: 'inflation' }),
    Goal.parse({ id: 'later', kind: 'trip', name: 'Later', amount: 5_000, date: '2032-03' }),
  ]
  const prep = prepare({ ...base, scenarios: [{ ...s, goals, expenses: { ...s.expenses, items: [] } }] })
  const mean = s.assumptions.inflation.mean
  const offer = goalSpendingIn(prep, 2029)
  expect(offer.map((g) => [g.goalId, g.month])).toEqual([
    ['car', 6],
    ['trip', 9],
  ])
  expect(offer[0]!.cents).toBe(3_000_000)
  expect(offer[1]!.cents).toBe(Math.round(5_000 * (1 + mean) ** 2 * 100))
  expect(goalSpendingIn(prep, 2030)).toEqual([])
})
