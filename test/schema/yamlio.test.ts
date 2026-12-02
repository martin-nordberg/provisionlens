import { describe, expect, test } from 'bun:test'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

const fixture = (name: string) => Bun.file(new URL(`../fixtures/${name}`, import.meta.url)).text()

function mustParse(text: string) {
  const r = parseHouseholdYaml(text)
  if (!r.ok) throw new Error(JSON.stringify(r.errors, null, 2))
  return r
}

describe('parseHouseholdYaml', () => {
  test('minimal fixture parses with defaults filled', async () => {
    const r = mustParse(await fixture('minimal.yaml'))
    expect(r.value.household.baseDate).toBe('2027-01')
    expect(r.value.household.state).toBe('SC')
    const s = r.value.scenarios[0]!
    expect(s.strategy.withdrawal).toBe('bracket_fill')
    expect(s.expenses.survivorFraction).toBe(0.75)
    expect(s.simulation.paths).toBe(5000)
    expect(s.assumptions.mortality.mode).toBe('stochastic')
    expect(s.trustFund.preset).toBe('trustees_2026_oasi')
  })

  test('full fixture parses every section', async () => {
    const r = mustParse(await fixture('full.yaml'))
    const s = r.value.scenarios[0]!
    expect(s.accounts.map((a) => a.type)).toEqual([
      'roth_ira',
      'traditional_ira',
      'traditional_401k',
      'inherited_ira',
      'hsa',
      'taxable',
      'cash',
    ])
    expect(s.inheritances[0]!.realEstate[0]!.disposition).toBe('keep')
    expect(r.value.household.people.person1.earningsRecord.length).toBe(43)
    const roth = s.accounts[0]!
    expect(roth.type === 'roth_ira' && roth.return.preset).toBe('aggressive')
  })

  test('reports located validation errors', () => {
    const text = [
      'schemaVersion: 4',
      'household:',
      '  people:',
      '    person1:',
      '      birthDate: 1961-13-14',
      '    person2:',
      '      birthDate: 1963-02-02',
      '      ss: { status: claiming, currentMonthly: -5, claimedDate: 2025-03 }',
      'scenarios:',
      '  - { id: base, name: Base }',
    ].join('\n')
    const r = parseHouseholdYaml(text)
    expect(r.ok).toBe(false)
    if (r.ok) return
    const byPath = Object.fromEntries(r.errors.map((e) => [e.path, e]))
    expect(byPath['household.people.person1.birthDate']?.line).toBe(5)
    expect(byPath['household.people.person2.ss.currentMonthly']?.line).toBe(8)
  })

  test('missing required key reports the parent line', () => {
    const r = parseHouseholdYaml('schemaVersion: 4\nhousehold:\n  people:\n    person1: {}\nscenarios: []\n')
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors.find((e) => e.path === 'household.people.person1.birthDate')?.line).toBe(4)
    expect(r.errors.some((e) => e.path === 'scenarios')).toBe(true)
  })

  test('YAML syntax errors carry a line', () => {
    const r = parseHouseholdYaml('schemaVersion: 1\nhousehold: [\n')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors[0]!.line).toBeGreaterThan(0)
  })

  test('refuses newer schema versions', () => {
    const r = parseHouseholdYaml('schemaVersion: 99\n')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors[0]!.message).toMatch(/update the app/)
  })

  test('rejects base date before 2027-01', async () => {
    const text = (await fixture('minimal.yaml')).replace('household:\n', 'household:\n  baseDate: 2026-06\n')
    expect(parseHouseholdYaml(text).ok).toBe(false)
  })
})

