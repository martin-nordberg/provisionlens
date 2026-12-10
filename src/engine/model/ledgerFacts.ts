// The ledger's facts for the plan [P15.2, FR-LED-5, FR-LED-6, FR-BUD-23]: what `assemblePlan` and the plan's
// migrations read from the ledger. Built in one place from the ledger's raw data, whether that comes from the store
// worker (`loadLedgerFacts`), the app's store queries (src/state/ledgerFacts.ts) or a test's fixture. Amounts are
// integer cents, as the ledger keeps them; they become dollars only in `assemblePlan` (NFR-ARCH-12).
import type { AccountCategory } from '../../ledger/accountCategories/AccountCategory.ts'
import type { Account } from '../../ledger/accounts/Account.ts'
import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import type { Budget } from '../../ledger/budget/Budget.ts'
import type { BudgetLine } from '../../ledger/budget/BudgetLine.ts'
import { ancestorsOf } from '../../ledger/budget/lines.ts'
import type { IsoDate } from '../../ledger/core/IsoDate.ts'
import type { SvcBundle } from '../../ledger/services/SvcBundle.ts'
import type { AccountBalance } from '../../ledger/transactions/AccountBalance.ts'
import { expandBudget } from '../budget/expand.ts'
import { loanStates } from '../budget/loanPayment.ts'
import type { BudgetYear } from '../budget/toPlan.ts'

/** A ledger account as the plan sees it: its roles and role attributes, never its name's meaning. */
export type FactAccount = Pick<Account, 'id' | 'acctType' | 'role' | 'roleAttrs'> & { name?: string }

/** The budgets for years 1 and 2, expanded, with what the budget link needs to place their lines [FR-BUD-23]. */
export type BudgetFacts = {
  year1: BudgetYear
  year2: BudgetYear | null
  /** Each account's and category's type. */
  types: ReadonlyMap<string, AcctTypeStr>
  /** Each account's role, and a category's when all its accounts share one. */
  roles: ReadonlyMap<string, string>
  /**
   * The property each cost or income account is for, from its `home` or `property` link (P15.5): a property tax,
   * insurance, HOA or upkeep account, or a rental income account. Unlinked housing costs are the home's.
   */
  propertyOf?: ReadonlyMap<string, string>
}

export type LedgerFacts = {
  /** The day before the plan's base date. */
  asOf: string
  accounts: readonly FactAccount[]
  /** Each account's balance in its normal direction, in cents, at the end of `asOf`. */
  balances: ReadonlyMap<string, number>
  /**
   * Actual totals per income and expense account, in cents, over the twelve months ending `asOf` (for "received $X;
   * the plan expects $Y").
   */
  lastYear: { from: string; to: string; totals: ReadonlyMap<string, number> }
  /** The budgets for the base date's year and the next; null without a budget for the base date's year. */
  budget: BudgetFacts | null
  /**
   * Each account's net change in its normal direction, in cents, from January 1 of `asOf`'s year through `asOf`: an
   * asset's balance change, an expense's spending (P15.8, goals' progress this year). Absent in older fixtures.
   */
  yearToDate?: { from: string; to: string; totals: ReadonlyMap<string, number> }
  /**
   * Each earmarked budget line's balance at `asOf`, in cents, by its expense account [FR-BUD-20, P15.8]: set aside by
   * the line's share so far in `asOf`'s year, less what the account spent. From `asOf`'s year's budget.
   */
  earmarks?: ReadonlyMap<string, number>
}

/** The ledger's raw data behind the facts. */
export type LedgerFactsInput = {
  baseDate: string
  accounts: readonly Account[]
  categories: readonly AccountCategory[]
  /** Debit and credit totals per account at the end of the day before the base date. */
  balanceRows: readonly AccountBalance[]
  /** Debit and credit totals per account over the twelve months ending that day. */
  lastYearRows: readonly AccountBalance[]
  /** Debit and credit totals per account from January 1 of that day's year through it (P15.8). */
  yearToDateRows?: readonly AccountBalance[]
  budgets: readonly Budget[]
  lines: readonly BudgetLine[]
}

