// The app's sections and their pages [FR-UI-19, FR-UI-21]: the source for the section tabs and their menus, the
// command palette's "Go to" commands, and section main pages' links. Routes are in routes.tsx.

import {
  Anchor,
  Banknote,
  Briefcase,
  CalendarClock,
  CalendarRange,
  ChartBarIncreasing,
  ChartCandlestick,
  ChartColumn,
  ChartLine,
  CircleCheckBig,
  CircleDollarSign,
  Coins,
  Columns2,
  Compass,
  CreditCard,
  FileCog,
  Flag,
  FolderTree,
  Gauge,
  Gem,
  Gift,
  GitCompare,
  HandCoins,
  HandHeart,
  HeartPulse,
  History,
  Hourglass,
  House,
  Import,
  Inbox,
  Info,
  KeyRound,
  Landmark,
  LifeBuoy,
  Lightbulb,
  type LucideIcon,
  PencilRuler,
  PiggyBank,
  Receipt,
  Rows3,
  ScrollText,
  Search,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Sigma,
  SlidersHorizontal,
  SlidersVertical,
  Split,
  Store,
  Table2,
  TableProperties,
  Tags,
  Target,
  Telescope,
  TreePalm,
  TrendingDown,
  TrendingUp,
  Users,
  Vault,
  Wallet,
  WavesHorizontal,
} from 'lucide-react'
import {
  BalanceSheetIcon,
  ExpenseLogIcon,
  IncomeLogIcon,
  IncomeStatementIcon,
  RegisterIcon,
  VendorsIcon,
} from './components/pageIcons.tsx'
import { setupItemsInOrder } from './pages/setup/setupItems.ts'

export type SectionId = 'home' | 'past' | 'thisYear' | 'nextYear' | 'goals' | 'building' | 'retiring' | 'setup' | 'help'

export interface PageDef {
  label: string
  /** The route path. */
  to: string
  /** One line for the section's main page and the palette. */
  description: string
  /** A heading the page is listed under in the tab's menu. */
  group?: string
  /** Shown on the page's tile on the section's main page and left of the page's title. */
  icon?: LucideIcon
}

export interface SectionDef {
  id: SectionId
  label: string
  /** The section's main page (where clicking the tab goes). */
  to: string
  /** Pages in the tab's menu, main page first (Setup has no main page of its own). */
  pages: PageDef[]
}

/** Setup items' icons, by item id (setupItems.ts stays free of React). */
const setupIcons: Record<string, LucideIcon> = {
  family: Users,
  work: Briefcase,
  projectedEarnings: ChartBarIncreasing,
  home: House,
  accounts: FolderTree,
  roles: Tags,
  vendors: Store,
  paychecks: Wallet,
  saving: HandCoins,
  debts: Receipt,
  earningsHistory: ScrollText,
  socialSecurity: Shield,
  investmentAccounts: Coins,
  inheritances: Gem,
  income: CircleDollarSign,
  expenses: ShoppingBag,
  healthCare: HeartPulse,
  assumptions: Lightbulb,
  strategy: Compass,
  file: FileCog,
}

