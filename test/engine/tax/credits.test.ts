import { describe, expect, test } from 'bun:test'
import { dependentsInYear, prepareDependents } from '@/engine/household/dependents.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { federalRules } from '@/engine/rules/tables.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { childTaxCredit } from '@/engine/tax/credits.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// FR-TAX-10, FR-HH-4: the child tax credit and the credit for other dependents. Source: IRC 24 as amended by
// P.L. 119-21 (OBBBA) sec. 70104 and Rev. Proc. 2025-32 sec. 4.05 (2026: $2,200 per child, $1,700 refundable);
// Schedule 8812 instructions for the phase-out ($50 per $1,000 or part over $400,000 joint, $200,000 others) and
// the refundable part (15% of earned income over $2,500), https://www.irs.gov/forms-pubs/about-schedule-8812-form-1040.

const p2026 = federalRules.params(2026).value
const base = {
  status: 'mfj' as const,
  magi: 150000,
  taxLiability: 10000,
  earnedIncome: 150000,
  children: 2,
  otherDependents: 0,
}

describe('child tax credit', () => {
  test('$2,200 per child under 17, against income tax', () => {
    expect(childTaxCredit(base, p2026)).toEqual({ credit: 4400, nonrefundable: 4400, refundable: 0 })
  })

  test('phase-out: $50 for each $1,000 or part of $1,000 over the threshold', () => {
    // 10,001 over $400,000 is 11 steps: 4,400 − 550.
    expect(childTaxCredit({ ...base, magi: 410001, taxLiability: 90000 }, p2026).credit).toBe(3850)
    // Single at $250,000: 50 steps, $2,500, more than one child's credit.
    expect(childTaxCredit({ ...base, status: 'single', magi: 250000, children: 1 }, p2026).credit).toBe(0)
    expect(childTaxCredit({ ...base, status: 'hoh', magi: 200000, children: 1 }, p2026).credit).toBe(2200)
  })

  test('refundable part: the unused credit, at most $1,700 a child and 15% of earnings over $2,500', () => {
    const r = childTaxCredit({ ...base, magi: 20000, taxLiability: 0, earnedIncome: 20000 }, p2026)
    expect(r).toEqual({ credit: 4400, nonrefundable: 0, refundable: 2625 }) // 15% × 17,500
    const high = childTaxCredit({ ...base, magi: 60000, taxLiability: 500, earnedIncome: 60000 }, p2026)
    expect(high.refundable).toBe(3400) // capped at 2 × 1,700
  })

  test('$500 for other dependents, never refundable', () => {
    const r = childTaxCredit({ ...base, children: 0, otherDependents: 1, taxLiability: 300 }, p2026)
    expect(r).toEqual({ credit: 500, nonrefundable: 300, refundable: 0 })
  })

  test('indexed after 2026 and rounded down to $100', () => {
    expect(federalRules.params(2028, 1.03).value.childTaxCredit.perChild).toBe(2200)
    expect(federalRules.params(2028, 1.05).value.childTaxCredit).toEqual({ perChild: 2300, refundableMax: 1700 })
  })
})

describe('dependents by year', () => {
  const deps = prepareDependents([
    { name: 'Ana', birthDate: '2012-05-01', qualifying: true, student: false },
    { name: 'Ben', birthDate: '2009-09-01', qualifying: true, student: true },
    { name: 'Planned', birthDate: '2029-03-01', qualifying: true, student: false },
    { name: 'Nephew', birthDate: '2015-01-01', qualifying: false, student: false },
  ])

  test('children under 17 for the credit, older ones as other dependents, until their end age', () => {
    // 2027: Ana 15 (child), Ben 18 (student, other dependent); the planned child isn't born; the nephew doesn't qualify.
    expect(dependentsInYear(deps, 2027)).toEqual({ children: 1, others: 1, qualifyingPerson: true })
    // 2029: Ana 17 (other), Ben 20 (other), the planned child is born (child).
    expect(dependentsInYear(deps, 2029)).toEqual({ children: 1, others: 2, qualifyingPerson: true })
    // 2030: Ana reaches 18 and stops being a dependent; Ben is 21.
    expect(dependentsInYear(deps, 2030)).toEqual({ children: 1, others: 1, qualifyingPerson: true })
    expect(dependentsInYear(deps, 2047)).toEqual({ children: 0, others: 0, qualifyingPerson: false })
  })
})

describe('a single parent', () => {
  test('files as head of household and takes the credit (worked example)', async () => {
    const text = (await Bun.file(new URL('../../fixtures/single.yaml', import.meta.url)).text()).replace(
      'scenarios:',
      '  dependents:\n    - { name: Kim, birthDate: 2015-04-02 }\nscenarios:',
    )
    const parsed = parseHouseholdYaml(text)
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors))
    const prep = prepare(parsed.value)
    const row = runDeterministic(prep, prep.baseYM).rows![0]!
    // AGI 62,350 as in the single example. Deduction: 24,150 head of household + 2,050 + 6,000 senior = 32,200.
    // Taxable 30,150: 10% × 17,700 + 12% × 12,450 = 1,770 + 1,494 = 3,264; less the 2,200 child credit = 1,064.
    expect(row.status).toBe('hoh')
    expect(row.taxableIncome).toBeCloseTo(30150, 6)
    expect(row.federalTax).toBeCloseTo(1064, 6)
  })
})
