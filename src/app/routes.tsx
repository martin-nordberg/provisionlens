import { parseHref } from '@tanstack/history'
import { createBrowserHistory, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router'
import { AppShell } from '@/app/shell/AppShell.tsx'
import { type ColumnsMode, columnsModes } from '@/ledger/reports/multiPeriod.ts'
import type { TransactionsSearch } from './components/report/DrillLink.tsx'
import { periodParam, reportSearch, thisYear, trailParam } from './components/report/reportSearch.ts'
import { BuildingLayout, BuildingView } from './pages/building/BuildingLayout.tsx'
import { DebtPayoffPage } from './pages/building/DebtPayoffPage.tsx'
import { RentVsBuyPage } from './pages/building/RentVsBuyPage.tsx'
import { RetirementDatePage } from './pages/building/RetirementDatePage.tsx'
import { SavingReportsPage } from './pages/building/SavingReportsPage.tsx'
import { GoalDetailPage } from './pages/goals/GoalDetailPage.tsx'
import { GoalsLayout, GoalsPage } from './pages/goals/GoalsPage.tsx'
import { WholeLifePage } from './pages/goals/WholeLifePage.tsx'
import { AboutPage } from './pages/help/AboutPage.tsx'
import { HelpDocPage, HelpPage } from './pages/help/HelpPage.tsx'
import { TemplateGalleryPage } from './pages/help/TemplateGalleryPage.tsx'
import { HomePage } from './pages/home/HomePage.tsx'
import { NextYearPage, type NextYearSearch, nextYears } from './pages/nextYear/NextYearPage.tsx'
import { BudgetSummaryPage, DraftVsLastYearPage } from './pages/nextYear/NextYearReports.tsx'
import { OnboardingPage } from './pages/onboarding/OnboardingPage.tsx'
import { ImportPage } from './pages/past/import/ImportPage.tsx'
import { BalanceChecksPage, LogsPage } from './pages/past/LogsPage.tsx'
import { PastLayout } from './pages/past/PastLayout.tsx'
import { PastPage } from './pages/past/PastPage.tsx'
import { RegistersPage } from './pages/past/RegistersPage.tsx'
import { RegisterPage } from './pages/past/register/RegisterPage.tsx'
import {
  BalanceHistoryPage,
  type BalanceHistorySearch,
  NetWorthPage,
  type NetWorthSearch,
  yearSpans,
} from './pages/past/reports/BalanceCharts.tsx'
import {
  CashFlowPage,
  type CashFlowSearch,
  DebtPage,
  type DebtSearch,
  debtYears,
  SavingsRatePage,
  type SavingsRateSearch,
  TaxSummaryPage,
  type TaxSummarySearch,
  taxYears,
} from './pages/past/reports/FinanceReports.tsx'
import {
  InvestmentChangePage,
  type InvestmentSearch,
  MoneyFlowPage,
  type MoneyFlowSearch,
} from './pages/past/reports/FlowReports.tsx'
import {
  GivingPage,
  type GivingSearch,
  givingYears,
  ReviewQueuePage,
  type ReviewSearch,
  reviewDays,
  VendorReportPage,
  type VendorReportSearch,
} from './pages/past/reports/LedgerLists.tsx'
import {
  CategoryTrendPage,
  type CategoryTrendSearch,
  IncomeVsSpendingPage,
  type IncomeVsSpendingSearch,
  monthSpans,
  SpendingPage,
  type SpendingSearch,
} from './pages/past/reports/SpendingCharts.tsx'
import {
  MonthlyAveragesPage,
  type MonthlyAveragesSearch,
  monthChoices,
  YearOverYearPage,
  type YearOverYearSearch,
  yearChoices,
} from './pages/past/reports/TrendTables.tsx'
import {
  BalanceSheetPage,
  type BalanceSheetSearch,
  IncomeStatementPage,
  type IncomeStatementSearch,
} from './pages/past/statements/StatementsPages.tsx'
import { TransactionsPage } from './pages/past/transactions/TransactionsPage.tsx'
import { RetiringLayout, RetiringView } from './pages/retiring/RetiringLayout.tsx'
import { AccountsPage, type EditableType, editableTypes } from './pages/setup/accounts/AccountsPage.tsx'
import { FileSettingsPage } from './pages/setup/FileSettingsPage.tsx'
import { PlanItemPage } from './pages/setup/PlanItems.tsx'
import { PaychecksPage } from './pages/setup/paychecks/PaychecksPage.tsx'
import { RoleMapPage } from './pages/setup/roleMap/RoleMapPage.tsx'
import { SetupIndex, SetupLayout } from './pages/setup/SetupLayout.tsx'
import { VendorsPage } from './pages/setup/vendors/VendorsPage.tsx'
import { BudgetVsActualPage, type BudgetVsActualSearch, periodChoices } from './pages/thisYear/BudgetVsActualPage.tsx'
import { ThisYearCashFlowPage } from './pages/thisYear/CashFlowPage.tsx'
import { ForecastPage } from './pages/thisYear/ForecastPage.tsx'
import { SinkingFundsPage } from './pages/thisYear/SinkingFundsPage.tsx'
import {
  GivingTargetPage,
  SpendingPacePage,
  UpcomingPage,
  type UpcomingSearch,
} from './pages/thisYear/ThisYearReports.tsx'
import type { Crumb } from './shell/Breadcrumbs.tsx'
import type { SectionId } from './views/setup/completeness.ts'

// Every page has a route [FR-UI-23, D: OQ-UI-6]: hash history, so back/forward, reload and a second window work on a
// static host. Pages' main parameters (account, period, scenario) are route params or search params.

const rootRoute = createRootRoute({ component: AppShell })

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage })

