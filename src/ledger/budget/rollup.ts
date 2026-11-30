import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { type AccountTreeNode, buildAccountTree } from '@/ledger/accountCategories/accountTree.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { budgetableTypes } from '@/ledger/budget/lines.ts'

// Budget rollups from the account category tree [FR-BUD-4]: there is no budget hierarchy of its own, so renaming or
// moving an account or category changes the layout and nothing else. Amounts are integer cents per month, keyed by
// the account or category they are on (a line's target, or where actuals land); the same rollup serves budgets,
// actuals and forecasts.

export type Months = number[]

export const zeroMonths = (): Months => Array.from({ length: 12 }, () => 0)

export const addMonths = (a: Months, b: Months): Months => a.map((v, i) => v + (b[i] ?? 0))

export const sumMonths = (m: Months): number => m.reduce((s, v) => s + v, 0)

export interface RollupRow {
  kind: 'category' | 'account'
  id: string
  name: string
  acctType: AcctTypeStr
  depth: number
  /** Amounts on this account or category itself. */
  own: Months
  /** `own` plus everything beneath. */
  months: Months
  total: number
  /** Whether amounts are keyed to this node itself (it has a line, or actuals landed on it). */
  keyed: boolean
  children: RollupRow[]
}

export interface Rollup {
  /** Per budgetable type: its rows (top level of its tree) and its total. */
  types: Record<AcctTypeStr, { rows: RollupRow[]; months: Months; total: number }>
  /** Income less expenses, saving (assets) and principal (liabilities) [FR-BUD-14]. */
  net: Months
}

/** The sign each type carries into the net: income adds, the rest is money going out. */
export const netSign: Record<AcctTypeStr, number> = { INCOME: 1, EXPENSE: -1, ASSET: -1, LIABILITY: -1, EQUITY: 0 }

export function rollup(
  amounts: ReadonlyMap<string, Months>,
  accounts: readonly Account[],
  categories: readonly AccountCategory[],
): Rollup {
  const build = (node: AccountTreeNode, depth: number): RollupRow | null => {
    const id = node.kind === 'category' ? (node.category.id as string) : (node.account.id as string)
    const children =
      node.kind === 'category' ? node.children.flatMap((c) => build(c, depth + 1) ?? []) : ([] as RollupRow[])
    const own = amounts.get(id)
    if (!own && children.length === 0) return null
    const months = children.reduce((m, c) => addMonths(m, c.months), own ?? zeroMonths())
    return {
      kind: node.kind,
      id,
      name: node.kind === 'category' ? node.category.name : node.account.name,
      acctType: node.kind === 'category' ? node.category.acctType : node.account.acctType,
      depth,
      own: own ?? zeroMonths(),
      months,
      total: sumMonths(months),
      keyed: own !== undefined,
      children,
    }
  }
  const types = {} as Rollup['types']
  let net = zeroMonths()
  for (const type of [...budgetableTypes, 'EQUITY' as const]) {
    const rows = buildAccountTree(categories, accounts, type).flatMap((n) => build(n, 0) ?? [])
    const months = rows.reduce((m, r) => addMonths(m, r.months), zeroMonths())
    types[type] = { rows, months, total: sumMonths(months) }
    net = net.map((v, i) => v + netSign[type] * (months[i] ?? 0))
  }
  return { types, net }
}

/** Rows depth first, for grids and tables. */
export function flattenRows(rows: readonly RollupRow[]): RollupRow[] {
  return rows.flatMap((r) => [r, ...flattenRows(r.children)])
}