export const sections: SectionDef[] = [
  {
    id: 'home',
    label: 'Home',
    to: '/',
    pages: [{ label: 'Dashboard', to: '/', description: 'Where things stand, and what needs attention.' }],
  },
  {
    id: 'setup',
    label: 'Setup',
    to: '/setup',
    // The Setup tab opens the last item visited; its menu lists the items by group.
    pages: setupItemsInOrder().map((i) => ({
      label: i.label,
      to: i.to,
      description: i.description,
      group: i.group,
      icon: setupIcons[i.id],
    })),
  },
  {
    id: 'past',
    label: 'Past',
    to: '/past',
    pages: [
      { label: 'Overview', to: '/past', description: 'Registers and reports of what has happened.' },
      {
        label: 'Registers',
        to: '/past/registers',
        icon: RegisterIcon,
        description: 'Every account’s transactions, by search or list.',
        group: 'Records',
      },
      {
        label: 'Income Log',
        to: '/past/income-log',
        icon: IncomeLogIcon,
        description: 'Each income account’s transactions.',
        group: 'Records',
      },
      {
        label: 'Expense Log',
        to: '/past/expense-log',
        icon: ExpenseLogIcon,
        description: 'Each expense account’s transactions.',
        group: 'Records',
      },
      {
        label: 'Transaction search',
        to: '/past/transactions',
        icon: Search,
        description: 'Find transactions by date, account, vendor, amount or words.',
        group: 'Records',
      },
      {
        label: 'Review queue',
        to: '/past/review',
        icon: Inbox,
        description: 'Transactions and balance checks that need a look.',
        group: 'Records',
      },
      {
        label: 'Balance checks',
        to: '/past/balance-checks',
        icon: CircleCheckBig,
        description: 'Statement balances, and whether each register agrees.',
        group: 'Records',
      },
      {
        label: 'Import',
        to: '/past/import',
        icon: Import,
        description: 'Bank and card files into an account.',
        group: 'Records',
      },
      {
        label: 'Balance Sheet',
        to: '/past/balance-sheet',
        icon: BalanceSheetIcon,
        description: 'What you own and owe, and net worth.',
        group: 'Statements',
      },
      {
        label: 'Income Statement',
        to: '/past/income-statement',
        icon: IncomeStatementIcon,
        description: 'Income and spending for a period.',
        group: 'Statements',
      },
      {
        label: 'Cash Flow',
        to: '/past/cash-flow',
        icon: Banknote,
        description: 'Income and spending, and where the difference went.',
        group: 'Statements',
      },
      {
        label: 'Tax Summary',
        to: '/past/tax-summary',
        icon: Landmark,
        description: 'The year’s totals by tax role.',
        group: 'Statements',
      },
      {
        label: 'Net Worth',
        to: '/past/net-worth',
        icon: ChartLine,
        description: 'Assets, liabilities and net worth by month.',
        group: 'Net Worth',
      },
      {
        label: 'Balance History',
        to: '/past/balance-history',
        icon: History,
        description: 'An account’s balance by month, with its balance checks.',
        group: 'Net Worth',
      },
      {
        label: 'Investment Change',
        to: '/past/investments',
        icon: ChartCandlestick,
        description: 'Contributions, withdrawals and market change per account.',
        group: 'Net Worth',
      },
      {
        label: 'Debt',
        to: '/past/debt',
        icon: CreditCard,
        description: 'Balances owed, payoff progress and interest paid.',
        group: 'Net Worth',
      },
      {
        label: 'Spending',
        to: '/past/spending',
        icon: ShoppingCart,
        description: 'Where the money went, by category.',
        group: 'Spending',
      },
      {
        label: 'Category Trend',
        to: '/past/category-trend',
        icon: TrendingUp,
        description: 'Chosen categories month by month, with averages.',
        group: 'Spending',
      },
      {
        label: 'Monthly Averages',
        to: '/past/monthly-averages',
        icon: Sigma,
        description: 'Each category’s average and median month.',
        group: 'Spending',
      },
      {
        label: 'Year over Year',
        to: '/past/year-over-year',
        icon: CalendarRange,
        description: 'Each category this year against earlier years.',
        group: 'Spending',
      },
      {
        label: 'Vendors',
        to: '/past/vendor-report',
        icon: VendorsIcon,
        description: 'Top vendors in a period, and one vendor’s history.',
        group: 'Spending',
      },
      {
        label: 'Giving',
        to: '/past/giving',
        icon: HandHeart,
        description: 'Giving by recipient and year, deductible or not.',
        group: 'Spending',
      },
      {
        label: 'Income vs. Spending',
        to: '/past/income-vs-spending',
        icon: ChartColumn,
        description: 'Each month’s income and spending, and the difference.',
        group: 'Income and Saving',
      },
      {
        label: 'Savings Rate',
        to: '/past/savings-rate',
        icon: PiggyBank,
        description: 'What you saved, as a share of income.',
        group: 'Income and Saving',
      },
      {
        label: 'Money Flow',
        to: '/past/money-flow',
        icon: Split,
        description: 'Income through to spending and saving.',
        group: 'Income and Saving',
      },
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
        icon: Target,
        description: 'This year’s budget against what has happened, by category.',
      },
      {
        label: 'Year-end forecast',
        to: '/this-year/forecast',
        icon: Telescope,
        description: 'Where the year is heading: actuals so far plus what’s still budgeted.',
      },
      {
        label: 'Cash flow',
        to: '/this-year/cash-flow',
        icon: WavesHorizontal,
        description: 'Your cash at each month’s end for the rest of the year, against your floor.',
      },
      {
        label: 'Sinking funds',
        to: '/this-year/sinking-funds',
        icon: Anchor,
        description: 'Money set aside for irregular expenses, and budgets that roll over.',
      },
      {
        label: 'Spending pace',
        to: '/this-year/pace',
        icon: Gauge,
        description: 'Spending so far against the budget, month by month through the year.',
      },
      {
        label: 'Giving vs. target',
        to: '/this-year/giving',
        icon: Gift,
        description: 'What you’ve given against what the budget sets out to give.',
      },
      {
        label: 'Upcoming',
        to: '/this-year/upcoming',
        icon: CalendarClock,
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
        icon: PencilRuler,
        description: 'Next year’s budget and the year after’s, line by line and month by month.',
      },
      {
        label: 'Budget summary',
        to: '/next-year/summary',
        icon: Table2,
        description: 'The year by category and month, on one printable page.',
      },
      {
        label: 'Draft vs. last year',
        to: '/next-year/compare',
        icon: GitCompare,
        description: 'The draft against this year’s forecast and last year’s actuals.',
      },
    ],
  },
  {
    id: 'goals',
    label: 'Goals',
    to: '/goals',
    pages: [
      { label: 'Overview', to: '/goals', icon: Flag, description: 'Every goal on one timeline.' },
      {
        label: 'Whole life',
        to: '/goals/life',
        icon: Hourglass,
        description: 'Net worth, income, taxes, spending and giving, past and future.',
      },
    ],
  },
  {
    id: 'building',
    label: 'Building Years',
    to: '/building/console',
    pages: [
      {
        label: 'Console',
        to: '/building/console',
        icon: SlidersHorizontal,
        description: 'The working years: levers, saving, debt and net worth.',
      },
      {
        label: 'Saving and limits',
        to: '/building/saving',
        icon: Vault,
        description: 'Where each year’s surplus goes, limits used, and self-employment.',
      },
      {
        label: 'Debt payoff',
        to: '/building/debts',
        icon: TrendingDown,
        description: 'Debts and the mortgage, paid off by strategy.',
      },
      {
        label: 'Rent vs. buy',
        to: '/building/rent-vs-buy',
        icon: KeyRound,
        description: 'A house purchase against renting instead.',
      },
      {
        label: 'Earliest retirement',
        to: '/building/retirement-date',
        icon: TreePalm,
        description: 'The earliest year each adult can stop working at each level of success.',
      },
      {
        label: 'Results',
        to: '/building/results',
        icon: TableProperties,
        description: 'The working years, year by year: income, saving, debt, taxes and net worth.',
      },
    ],
  },
  {
    id: 'retiring',
    label: 'Retiring Years',
    to: '/retiring/console',
    pages: [
      {
        label: 'Console',
        to: '/retiring/console',
        icon: SlidersVertical,
        description: 'Levers, when to claim Social Security, and retirement’s charts.',
      },
      {
        label: 'Results',
        to: '/retiring/results',
        icon: Rows3,
        description: 'Retirement, year by year, with the withdrawal schedule and sensitivity.',
      },
      { label: 'Compare', to: '/retiring/compare', icon: Columns2, description: 'Scenarios side by side.' },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    to: '/help',
    pages: [
      { label: 'Help', to: '/help', icon: LifeBuoy, description: 'How to use ProvisionLens.' },
      { label: 'About', to: '/help/about', icon: Info, description: 'Version and credits.' },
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

/** The page at a route path, if it is one of the sections' pages. */
export function pageAt(path: string): PageDef | undefined {
  for (const s of sections) for (const p of s.pages) if (p.to === path) return p
  return undefined
}

/** The icon of the page at a route path, if it has one. */
export function pageIcon(path: string): LucideIcon | undefined {
  for (const s of sections) for (const p of s.pages) if (p.to === path && p.icon) return p.icon
  return undefined
}
