import type { HouseholdT, PlanScenarioT } from '@/schema/model.ts'

/** A plan item of the Setup tab (an id in setupItems.ts). */
export type SectionId =
  | 'family'
  | 'work'
  | 'home'
  | 'saving'
  | 'debts'
  | 'earningsHistory'
  | 'socialSecurity'
  | 'investmentAccounts'
  | 'inheritances'
  | 'income'
  | 'expenses'
  | 'healthCare'
  | 'assumptions'
  | 'strategy'

export type CheckItem = { label: string; done: boolean; section: SectionId }

/**
 * Minimum facts before the Console is enabled [§8.1]. `accounts` is how many accounts the plan has: the ledger's in
 * modeled roles and the scenario's planned ones (`planAccountRows`), not only those the scenario stores [P15.2].
 */
export function completeness(
  file: { household: HouseholdT },
  s: PlanScenarioT,
  accounts: number,
  /** Whether the ledger has a budget for the plan's year 1, where spending comes from (P15.10). */
  budget = false,
): CheckItem[] {
  const people = [file.household.people.person1, file.household.people.person2].filter((p) => p !== undefined)
  return [
    { label: 'Birth dates', done: people.every((p) => !!p.birthDate), section: 'family' },
    {
      label: 'Earnings record or SSA FRA estimate for each adult not yet claiming',
      done: people.every(
        (p) => p.ss.status !== 'not_claiming' || p.earningsRecord.length > 0 || (p.ss.fraEstimateMonthly ?? 0) > 0,
      ),
      section: 'earningsHistory',
    },
    {
      label: 'Current benefit for each adult already claiming',
      done: people.every((p) => p.ss.status !== 'claiming' || p.ss.currentMonthly > 0),
      section: 'socialSecurity',
    },
    { label: 'At least one account', done: accounts > 0, section: 'investmentAccounts' },
    {
      label: 'Living expenses',
      // From the budget, or the scenario's own amounts for its groups or spending changes [P15.10].
      done:
        budget ||
        Object.values(s.expenses.override ?? {}).some((v) => (v ?? 0) > 0) ||
        (s.spendingChanges ?? []).some((c) => c.included && (c.annual ?? 0) > 0),
      section: 'expenses',
    },
  ]
}

export const isComplete = (items: CheckItem[]) => items.every((i) => i.done)