// Past [FR-UI-21]: a layout with the list of Past's pages on the left, like Setup's; one account's register is outside it.
const pastRoute = createRoute({ getParentRoute: () => rootRoute, path: 'past', component: PastLayout })
const pastIndex = createRoute({ getParentRoute: () => pastRoute, path: '/', component: PastPage })
const registersRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'registers',
  component: RegistersPage,
})
const incomeLogRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'income-log',
  component: () => <LogsPage type="INCOME" />,
})
const expenseLogRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'expense-log',
  component: () => <LogsPage type="EXPENSE" />,
})
/** A statement's multi-period columns, when not the default single period. */
const columnsParam = (search: Record<string, unknown>): { columns?: Exclude<ColumnsMode, 'one'> } =>
  columnsModes.some((m) => m.value === search.columns && m.value !== 'one')
    ? { columns: search.columns as Exclude<ColumnsMode, 'one'> }
    : {}
const balanceSheetRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'balance-sheet',
  component: BalanceSheetPage,
  validateSearch: (search: Record<string, unknown>): BalanceSheetSearch => {
    const s = reportSearch(search, { period: thisYear() })
    // A balance sheet is at a date: a calendar period's end, and grouped by anything but vendors.
    const { group, ...rest } = s
    return {
      ...rest,
      ...columnsParam(search),
      period: /^\d{4}(-Q\d|-\d\d)?$/.test(s.period) ? s.period : thisYear(),
      ...(group && group !== 'vendor' ? { group } : {}),
    }
  },
})
const incomeStatementRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'income-statement',
  component: IncomeStatementPage,
  validateSearch: (search: Record<string, unknown>): IncomeStatementSearch => ({
    ...reportSearch(search, { period: thisYear() }),
    ...columnsParam(search),
    ...(search.view === 'details' ? { view: 'details' as const } : {}),
  }),
})
const yearOverYearRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'year-over-year',
  component: YearOverYearPage,
  validateSearch: (search: Record<string, unknown>): YearOverYearSearch => {
    const { compare: _c, ...s } = reportSearch(search, { period: thisYear() })
    const years = Number(search.years)
    return {
      ...s,
      period: s.period.slice(0, 4),
      ...(years !== 3 && (yearChoices as readonly number[]).includes(years) ? { years } : {}),
    }
  },
})
const monthlyAveragesRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'monthly-averages',
  component: MonthlyAveragesPage,
  validateSearch: (search: Record<string, unknown>): MonthlyAveragesSearch => {
    const { compare: _c, period: _p, ...s } = reportSearch(search, { period: thisYear() })
    const months = Number(search.months)
    return { ...s, ...(months !== 12 && (monthChoices as readonly number[]).includes(months) ? { months } : {}) }
  },
})
/** A number from the address if it's one of the choices and not the default. */
const choice = (v: unknown, choices: readonly number[], fallback: number): number | undefined => {
  const n = Number(v)
  return n !== fallback && choices.includes(n) ? n : undefined
}
const netWorthRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'net-worth',
  component: NetWorthPage,
  validateSearch: (search: Record<string, unknown>): NetWorthSearch => {
    const years = choice(search.years, yearSpans, 3)
    return years ? { years } : {}
  },
})
const balanceHistoryRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'balance-history',
  component: BalanceHistoryPage,
  validateSearch: (search: Record<string, unknown>): BalanceHistorySearch => {
    const years = choice(search.years, yearSpans, 3)
    return { ...(typeof search.acct === 'string' ? { acct: search.acct } : {}), ...(years ? { years } : {}) }
  },
})
const spendingRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'spending',
  component: SpendingPage,
  validateSearch: (search: Record<string, unknown>): SpendingSearch => {
    const { compare: _c, hideZero: _h, ...s } = reportSearch(search, { period: thisYear() })
    return {
      ...s,
      ...(typeof search.ctg === 'string' ? { ctg: search.ctg } : {}),
      ...(search.view === 'treemap' ? { view: 'treemap' as const } : {}),
    }
  },
})
const categoryTrendRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'category-trend',
  component: CategoryTrendPage,
  validateSearch: (search: Record<string, unknown>): CategoryTrendSearch => {
    const months = choice(search.months, monthSpans, 12)
    return { ...(months ? { months } : {}), ...(typeof search.ids === 'string' ? { ids: search.ids } : {}) }
  },
})
const incomeVsSpendingRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'income-vs-spending',
  component: IncomeVsSpendingPage,
  validateSearch: (search: Record<string, unknown>): IncomeVsSpendingSearch => {
    const months = choice(search.months, monthSpans, 12)
    return months ? { months } : {}
  },
})
const vendorReportRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'vendor-report',
  component: VendorReportPage,
  validateSearch: (search: Record<string, unknown>): VendorReportSearch => ({
    period: periodParam(search.period, thisYear()),
    ...(typeof search.vendor === 'string' ? { vendor: search.vendor } : {}),
  }),
})
const givingRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'giving',
  component: GivingPage,
  validateSearch: (search: Record<string, unknown>): GivingSearch => {
    const years = choice(search.years, givingYears, 3)
    return {
      period: periodParam(search.period, thisYear()).slice(0, 4),
      ...(years ? { years } : {}),
      ...(search.hideZero === true ? { hideZero: true } : {}),
    }
  },
})
const reviewRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'review',
  component: ReviewQueuePage,
  validateSearch: (search: Record<string, unknown>): ReviewSearch => {
    const days = choice(search.days, reviewDays, 30)
    return days ? { days } : {}
  },
})
const year = (search: Record<string, unknown>) => periodParam(search.period, thisYear()).slice(0, 4)
const taxSummaryRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'tax-summary',
  component: TaxSummaryPage,
  validateSearch: (search: Record<string, unknown>): TaxSummarySearch => {
    const years = choice(search.years, taxYears, 1)
    return { period: year(search), ...(years ? { years } : {}) }
  },
})
const cashFlowRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'cash-flow',
  component: CashFlowPage,
  validateSearch: (search: Record<string, unknown>): CashFlowSearch => {
    const { period, compare } = reportSearch(search, { period: thisYear() })
    return { period, ...(compare ? { compare } : {}) }
  },
})
const savingsRateRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'savings-rate',
  component: SavingsRatePage,
  validateSearch: (search: Record<string, unknown>): SavingsRateSearch => ({
    period: year(search),
    ...(search.by === 'year' ? { by: 'year' as const } : {}),
  }),
})
const debtRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'debt',
  component: DebtPage,
  validateSearch: (search: Record<string, unknown>): DebtSearch => {
    const years = choice(search.years, debtYears, 3)
    return years ? { years } : {}
  },
})
const investmentsRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'investments',
  component: InvestmentChangePage,
  validateSearch: (search: Record<string, unknown>): InvestmentSearch => ({
    period: periodParam(search.period, thisYear()),
  }),
})
const moneyFlowRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'money-flow',
  component: MoneyFlowPage,
  validateSearch: (search: Record<string, unknown>): MoneyFlowSearch => {
    const { period, group } = reportSearch(search, { period: thisYear() })
    return { period, ...(group && group !== 'vendor' ? { group } : {}) }
  },
})
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)
const cents = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined)
const transactionsRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'transactions',
  component: TransactionsPage,
  validateSearch: (search: Record<string, unknown>): TransactionsSearch => {
    const out: TransactionsSearch = { ...trailParam(search) }
    for (const key of ['start', 'end', 'accts', 'vendor', 'text', 'label'] as const) {
      const v = str(search[key])
      if (v !== undefined) out[key] = v
    }
    const min = cents(search.min)
    const max = cents(search.max)
    if (min !== undefined) out.min = min
    if (max !== undefined) out.max = max
    if (search.review === true) out.review = true
    if (search.cleared === 'cleared' || search.cleared === 'uncleared') out.cleared = search.cleared
    return out
  },
})
const balanceChecksRoute = createRoute({
  getParentRoute: () => pastRoute,
  path: 'balance-checks',
  component: BalanceChecksPage,
})

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'past/register/$acctId',
  component: RegisterPage,
  // `select`: a transaction to select (from search results).
  validateSearch: (search: Record<string, unknown>): { trail?: Crumb[]; select?: string } => ({
    ...trailParam(search),
    ...(typeof search.select === 'string' ? { select: search.select } : {}),
  }),
})

const thisYearRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'this-year',
  component: function ThisYear() {
    return <BudgetVsActualPage search={thisYearRoute.useSearch()} />
  },
  validateSearch: (search: Record<string, unknown>): BudgetVsActualSearch => {
    const period =
      typeof search.period === 'string' && periodChoices.some((c) => c.value === search.period)
        ? search.period
        : undefined
    const level = Number(search.level)
    return {
      ...(period && period !== 'ytd' ? { period } : {}),
      ...(search.version === 'original' ? { version: 'original' as const } : {}),
      ...(level === 0 || level === 1 ? { level } : {}),
    }
  },
})
const forecastRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'this-year/forecast',
  component: ForecastPage,
})
const thisYearCashRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'this-year/cash-flow',
  component: ThisYearCashFlowPage,
})
const sinkingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'this-year/sinking-funds',
  component: SinkingFundsPage,
})

const paceRoute = createRoute({ getParentRoute: () => rootRoute, path: 'this-year/pace', component: SpendingPacePage })
const givingTargetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'this-year/giving',
  component: GivingTargetPage,
})
const upcomingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'this-year/upcoming',
  component: function Upcoming() {
    return <UpcomingPage search={upcomingRoute.useSearch()} />
  },
  validateSearch: (search: Record<string, unknown>): UpcomingSearch => {
    const days = Number(search.days)
    return days === 28 || days === 56 ? { days } : {}
  },
})
const nextYearSearch = (search: Record<string, unknown>): NextYearSearch => {
  const year = Number(search.year)
  return nextYears().includes(year) ? { year } : {}
}
const summaryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'next-year/summary',
  component: function Summary() {
    return <BudgetSummaryPage search={summaryRoute.useSearch()} />
  },
  validateSearch: nextYearSearch,
})
const compareRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'next-year/compare',
  component: function Compare() {
    return <DraftVsLastYearPage search={compareRoute.useSearch()} />
  },
  validateSearch: nextYearSearch,
})

const nextYearRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'next-year',
  component: function NextYear() {
    return <NextYearPage search={nextYearRoute.useSearch()} />
  },
  validateSearch: (search: Record<string, unknown>): NextYearSearch => {
    const year = Number(search.year)
    return Number.isInteger(year) && year >= 2000 && year <= 2099 ? { year } : {}
  },
})

const onboardingRoute = createRoute({ getParentRoute: () => rootRoute, path: 'onboarding', component: OnboardingPage })
const goalsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'goals', component: GoalsLayout })
const goalsIndex = createRoute({ getParentRoute: () => goalsRoute, path: '/', component: GoalsPage })
const wholeLifeRoute = createRoute({ getParentRoute: () => goalsRoute, path: 'life', component: WholeLifePage })
const goalDetailRoute = createRoute({
  getParentRoute: () => goalsRoute,
  path: '$goalId',
  component: function GoalDetail() {
    return <GoalDetailPage goalId={goalDetailRoute.useParams().goalId} />
  },
})

const buildingRoute = createRoute({ getParentRoute: () => rootRoute, path: 'building', component: BuildingLayout })
const buildingIndex = createRoute({
  getParentRoute: () => buildingRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/building/console' })
  },
})
const buildingPage = (view: 'console' | 'results') =>
  createRoute({ getParentRoute: () => buildingRoute, path: view, component: () => <BuildingView view={view} /> })

