// Dependents [FR-HH-4, D: OQ-HH-3]: children (planned ones have future birth dates) and other dependents. A dependent
// counts from their birth year until the year they reach their end age (18 by default, 24 for a full-time student).
// Each year this gives the tax items that depend on them: head of household status (FR-HH-5) and the child tax credit
// for children under 17, or the credit for other dependents (FR-TAX-10).
import type { DependentT } from '../../schema/model.ts'
import { federalRules } from '../rules/tables.ts'

export type EngineDependent = {
  name: string
  birthYear: number
  /** Whether they're a qualifying child or relative for tax purposes. */
  qualifying: boolean
  /** No longer a dependent in the year they reach this age. */
  endAge: number
}

export function prepareDependents(list: readonly DependentT[]): EngineDependent[] {
  return list.map((d) => ({
    name: d.name,
    birthYear: Number(d.birthDate.slice(0, 4)),
    qualifying: d.qualifying,
    endAge: d.endAge ?? (d.student ? 24 : 18),
  }))
}

export type DependentsYear = {
  /** Qualifying children under 17 at the end of the year (child tax credit). */
  children: number
  /** Other qualifying dependents (credit for other dependents). */
  others: number
  /** At least one qualifying dependent: head of household for an unmarried adult. */
  qualifyingPerson: boolean
}

export const NO_DEPENDENTS: DependentsYear = { children: 0, others: 0, qualifyingPerson: false }

export function dependentsInYear(deps: readonly EngineDependent[], year: number): DependentsYear {
  if (deps.length === 0) return NO_DEPENDENTS
  let children = 0
  let others = 0
  for (const d of deps) {
    const age = year - d.birthYear
    if (age < 0 || age >= d.endAge || !d.qualifying) continue
    if (age < federalRules.childTaxCredit.childAgeLimit) children++
    else others++
  }
  return { children, others, qualifyingPerson: children + others > 0 }
}
