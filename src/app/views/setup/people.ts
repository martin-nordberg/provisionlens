import type { HouseholdT, PlanDocument } from '@/schema/model.ts'

// The household's adults in the UI [FR-HH-1, FR-RET-1]: Person 1 and, when there is one, Person 2, called by name.

export type Who = 'person1' | 'person2'

export const WHO: readonly Who[] = ['person1', 'person2']

/** The adults the household has: Person 1, and Person 2 when present. */
export function presentPeople(file: { household: HouseholdT }): Who[] {
  return file.household.people.person2 ? ['person1', 'person2'] : ['person1']
}

/** A person's name, or "Person 1"/"Person 2" when unnamed. */
export function personName(file: { household: HouseholdT }, who: Who): string {
  const p = file.household.people[who]
  return p?.name.trim() || (who === 'person1' ? 'Person 1' : 'Person 2')
}

/** Whether anything in any scenario belongs to Person 2 (so Person 2 can't simply be removed). */
export function person2Uses(file: PlanDocument): string[] {
  const uses = new Set<string>()
  for (const s of file.scenarios) {
    if (
      s.accounts.some(
        (a) => ('owner' in a && a.owner === 'person2') || ('beneficiary' in a && a.beneficiary === 'person2'),
      )
    )
      uses.add('accounts')
    if (s.inheritances.some((h) => h.heir === 'person2')) uses.add('inheritances')
    if (s.income.annuities.some((a) => a.owner === 'person2') || s.income.streams.some((a) => a.owner === 'person2'))
      uses.add('income')
  }
  return [...uses]
}

export const ownerLabels: Record<Who | 'joint', string> = { person1: 'Person 1', person2: 'Person 2', joint: 'Joint' }
