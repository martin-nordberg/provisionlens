import type { HouseholdFile, ScenarioT } from '@/schema/model.ts'

/** A plan item of the Setup tab (an id in setupItems.ts). */
export type SectionId =
  | 'family'
  | 'work'
  | 'projectedEarnings'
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

/** Minimum facts before the Console is enabled [§8.1]. */
export function completeness(file: HouseholdFile, s: ScenarioT): CheckItem[] {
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
    { label: 'At least one account', done: s.accounts.length > 0, section: 'investmentAccounts' },
    {
      label: 'Living expenses',
      // Taken from the budget, or entered.
      done:
        s.expensesFrom === 'budget' ||
        [...s.expenses.items, ...s.expenses.discretionary].some((e) => e.included && !e.oneTime && e.annual > 0),
      section: 'expenses',
    },
  ]
}

export const isComplete = (items: CheckItem[]) => items.every((i) => i.done)
