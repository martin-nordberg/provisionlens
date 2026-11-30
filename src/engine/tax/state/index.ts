// State income tax by residence [FR-HH-6, FR-TAX-9, FR-TAX-11, D: OQ-TAX-2, D: OQ-TAX-3]. The engine asks this module
// for the state's model, never a state's file directly. A state can be chosen only once it has a rule table: South
// Carolina, and the states with no income tax. Others are explained, not computed (the schema refuses them). After a
// move, residence changes on January 1 of the following year; part-year returns are not modeled.
import noTaxJson from '../../../../data/rules/states/noIncomeTax.json'
import { noIncomeTax, type StateTaxModel } from './parameterized.ts'
import { southCarolina } from './sc.ts'

const models = new Map<string, StateTaxModel>([
  [southCarolina.code, southCarolina],
  ...Object.entries(noTaxJson.states).map(
    ([code, s]) => [code, noIncomeTax(code, s.name, s.leviesPersonalProperty)] as const,
  ),
])

/** States whose taxes the engine computes, by code. */
export const supportedStates: readonly { code: string; name: string }[] = [...models.values()]
  .map((m) => ({ code: m.code, name: m.name }))
  .sort((a, b) => a.name.localeCompare(b.name))

/** States with income tax rules on the way, in order (D: OQ-TAX-3). */
export const plannedStates: readonly string[] = noTaxJson.planned

export function isSupportedState(code: string): boolean {
  return models.has(code)
}

export function stateModel(code: string): StateTaxModel {
  const m = models.get(code)
  if (!m) throw new Error(`No tax rules for ${code} yet`)
  return m
}

/** Why a state can't be chosen yet, for the user. */
export function unsupportedStateMessage(code: string): string {
  return `${code}'s income tax rules aren't in the app yet, so its taxes can't be computed. South Carolina and states without income tax are available now; ${plannedStates.join(', ')} come next.`
}

/** A dated move to another state. */
export type Move = { date: string; state: string }

/** The state of residence for a tax year: the latest move made before that year, else the starting state. */
export function residenceInYear(state: string, moves: readonly Move[], year: number): string {
  let current = state
  let latest = ''
  for (const m of moves) {
    if (Number(m.date.slice(0, 4)) < year && m.date > latest) {
      latest = m.date
      current = m.state
    }
  }
  return current
}