/** The day before the base date, for ledger balances. */
export function balanceDate(baseDate: string): string {
  const d = new Date(`${baseDate}-01T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** The first day of the twelve months ending the day before the base date. */
export function lastYearStart(baseDate: string): string {
  return `${Number(baseDate.slice(0, 4)) - 1}${baseDate.slice(4, 7)}-01`
}

/** January 1 of the year of the day before the base date. */
export function yearToDateStart(baseDate: string): string {
  return `${balanceDate(baseDate).slice(0, 4)}-01-01`
}

/** Each account's net in its normal direction: credit-normal for liabilities, income and equity. */
function normalBalances(rows: readonly AccountBalance[], type: ReadonlyMap<string, AcctTypeStr>) {
  const creditNormal = (t: AcctTypeStr | undefined) => t === 'LIABILITY' || t === 'INCOME' || t === 'EQUITY'
  return new Map(
    rows.map((r) => [r.acctId as string, (creditNormal(type.get(r.acctId)) ? -1 : 1) * (r.debit - r.credit)]),
  )
}

export function ledgerFacts(input: LedgerFactsInput): LedgerFacts {
  const { baseDate, accounts, categories, budgets, lines } = input
  const asOf = balanceDate(baseDate)
  const types = new Map<string, AcctTypeStr>([
    ...accounts.map((a) => [a.id as string, a.acctType] as const),
    ...categories.map((c) => [c.id as string, c.acctType] as const),
  ])
  // Balances keep today's sign: only liabilities are flipped (income and expense balances aren't used from here).
  const balances = new Map(
    input.balanceRows.map((r) => [
      r.acctId as string,
      (types.get(r.acctId) === 'LIABILITY' ? -1 : 1) * (r.debit - r.credit),
    ]),
  )
  const flows = normalBalances(input.lastYearRows, types)
  const totals = new Map([...flows].filter(([id]) => types.get(id) === 'INCOME' || types.get(id) === 'EXPENSE'))
  const ytd = input.yearToDateRows ? normalBalances(input.yearToDateRows, types) : null
  return {
    asOf,
    accounts,
    balances,
    lastYear: { from: lastYearStart(baseDate), to: asOf, totals },
    budget: budgetFacts(baseDate, accounts, categories, types, balances, asOf, budgets, lines),
    ...(ytd
      ? {
          yearToDate: { from: yearToDateStart(baseDate), to: asOf, totals: ytd },
          earmarks: earmarkBalancesAt(asOf, accounts, types, balances, budgets, lines, ytd),
        }
      : {}),
  }
}

/**
 * Each earmarked line's balance at `asOf` [FR-BUD-20]: its share through `asOf` less its account's spending this year
 * (vendor-only lines are left out: the account's other spending isn't theirs).
 */
function earmarkBalancesAt(
  asOf: string,
  accounts: readonly Account[],
  types: ReadonlyMap<string, AcctTypeStr>,
  balances: ReadonlyMap<string, number>,
  budgets: readonly Budget[],
  lines: readonly BudgetLine[],
  ytd: ReadonlyMap<string, number>,
): Map<string, number> {
  const out = new Map<string, number>()
  const year = Number(asOf.slice(0, 4))
  const b = budgets.find((x) => x.year === year)
  if (!b) return out
  const ls = lines
    .filter((l) => l.bdgtId === b.id && l.earmark && l.acctId && !l.vndrId && types.get(l.acctId) === 'EXPENSE')
    .map((l) => ({ ...l, id: l.id as string }))
  if (ls.length === 0) return out
  const roles = new Map<string, string>(accounts.map((a) => [a.id as string, a.role as string]))
  const expanded = expandBudget(ls, year, {
    profiles: b.profiles,
    roles,
    loans: loanStates(accounts, balances, asOf),
  })
  for (const l of ls) {
    const acct = l.acctId as string
    const setAside = expanded.occurrences
      .filter((o) => o.lineId === l.id && o.date <= asOf)
      .reduce((s, o) => s + o.amount, 0)
    out.set(acct, (out.get(acct) ?? 0) + setAside)
  }
  for (const [acct, set] of out) out.set(acct, set - (ytd.get(acct) ?? 0))
  return out
}

function budgetFacts(
  baseDate: string,
  accounts: readonly Account[],
  categories: readonly AccountCategory[],
  types: ReadonlyMap<string, AcctTypeStr>,
  balances: ReadonlyMap<string, number>,
  asOf: string,
  budgets: readonly Budget[],
  lines: readonly BudgetLine[],
): BudgetFacts | null {
  const year1 = Number(baseDate.slice(0, 4))
  if (!budgets.some((b) => b.year === year1)) return null
  const tree = { accounts, categories }
  const roles = new Map<string, string>(accounts.map((a) => [a.id as string, a.role as string]))
  // A category's role is the one all its accounts share.
  for (const c of categories) {
    const under = accounts.filter((a) => ancestorsOf({ acctId: a.id }, tree).includes(c.id))
    const set = new Set(under.map((a) => a.role))
    if (set.size === 1) roles.set(c.id, [...set][0] as string)
  }
  const loans = loanStates(accounts, balances, asOf)
  const yearOf = (y: number): BudgetYear | null => {
    const b = budgets.find((x) => x.year === y)
    if (!b) return null
    const ls = lines.filter((l) => l.bdgtId === b.id).map((l) => ({ ...l, id: l.id as string }))
    const expanded = expandBudget(ls, y, { profiles: b.profiles, roles, loans })
    return { year: y, lines: ls, occurrences: expanded.occurrences }
  }
  const propertyOf = new Map<string, string>()
  for (const a of accounts) {
    const attrs = (a.roleAttrs ?? {}) as Record<string, unknown>
    const p = attrs.property ?? (a.role === 'property-tax' ? attrs.home : undefined)
    if (typeof p === 'string' && p) propertyOf.set(a.id as string, p)
  }
  return { year1: yearOf(year1)!, year2: yearOf(year1 + 1), types, roles, propertyOf }
}

/** The facts from an open ledger's services: the store worker's, a script's or a test's. */
export async function loadLedgerFacts(svcs: SvcBundle, baseDate: string): Promise<LedgerFacts> {
  const asOf = balanceDate(baseDate) as IsoDate
  const [accounts, categories, balanceRows, lastYearRows, yearToDateRows, budgets, lines] = await Promise.all([
    svcs.accounts.findAccountsAll(),
    svcs.accountCategories.findAccountCategoriesAll(),
    svcs.transactions.findAccountBalancesAsOf(asOf),
    svcs.transactions.findAccountBalancesForPeriod(lastYearStart(baseDate) as IsoDate, asOf),
    svcs.transactions.findAccountBalancesForPeriod(yearToDateStart(baseDate) as IsoDate, asOf),
    svcs.budgets.findBudgetsAll(),
    svcs.budgetLines.findBudgetLinesAll(),
  ])
  return ledgerFacts({ baseDate, accounts, categories, balanceRows, lastYearRows, yearToDateRows, budgets, lines })
}
