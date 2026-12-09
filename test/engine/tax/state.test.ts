import { describe, expect, test } from 'bun:test'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { isSupportedState, residenceInYear, stateModel, supportedStates } from '@/engine/tax/state/index.ts'
import { EngineHousehold } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// FR-HH-6, FR-TAX-9, FR-TAX-11: state tax by residence. Florida has no personal income tax (Fla. Const. art. VII
// sec. 5); see data/rules/states/noIncomeTax.json for the other states' sources.

describe('the state interface', () => {
  test('South Carolina and the states without income tax are supported; others are explained', () => {
    expect(supportedStates.map((s) => s.code)).toContain('SC')
    expect(supportedStates.map((s) => s.code)).toEqual(expect.arrayContaining(['FL', 'TX', 'TN', 'NV', 'WY']))
    expect(isSupportedState('WA')).toBe(false) // taxes some capital gains
    expect(isSupportedState('NC')).toBe(false)
  })

  test('a state with no income tax returns zero', () => {
    const fl = stateModel('FL').evaluator(2030, 'mfj', [true, true], 1)
    expect(fl(250000, 40000, 50000, [60000, 20000]).tax).toBe(0)
    expect(stateModel('FL').params(2030, 1)).toBeNull()
  })

  test('residence changes on January 1 after a move', () => {
    const moves = [{ date: '2030-06', state: 'FL' }]
    expect(residenceInYear('SC', moves, 2030)).toBe('SC')
    expect(residenceInYear('SC', moves, 2031)).toBe('FL')
    expect(residenceInYear('SC', [...moves, { date: '2034-01', state: 'SC' }], 2035)).toBe('SC')
  })

  test('the schema refuses a state without rules, saying why', () => {
    const r = EngineHousehold.safeParse({
      schemaVersion: 4,
      household: {
        state: 'NC',
        people: { person1: { birthDate: '1960-01-01', sex: 'male', ss: { status: 'not_claiming' } } },
      },
      scenarios: [{ id: 'b', name: 'B' }],
    })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]!.message).toMatch(/NC's income tax rules aren't in the app yet/)
  })
})

describe('moving to Florida', () => {
  test('SC tax through the year of the move, none after', async () => {
    const text = (await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text()).replace(
      '  state: SC\n',
      '  state: SC\n  moves: [{ date: 2030-06, state: FL }]\n',
    )
    const r = parseHouseholdYaml(text)
    if (!r.ok) throw new Error(JSON.stringify(r.errors))
    const prep = prepare(r.value)
    const rows = runDeterministic(prep, prep.people[0].age.fraMonth).rows!
    const row = (y: number) => rows.find((x) => x.year === y)!
    expect(row(2030)).toMatchObject({ state: 'SC' })
    expect(row(2030).stateTax).toBeGreaterThan(0)
    expect(row(2031)).toMatchObject({ state: 'FL', stateTax: 0 })
  })
})
