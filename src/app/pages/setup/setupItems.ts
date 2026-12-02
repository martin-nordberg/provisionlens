// The Setup tab's items [FR-UI-19]: one list, grouped, read by the Setup navigation, the Setup tab's menu and the
// command palette (through sections.ts), and the help coverage test. Components are mapped in SetupLayout.tsx, so
// this module stays free of React.

export type SetupGroup = 'Household' | 'Accounting' | 'Building' | 'Retiring' | 'File'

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
}

export const SETUP_GROUPS: SetupGroup[] = ['Household', 'Accounting', 'Building', 'Retiring', 'File']

export const SETUP_ITEMS: SetupItem[] = [
  {
    id: 'accounts',
    label: 'Accounts and categories',
    group: 'Accounting',
    to: '/setup/accounts',
    description: 'Every account, filed in categories, by type.',
    needs: 'file',
  },
  {
    id: 'roles',
    label: 'Role map',
    group: 'Accounting',
    to: '/setup/roles',
    description: 'What each account is, and what’s missing.',
    needs: 'file',
  },
  {
    id: 'vendors',
    label: 'Vendors',
    group: 'Accounting',
    to: '/setup/vendors',
    description: 'Who you pay and who pays you, with default accounts.',
    needs: 'file',
  },
  {
    id: 'paychecks',
    label: 'Paychecks',
    group: 'Building',
    to: '/setup/paychecks',
    description: 'Paycheck templates, and entering a paycheck in one click.',
    needs: 'file',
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
export const DEFAULT_SETUP_ITEM = '/setup/accounts'

export const setupItemAt = (pathname: string): SetupItem | undefined =>
  SETUP_ITEMS.find((i) => i.to === pathname.replace(/(.)\/$/, '$1'))
