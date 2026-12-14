import type { HouseholdT, PlanDocument } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'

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

/** What the UI calls each owner: the adults by name ("Person 1"/"Person 2" without a plan or a name), and Joint. */
export type PersonLabels = Record<Who | 'joint', string>

export function personLabels(file: { household: HouseholdT } | null): PersonLabels {
  return {
    person1: file ? personName(file, 'person1') : 'Person 1',
    person2: file ? personName(file, 'person2') : 'Person 2',
    joint: 'Joint',
  }
}

/** The open plan's names for its adults (and Joint). */
export function usePersonLabels(): PersonLabels {
  const people = useDocument((s) => s.file?.household.people)
  const p1 = people?.person1.name.trim() || 'Person 1'
  const p2 = people?.person2?.name.trim() || 'Person 2'
  return { person1: p1, person2: p2, joint: 'Joint' }
}

/** The owner choices for a select: the adults by name, and Joint unless `joint` is false. */
export function ownerOptions(labels: PersonLabels, joint = true): { value: Who | 'joint'; label: string }[] {
  const out: { value: Who | 'joint'; label: string }[] = [
    { value: 'person1', label: labels.person1 },
    { value: 'person2', label: labels.person2 },
  ]
  return joint ? [...out, { value: 'joint', label: labels.joint }] : out
}

/** A label written with "Person 1" and "Person 2" (a lever's, a column's), with the adults' names in their place. */
export function withNames(text: string, labels: PersonLabels): string {
  return text.replace(/Person 1/g, labels.person1).replace(/Person 2/g, labels.person2)
}

/** Select options with the adults' names on `person1` and `person2` (other options as they are). */
export function nameOptions<O extends { value: unknown; label: string }>(options: O[], labels: PersonLabels): O[] {
  return options.map((o) =>
    o.value === 'person1' || o.value === 'person2' ? { ...o, label: labels[o.value as Who] } : o,
  )
}

/** Grid columns with the adults' names in their person options. */
export function nameColumns<C extends { options?: { value: string; label: string }[] }>(
  columns: C[],
  labels: PersonLabels,
): C[] {
  return columns.map((c) => (c.options ? { ...c, options: nameOptions(c.options, labels) } : c))
}
