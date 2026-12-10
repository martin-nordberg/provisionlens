// The Setup tab's items [FR-UI-19, P15.11, U9]: facts first, then assumptions. Household holds the household's facts
// (the family and the ledger's fact pages, Q15); Building Years and Retiring Years hold each phase's plan. One list, grouped, read by the Setup navigation, the Setup tab's menu and the
// command palette (through sections.ts), and the help coverage test. Components are mapped in SetupLayout.tsx, so
// this module stays free of React.

export type SetupGroup = 'Household' | 'Building Years' | 'Retiring Years' | 'File'

export interface SetupItem {
  id: string
  label: string
  group: SetupGroup
  /** The route path. */
  to: string
  /** One line for the menu, the palette and the page. */
  description: string
  /** What the item needs open: the file only, or the file's plan too. */
  needs: 'file' | 'plan'
  /** A plan item that is the same in every scenario: its title says "(all scenarios)", others "(this scenario)". */
  shared?: boolean
}

export const SETUP_GROUPS: SetupGroup[] = ['Household', 'Building Years', 'Retiring Years', 'File']

export const SETUP_ITEMS: SetupItem[] = [
  {
    id: 'family',
    label: 'Family',
    group: 'Household',
    to: '/setup/family',
    description: 'The adults, dependents, the base date and where you live.',
    needs: 'plan',
    shared: true,
  },
  {
    id: 'accounts',
    label: 'Accounts and categories',
    group: 'Household',
    to: '/setup/accounts',
    description: 'Every account, filed in categories, by type.',
    needs: 'file',
  },
  {
    id: 'roles',
    label: 'Role map',
    group: 'Household',
    to: '/setup/roles',
    description: 'What each account is, and what’s missing.',
    needs: 'file',
  },
  {
    id: 'vendors',
    label: 'Vendors',
    group: 'Household',
    to: '/setup/vendors',
    description: 'Who you pay and who pays you, with default accounts.',
    needs: 'file',
  },
  {
    id: 'paychecks',
    label: 'Paychecks',
    group: 'Household',
    to: '/setup/paychecks',
    description: 'Paycheck templates, and entering a paycheck in one click.',
    needs: 'file',
  },
  // Work and pay [P15.7, Q7]: Work and Projected earnings in one, the year table as its advanced view.
  {
    id: 'work',
    label: 'Work and pay',
    group: 'Building Years',
    to: '/setup/work',
    description: 'Each adult’s pay from their paychecks, raises, bonuses, retirement month and saving from pay.',
    needs: 'plan',
  },
  {
    id: 'saving',
    label: 'Saving',
    group: 'Building Years',
    to: '/setup/saving',
    description: 'Where a surplus goes, in order, and where a shortfall comes from.',
    needs: 'plan',
  },
  {
    id: 'debts',
    label: 'Debts',
    group: 'Building Years',
    to: '/setup/debts',
    description: 'Loans and cards, and how extra money pays them down.',
    needs: 'plan',
  },
  {
    id: 'earningsHistory',
    label: 'Earnings history',
    group: 'Retiring Years',
    to: '/setup/earnings-history',
    description: 'The Social Security earnings record, and income for the IRMAA lookback.',
    needs: 'plan',
    shared: true,
  },
  {
    id: 'socialSecurity',
    label: 'Social Security',
    group: 'Retiring Years',
    to: '/setup/social-security',
    description: 'Benefits being received, claiming dates and the trust fund.',
    needs: 'plan',
    // Each adult's benefit and claiming month are the household's; only the trust fund is per scenario.
    shared: true,
  },
  {
    id: 'investmentAccounts',
    label: 'Accounts in the plan',
    group: 'Retiring Years',
    to: '/setup/investment-accounts',
    description: 'The ledger’s accounts with this scenario’s returns and fees, and planned accounts.',
    needs: 'plan',
  },
  {
    id: 'home',
    label: 'Home',
    group: 'Retiring Years',
    to: '/setup/home',
    description:
      'How the home and other real estate grow, their costs and sale plans; their values are their accounts’.',
    needs: 'plan',
  },
  {
    id: 'income',
    label: 'Other income',
    group: 'Retiring Years',
    to: '/setup/income',
    description: 'Pensions, annuities and other income.',
    needs: 'plan',
  },
  {
    id: 'inheritances',
    label: 'Inheritances',
    group: 'Retiring Years',
    to: '/setup/inheritances',
    description: 'Inheritances you expect: when, how much and from whom.',
    needs: 'plan',
  },
  {
    id: 'expenses',
    label: 'Spending',
    group: 'Retiring Years',
    to: '/setup/expenses',
    description: 'The budget’s spending by group, carried forward, with dated changes.',
    needs: 'plan',
  },
  {
    id: 'healthCare',
    label: 'Health care',
    group: 'Retiring Years',
    to: '/setup/health-care',
    description: 'Coverage before Medicare, Medicare premiums and medical inflation.',
    needs: 'plan',
  },
  {
    id: 'assumptions',
    label: 'Assumptions',
    group: 'Retiring Years',
    to: '/setup/assumptions',
    description: 'Returns, inflation, longevity, future taxes and the simulation.',
    needs: 'plan',
  },
  {
    id: 'strategy',
    label: 'Strategy',
    group: 'Retiring Years',
    to: '/setup/strategy',
    description: 'Withdrawal order, Roth conversions and how the recommendation is chosen.',
    needs: 'plan',
  },
  {
    id: 'file',
    label: 'File settings',
    group: 'File',
    to: '/setup/file',
    description: 'Password, recovery key and backups.',
    needs: 'file',
  },
]

/** Items in navigation order: by group, then as listed. */
export const setupItemsInOrder = (): SetupItem[] =>
  SETUP_GROUPS.flatMap((g) => SETUP_ITEMS.filter((i) => i.group === g))

/** Where /setup goes when no item was visited this session. */
export const DEFAULT_SETUP_ITEM = '/setup/family'

export const setupItemAt = (pathname: string): SetupItem | undefined =>
  SETUP_ITEMS.find((i) => i.to === pathname.replace(/(.)\/$/, '$1'))

/** An item's route, by id. */
export const setupItemTo = (id: string): string => SETUP_ITEMS.find((i) => i.id === id)?.to ?? DEFAULT_SETUP_ITEM
