// The app's sections and their pages [FR-UI-19, FR-UI-21]: the source for the section tabs and their menus, the
// command palette's "Go to" commands, and section main pages' links. Routes are in routes.tsx.

export type SectionId = 'home' | 'past' | 'thisYear' | 'nextYear' | 'goals' | 'building' | 'retiring' | 'setup' | 'help'

export interface PageDef {
  label: string
  /** The route path. */
  to: string
  /** One line for the section's main page and the palette. */
  description: string
}

export interface SectionDef {
  id: SectionId
  label: string
  /** The section's main page (where clicking the tab goes). */
  to: string
  /** Pages in the tab's menu, main page first. */
  pages: PageDef[]
}

export const sections: SectionDef[] = [
  {
    id: 'home',
    label: 'Home',
    to: '/',
    pages: [{ label: 'Dashboard', to: '/', description: 'Where things stand, and what needs attention.' }],
  },
  {
    id: 'past',
    label: 'Past',
    to: '/past',
    pages: [
      { label: 'Overview', to: '/past', description: 'Registers and reports of what has happened.' },
      { label: 'Registers', to: '/past/registers', description: 'Every account’s transactions, by search or list.' },
      { label: 'Income Log', to: '/past/income-log', description: 'Each income account’s transactions.' },
      { label: 'Expense Log', to: '/past/expense-log', description: 'Each expense account’s transactions.' },
      { label: 'Balance Sheet', to: '/past/balance-sheet', description: 'What you own and owe, and net worth.' },
      { label: 'Income Statement', to: '/past/income-statement', description: 'Income and spending for a period.' },
      { label: 'Net Worth', to: '/past/net-worth', description: 'Assets, liabilities and net worth by month.' },
      {
        label: 'Balance History',
        to: '/past/balance-history',
        description: 'An account’s balance by month, with its balance checks.',
      },
      { label: 'Spending', to: '/past/spending', description: 'Where the money went, by category.' },
      {
        label: 'Category Trend',
        to: '/past/category-trend',
        description: 'Chosen categories month by month, with averages.',
      },
      {
        label: 'Income vs. Spending',
        to: '/past/income-vs-spending',
        description: 'Each month’s income and spending, and the difference.',
      },
      {
        label: 'Year over Year',
        to: '/past/year-over-year',
        description: 'Each category this year against earlier years.',
      },
      {
        label: 'Monthly Averages',
        to: '/past/monthly-averages',
        description: 'Each category’s average and median month.',
      },
      { label: 'Cash Flow', to: '/past/cash-flow', description: 'Income and spending, and where the difference went.' },
      { label: 'Savings Rate', to: '/past/savings-rate', description: 'What you saved, as a share of income.' },
      {
        label: 'Investment Change',
        to: '/past/investments',
        description: 'Contributions, withdrawals and market change per account.',
      },
      { label: 'Money Flow', to: '/past/money-flow', description: 'Income through to spending and saving.' },
      { label: 'Debt', to: '/past/debt', description: 'Balances owed, payoff progress and interest paid.' },
      { label: 'Tax Summary', to: '/past/tax-summary', description: 'The year’s totals by tax role.' },
      {
        label: 'Vendors',
        to: '/past/vendor-report',
        description: 'Top vendors in a period, and one vendor’s history.',
      },
      { label: 'Giving', to: '/past/giving', description: 'Giving by recipient and year, deductible or not.' },
      {
        label: 'Review queue',
        to: '/past/review',
        description: 'Transactions and balance checks that need a look.',
      },
      {
        label: 'Transaction search',
        to: '/past/transactions',
        description: 'Find transactions by date, account, vendor, amount or words.',
      },
      {
        label: 'Balance checks',
        to: '/past/balance-checks',
        description: 'Statement balances, and whether each register agrees.',
      },
      { label: 'Import', to: '/past/import', description: 'Bank and card files into an account.' },
    ],
  },
  {
    id: 'thisYear',
    label: 'This Year',
    to: '/this-year',
    pages: [
      {
        label: 'Budget vs. actual',
        to: '/this-year',
        description: 'This year’s budget against what has happened, by category.',
      },
      {
        label: 'Year-end forecast',
        to: '/this-year/forecast',
        description: 'Where the year is heading: actuals so far plus what’s still budgeted.',
      },
      {
        label: 'Cash flow',
        to: '/this-year/cash-flow',
        description: 'Your cash at each month’s end for the rest of the year, against your floor.',
      },
      {
        label: 'Sinking funds',
        to: '/this-year/sinking-funds',
        description: 'Money set aside for irregular expenses, and budgets that roll over.',
      },
      {
        label: 'Spending pace',
        to: '/this-year/pace',
        description: 'Spending so far against the budget, month by month through the year.',
      },
      {
        label: 'Giving vs. target',
        to: '/this-year/giving',
        description: 'What you’ve given against what the budget sets out to give.',
      },
      {
        label: 'Upcoming',
        to: '/this-year/upcoming',
        description: 'Budgeted bills and paychecks over the next few weeks.',
      },
    ],
  },
  {
    id: 'nextYear',
    label: 'Next Year',
    to: '/next-year',
    pages: [
      {
        label: 'Budget editor',
        to: '/next-year',
        description: 'Next year’s budget and the year after’s, line by line and month by month.',
      },
      {
        label: 'Budget summary',
        to: '/next-year/summary',
        description: 'The year by category and month, on one printable page.',
      },
      {
        label: 'Draft vs. last year',
        to: '/next-year/compare',
        description: 'The draft against this year’s forecast and last year’s actuals.',
      },
    ],
  },
  {
    id: 'goals',
    label: 'Goals',
    to: '/goals',
    pages: [
      { label: 'Overview', to: '/goals', description: 'Every goal on one timeline.' },
      {
        label: 'Whole life',
        to: '/goals/life',
        description: 'Net worth, income, taxes, spending and giving, past and future.',
      },
    ],
  },
  {
    id: 'building',
    label: 'Building Years',
    to: '/building/console',
    pages: [
      { label: 'Console', to: '/building/console', description: 'The working years: saving, debt and net worth.' },
      { label: 'Setup', to: '/building/setup', description: 'Pay, saving from it, debts and where a surplus goes.' },
      {
        label: 'Saving and limits',
        to: '/building/saving',
        description: 'Where each year’s surplus goes, limits used, and self-employment.',
      },
      { label: 'Debt payoff', to: '/building/debts', description: 'Debts and the mortgage, paid off by strategy.' },
      { label: 'Rent vs. buy', to: '/building/rent-vs-buy', description: 'A house purchase against renting instead.' },
      {
        label: 'Earliest retirement',
        to: '/building/retirement-date',
        description: 'The earliest year each adult can stop working at each level of success.',
      },
      { label: 'Results', to: '/building/results', description: 'Year-by-year results through both phases.' },
    ],
  },
  {
    id: 'retiring',
    label: 'Retiring Years',
    to: '/retiring/console',
    pages: [
      { label: 'Console', to: '/retiring/console', description: 'Levers, the recommendation and charts.' },
      { label: 'Setup', to: '/retiring/setup', description: 'The household’s retirement facts and assumptions.' },
      { label: 'Results', to: '/retiring/results', description: 'Year-by-year results and sensitivity.' },
      { label: 'Compare', to: '/retiring/compare', description: 'Scenarios side by side.' },
    ],
  },
  {
    id: 'setup',
    label: 'Setup',
    to: '/setup',
    pages: [
      { label: 'Overview', to: '/setup', description: 'Everything that describes the household and the file.' },
      {
        label: 'Accounts and categories',
        to: '/setup/accounts',
        description: 'Every account, filed in categories, by type.',
      },
      { label: 'Role map', to: '/setup/roles', description: 'What each account is, and what’s missing.' },
      {
        label: 'Paychecks',
        to: '/setup/paychecks',
        description: 'Paycheck templates, and entering a paycheck in one click.',
      },
      { label: 'Vendors', to: '/setup/vendors', description: 'Who you pay and who pays you, with default accounts.' },
      { label: 'File settings', to: '/setup/file', description: 'Password, recovery key and backups.' },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    to: '/help',
    pages: [
      { label: 'Help', to: '/help', description: 'How to use ProvisionLens.' },
      { label: 'About', to: '/help/about', description: 'Version and credits.' },
    ],
  },
]

/** The section a path belongs to. */
export function sectionOf(pathname: string): SectionDef {
  const first = pathname.split('/')[1] ?? ''
  const id: SectionId =
    (
      {
        '': 'home',
        past: 'past',
        'this-year': 'thisYear',
        'next-year': 'nextYear',
        goals: 'goals',
        building: 'building',
        retiring: 'retiring',
        setup: 'setup',
        help: 'help',
      } as Record<string, SectionId>
    )[first] ?? 'home'
  return sections.find((s) => s.id === id)!
}