const debtPayoffRoute = createRoute({ getParentRoute: () => buildingRoute, path: 'debts', component: DebtPayoffPage })
const retirementDateRoute = createRoute({
  getParentRoute: () => buildingRoute,
  path: 'retirement-date',
  component: RetirementDatePage,
})
const savingReportsRoute = createRoute({
  getParentRoute: () => buildingRoute,
  path: 'saving',
  component: SavingReportsPage,
})
const rentVsBuyRoute = createRoute({
  getParentRoute: () => buildingRoute,
  path: 'rent-vs-buy',
  component: RentVsBuyPage,
})

const retiringRoute = createRoute({ getParentRoute: () => rootRoute, path: 'retiring', component: RetiringLayout })
const retiringIndex = createRoute({
  getParentRoute: () => retiringRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/retiring/console' })
  },
})
const retiringPage = (view: 'console' | 'results' | 'compare') =>
  createRoute({ getParentRoute: () => retiringRoute, path: view, component: () => <RetiringView view={view} /> })

const importRoute = createRoute({ getParentRoute: () => pastRoute, path: 'import', component: ImportPage })

// Setup [FR-UI-19]: one layout with a grouped list of items; /setup opens the last item visited.
const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: 'setup', component: SetupLayout })
const setupIndex = createRoute({ getParentRoute: () => setupRoute, path: '/', component: SetupIndex })
const setupPage = <P extends string>(path: P, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => setupRoute, path, component })
const planRoute = <P extends string>(path: P, id: SectionId) =>
  createRoute({ getParentRoute: () => setupRoute, path, component: () => <PlanItemPage id={id} /> })
// Projected earnings is part of Work and pay now (P15.7, Q7); old links land there.
const projectedEarningsRoute = createRoute({
  getParentRoute: () => setupRoute,
  path: 'projected-earnings',
  beforeLoad: () => {
    throw redirect({ to: '/setup/work' })
  },
})
const accountsRoute = createRoute({
  getParentRoute: () => setupRoute,
  path: 'accounts',
  component: AccountsPage,
  validateSearch: (search: Record<string, unknown>): { type: EditableType; select?: string } => ({
    type: editableTypes.includes(search.type as EditableType) ? (search.type as EditableType) : 'ASSET',
    // An account to select on arrival (links from the role map).
    ...(typeof search.select === 'string' ? { select: search.select } : {}),
  }),
})