describe('migration from schema version 1', () => {
  const v1 = async () =>
    (await fixture('v3/full.yaml'))
      .replace('schemaVersion: 3', 'schemaVersion: 1 # old format')
      .replace(
        / {6}mortgage: .*\n {6}costs: .*\n {6}replacementCostCuts: .*\n/,
        '      mortgageExpense: Mortgage # linked row\n',
      )

  test('drops the mortgage-expense link with a note and marks the file migrated', async () => {
    const r = mustParse(await v1())
    expect(r.migrated).toBe(true)
    expect(r.value.schemaVersion).toBe(4)
    const home = r.value.scenarios[0]!.home!
    expect(home.mortgage).toBeUndefined()
    expect(home.costs).toEqual({ propertyTax: 0, insurance: 0, maintenance: 0 })
    expect('mortgageExpense' in home).toBe(false)
    expect(r.notes.length).toBe(1)
    expect(r.notes[0]).toMatch(/Base case.*"Mortgage"/)
  })

  test('a current file is not migrated', async () => {
    const r = mustParse(await fixture('full.yaml'))
    expect(r.migrated).toBe(false)
    expect(r.notes).toEqual([])
    expect(r.value.scenarios[0]!.home!.mortgage!.balance).toBe(92340)
  })

  test('the payment must be more than the monthly interest', async () => {
    const text = (await fixture('full.yaml')).replace('payment: 1799.99', 'payment: 288')
    const r = parseHouseholdYaml(text)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors[0]!.path).toBe('scenarios[0].home.mortgage.payment')
  })
})

describe('migration from schema version 2', () => {
  const v2 = async () =>
    (await fixture('v3/full.yaml'))
      .replace('schemaVersion: 3', 'schemaVersion: 2')
      .replace('payment: 1799.99 } # paid off Aug 2031', 'payoff: 2031-08 } # derived payment')

  test('replaces the payoff month with the level payment that meets it, with a note', async () => {
    const r = mustParse(await v2())
    expect(r.migrated).toBe(true)
    expect(r.value.schemaVersion).toBe(4)
    const mg = r.value.scenarios[0]!.home!.mortgage!
    expect(mg).toEqual({ balance: 92340, asOf: '2026-12', rate: 0.0375, payment: 1799.99 })
    expect(r.notes.length).toBe(1)
    expect(r.notes[0]).toMatch(/Base case.*\$1799\.99.*2031-08/)
  })
})

describe('migration from schema version 3 [FR-HH-1, FR-HH-3]', () => {
  test('Primary and Spouse become Person 1 (not claiming) and Person 2 (claiming)', async () => {
    const r = mustParse(await fixture('v3/full.yaml'))
    expect(r.migrated).toBe(true)
    const people = r.value.household.people
    expect(people.person1).toMatchObject({
      name: 'Husband',
      sex: 'male',
      ss: { status: 'not_claiming', fraEstimateMonthly: 3150 },
    })
    expect(people.person2).toMatchObject({
      name: 'Wife',
      ss: { status: 'claiming', currentMonthly: 1400, claimedDate: '2025-03' },
    })
    const s = r.value.scenarios[0]!
    expect(s.accounts.map((a) => ('owner' in a ? a.owner : a.beneficiary))).toEqual([
      'person1',
      'person1',
      'person2',
      'person2',
      'person1',
      'joint',
      'joint',
    ])
    expect(s.healthcare.pre65.person2.cobraMonthly).toBe(1150)
    expect(r.value.schemaVersion).toBe(4)
  })

  test('the migrated file is the current fixture, apart from the names', async () => {
    const old = mustParse(await fixture('v3/full.yaml')).value
    const now = mustParse(await fixture('full.yaml')).value
    old.household.people.person1.name = now.household.people.person1.name
    old.household.people.person2!.name = now.household.people.person2!.name
    expect(old).toEqual(now)
  })

  test('without a spouse there is no Person 2, and nothing may belong to one', () => {
    const text = [
      'schemaVersion: 3',
      'household:',
      '  people:',
      '    primary: { birthDate: 1990-04-01 }',
      'scenarios:',
      '  - id: base',
      '    name: Base',
      '    accounts: [{ type: roth_ira, owner: spouse, balance: 1000 }]',
    ].join('\n')
    const r = parseHouseholdYaml(text)
    expect(r.ok).toBe(false)
    if (!r.ok)
      expect(r.errors[0]).toMatchObject({
        path: 'scenarios[0].accounts[0].owner',
        message: expect.stringMatching(/no Person 2/),
      })
  })
})
