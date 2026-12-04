import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import { acctIdNetWorth } from '@/ledger/accounts/NetWorthAccount.ts'
import type { Drill, Ledger, ReportSection } from '@/ledger/reports/grouping.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import type { Transaction } from '@/ledger/transactions/Transaction.ts'

// Investment change [RPT-LED-17, D: OQ-RPT-8] and money flow [RPT-LED-19, D: OQ-RPT-5]. Amounts are cents.

// ---- Investment change ----

/** Investment and property accounts: their roles' balances grow by themselves, and they aren't cash. */
export function growsByRole(role: string): boolean {
  const def = roleCatalog[role as RoleId]
  return def?.engine.grows === true && def.section !== 'Asset: cash'
}

/**
 * Income that is an investment's own return [FR-LED-9]: interest, dividends and gains, realized or not. A market
 * change is entered as a regular transaction against one of these (revaluations against Net Worth are for homes and
 * vehicles).
 */
const RETURN_ROLES: ReadonlySet<string> = new Set<RoleId>([
  'interest',
  'dividends',
  'capital-gains',
  'unrealized-gains',
])

export interface InvestmentRow {
  acctId: string
  label: string
  /** The balance the day before the period. */
  start: number
  /** Opening balances entered in the period (an entry against Net Worth on the account's first date). */
  opened: number
  /** Money put in: entries that increase the balance, other than market change. */
  contributions: number
  /** Money taken out (a positive number). */
  withdrawals: number
  /**
   * Market change: entries against interest, dividend and gain income accounts (the investment's own return), and
   * revaluations against Net Worth after the opening balance.
   */
  marketChange: number
  /** start + opened + contributions − withdrawals + marketChange. */
  end: number
}

/**
 * Each growing account's change over a period, split into contributions, withdrawals and market change. A
 * money-weighted return (XIRR) comes later [D: OQ-RPT-8]. `txns` are the period's transactions in those accounts.
 */
export function investmentChange(
  ledger: Ledger,
  txns: readonly Transaction[],
  startBalances: ReadonlyMap<string, number>,
  firstDates: ReadonlyMap<string, string>,
): InvestmentRow[] {
  const rows = new Map<string, InvestmentRow>()
  for (const a of ledger.accounts) {
    if (a.acctType !== 'ASSET' || !growsByRole(a.role)) continue
    const start = startBalances.get(a.id) ?? 0
    rows.set(a.id, {
      acctId: a.id,
      label: accountCategoryPath(a, ledger.categories),
      start,
      opened: 0,
      contributions: 0,
      withdrawals: 0,
      marketChange: 0,
      end: start,
    })
  }
  const roleOf = new Map(ledger.accounts.map((a) => [a.id as string, a.role as string]))
  for (const t of txns) {
    const adjustment = t.entries.some((e) => e.acctId === acctIdNetWorth)
    const investmentReturn = t.entries.some((e) => RETURN_ROLES.has(roleOf.get(e.acctId) ?? ''))
    for (const e of t.entries) {
      const row = rows.get(e.acctId)
      if (!row) continue
      const amount = e.debit - e.credit
      if (adjustment && t.postDate === firstDates.get(e.acctId)) row.opened += amount
      else if (adjustment || investmentReturn) row.marketChange += amount
      else if (amount > 0) row.contributions += amount
      else row.withdrawals -= amount
      row.end += amount
    }
  }
  return [...rows.values()]
    .filter((r) => r.start !== 0 || r.end !== 0 || r.contributions !== 0 || r.withdrawals !== 0)
    .sort((x, y) => x.label.localeCompare(y.label))
}

// ---- Money flow ----

export interface FlowNode {
  id: string
  name: string
  side: 'in' | 'center' | 'out'
  drill?: Drill
}

export interface FlowLink {
  source: number
  target: number
  value: number
}

/**
 * Income through to spending and saving, top levels only: each top-level income group flows into one "Income"
 * node, which flows out to each top-level spending group and to saving. When spending is more than income, the
 * difference comes from savings. A group with a negative total (refunds bigger than spending, say) flows the other
 * way. So the money in equals the money out, and the income and spending flows add up to the income statement's
 * totals.
 */
export function moneyFlow(income: ReportSection, expenses: ReportSection): { nodes: FlowNode[]; links: FlowLink[] } {
  const top = (s: ReportSection) => s.rows.filter((r) => r.depth === 0 && r.values[0] !== 0)
  const nodes: FlowNode[] = []
  const links: FlowLink[] = []
  const center = 0
  nodes.push({ id: 'income', name: 'Income', side: 'center' })
  const add = (node: FlowNode, value: number) => {
    nodes.push(node)
    const i = nodes.length - 1
    links.push(node.side === 'in' ? { source: i, target: center, value } : { source: center, target: i, value })
  }
  for (const r of top(income)) {
    const v = r.values[0]!
    add({ id: `in:${r.id}`, name: r.label, side: v > 0 ? 'in' : 'out', drill: r.drill }, Math.abs(v))
  }
  for (const r of top(expenses)) {
    const v = r.values[0]!
    add(
      { id: `out:${r.id}`, name: v > 0 ? r.label : `${r.label} (refunds)`, side: v > 0 ? 'out' : 'in', drill: r.drill },
      Math.abs(v),
    )
  }
  const net = income.totals[0]! - expenses.totals[0]!
  if (net > 0) add({ id: 'saved', name: 'Saved and debt paid down', side: 'out' }, net)
  else if (net < 0) add({ id: 'from-savings', name: 'From savings or borrowing', side: 'in' }, -net)
  return { nodes, links }
}