const helpRoute = createRoute({ getParentRoute: () => rootRoute, path: 'help', component: HelpPage })
const aboutRoute = createRoute({ getParentRoute: () => rootRoute, path: 'help/about', component: AboutPage })
const helpDocRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'help/$slug',
  component: function HelpDoc() {
    return <HelpDocPage slug={helpDocRoute.useParams().slug} />
  },
})
const galleryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'help/gallery',
  component: TemplateGalleryPage,
})

const routeTree = rootRoute.addChildren([
  homeRoute,
  pastRoute.addChildren([
    pastIndex,
    registersRoute,
    incomeLogRoute,
    expenseLogRoute,
    balanceChecksRoute,
    importRoute,
    balanceSheetRoute,
    incomeStatementRoute,
    transactionsRoute,
    yearOverYearRoute,
    monthlyAveragesRoute,
    netWorthRoute,
    balanceHistoryRoute,
    spendingRoute,
    categoryTrendRoute,
    incomeVsSpendingRoute,
    vendorReportRoute,
    givingRoute,
    reviewRoute,
    taxSummaryRoute,
    cashFlowRoute,
    savingsRateRoute,
    debtRoute,
    investmentsRoute,
    moneyFlowRoute,
  ]),
  registerRoute,
  thisYearRoute,
  forecastRoute,
  thisYearCashRoute,
  sinkingRoute,
  paceRoute,
  givingTargetRoute,
  upcomingRoute,
  nextYearRoute,
  summaryRoute,
  compareRoute,
  onboardingRoute,
  goalsRoute.addChildren([goalsIndex, wholeLifeRoute, goalDetailRoute]),
  buildingRoute.addChildren([
    buildingIndex,
    buildingPage('console'),
    buildingPage('results'),
    debtPayoffRoute,
    rentVsBuyRoute,
    retirementDateRoute,
    savingReportsRoute,
  ]),
  retiringRoute.addChildren([retiringIndex, retiringPage('console'), retiringPage('results'), retiringPage('compare')]),
  setupRoute.addChildren([
    setupIndex,
    accountsRoute,
    planRoute('family', 'family'),
    planRoute('work', 'work'),
    projectedEarningsRoute,
    planRoute('home', 'home'),
    setupPage('roles', RoleMapPage),
    setupPage('vendors', VendorsPage),
    setupPage('paychecks', PaychecksPage),
    planRoute('saving', 'saving'),
    planRoute('debts', 'debts'),
    planRoute('earnings-history', 'earningsHistory'),
    planRoute('social-security', 'socialSecurity'),
    planRoute('investment-accounts', 'investmentAccounts'),
    planRoute('inheritances', 'inheritances'),
    planRoute('income', 'income'),
    planRoute('expenses', 'expenses'),
    planRoute('health-care', 'healthCare'),
    planRoute('assumptions', 'assumptions'),
    planRoute('strategy', 'strategy'),
    setupPage('file', FileSettingsPage),
  ]),
  helpRoute,
  helpDocRoute,
  aboutRoute,
  galleryRoute,
])

/**
 * Hash history whose route (path and search) lives entirely in the hash. TanStack's createHashHistory also appends
 * the page's real query string to the route, which corrupts a route's own search params whenever the page has one
 * (the e2e and debug flags, such as ?e2e).
 */
function hashHistory() {
  return createBrowserHistory({
    parseLocation: () => {
      const hash = window.location.hash
      let end = hash.indexOf('#', 1)
      if (end < 0) end = hash.length
      return parseHref(`${hash ? hash.slice(1, end) : '/'}${hash.slice(end)}`, window.history.state)
    },
    createHref: (href) => `${window.location.pathname}${window.location.search}#${href}`,
  })
}

export const router = createRouter({ routeTree, history: hashHistory(), defaultPreload: false })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
