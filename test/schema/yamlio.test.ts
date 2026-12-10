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

describe('schema versions [P15.13, Q25]', () => {
  test('an older version is refused: its migrations were retired', () => {
    const r = parseHouseholdYaml('schemaVersion: 3\nhousehold: {}\nscenarios: []\n')
    expect(r.ok).toBe(false)
    if (!r.ok)
      expect(r.errors[0]).toMatchObject({ path: 'schemaVersion', message: expect.stringMatching(/no longer reads/) })
  })

  test('without a spouse there is no Person 2, and nothing may belong to one', () => {
    const text = [
      'schemaVersion: 4',
      'household:',
      '  people:',
      '    person1: { birthDate: 1990-04-01, sex: female, ss: { status: not_claiming } }',
      'scenarios:',
      '  - id: base',
      '    name: Base',
      '    accounts: [{ type: roth_ira, owner: person2, balance: 1000 }]',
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
