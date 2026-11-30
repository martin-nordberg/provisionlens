import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { type AccountTreeNode, accountCategoryPath, buildAccountTree } from '@/ledger/accountCategories/accountTree.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { type PlanningGroup, type RoleId, roleCatalog, roles } from '@/ledger/roles/catalog.ts'
import type { RangeTotal } from '@/ledger/services/reports/IReportQrySvc.ts'
import type { Vendor } from '@/ledger/vendors/Vendor.ts'

// Report rows [FR-RPT-5, FR-ROLE-8]: a section's accounts grouped by the category tree (the default), by role, by
// planning group or by vendor, with an amount per range (column). Groups add up their children; every row knows
// the accounts (and vendor) behind it, for drill-down [FR-RPT-3]. Amounts are cents in each account type's normal
// direction (debits for assets and expenses, credits otherwise), so a section's rows add up to its total.

export type Grouping = 'tree' | 'role' | 'planning' | 'vendor'

export const groupings: readonly { value: Grouping; label: string }[] = [
  { value: 'tree', label: 'Categories' },
  { value: 'role', label: 'Roles' },
  { value: 'planning', label: 'Planning groups' },
  { value: 'vendor', label: 'Vendors' },
]

export const planningGroupLabels: Record<PlanningGroup, string> = {
  essential: 'Essential living',
  discretionary: 'Discretionary',
  housing: 'Housing',
  healthcare: 'Healthcare',
  giving: 'Giving',
  taxes: 'Taxes',
  'debt-interest': 'Debt interest',
  other: 'Other',
}

/** What a row's amounts are made of: transactions with an entry in these accounts (and from this vendor). */
export interface Drill {
  acctIds: string[]
  /** A vendor id, or 'none' for transactions without a vendor. */
  vndrId?: string
}

export interface ReportRow {
  id: string
  label: string
  depth: number
  kind: 'group' | 'account'
  /** One amount per range, in cents. */
  values: number[]
  drill: Drill
  hasChildren: boolean
}

export interface ReportSection {
  id: string
  heading: string
  rows: ReportRow[]
  totals: number[]
  drill: Drill
}

export interface Ledger {
  accounts: readonly Account[]
  categories: readonly AccountCategory[]
  vendors: readonly Vendor[]
}

const debitNormal = (t: AcctTypeStr) => t === 'ASSET' || t === 'EXPENSE'

/** Each account's amount per column (and per vendor, keyed `vendor|account`), in its normal direction. */
export function columnAmounts(
  totals: readonly RangeTotal[],
  accounts: readonly Account[],
  columns: number,
  byVendor = false,
): Map<string, number[]> {
  const type = new Map(accounts.map((a) => [a.id as string, a.acctType]))
  const out = new Map<string, number[]>()
  for (const t of totals) {
    const acctType = type.get(t.acctId)
    if (!acctType) continue
    const key = byVendor ? `${t.vndrId ?? 'none'}|${t.acctId}` : t.acctId
    let values = out.get(key)
    if (!values) {
      values = new Array<number>(columns).fill(0)
      out.set(key, values)
    }
    values[t.col]! += debitNormal(acctType) ? t.debit - t.credit : t.credit - t.debit
  }
  return out
}

/** A group or account before amounts are added up. */
interface Node {
  id: string
  label: string
  kind: 'group' | 'account'
  /** For an account: the key into the amounts map. */
  key?: string
  drill: Drill
  children: Node[]
}

const accountNode = (a: Account, label: string, key: string = a.id, vndrId?: string): Node => ({
  id: vndrId === undefined ? a.id : `${vndrId}|${a.id}`,
  label,
  kind: 'account',
  key,
  drill: vndrId === undefined ? { acctIds: [a.id] } : { acctIds: [a.id], vndrId },
  children: [],
})

const groupNode = (id: string, label: string, children: Node[], vndrId?: string): Node => ({
  id,
  label,
  kind: 'group',
  drill: { acctIds: [...new Set(children.flatMap((c) => c.drill.acctIds))], ...(vndrId ? { vndrId } : {}) },
  children,
})

function treeNodes(ledger: Ledger, acctType: AcctTypeStr): Node[] {
  const convert = (n: AccountTreeNode): Node =>
    n.kind === 'account'
      ? accountNode(n.account, n.account.name)
      : groupNode(n.category.id, n.category.name, n.children.map(convert))
  return buildAccountTree(ledger.categories, ledger.accounts, acctType).map(convert)
}

/** Accounts grouped by a key, groups in catalog order, accounts by their path. */
function groupedNodes(
  ledger: Ledger,
  acctType: AcctTypeStr,
  keyOf: (a: Account) => { id: string; label: string; order: number },
): Node[] {
  const groups = new Map<string, { label: string; order: number; accounts: Account[] }>()
  for (const a of ledger.accounts) {
    if (a.acctType !== acctType) continue
    const k = keyOf(a)
    const g = groups.get(k.id) ?? { label: k.label, order: k.order, accounts: [] }
    g.accounts.push(a)
    groups.set(k.id, g)
  }
  return [...groups.entries()]
    .sort(([, x], [, y]) => x.order - y.order || x.label.localeCompare(y.label))
    .map(([id, g]) =>
      groupNode(
        `group:${id}`,
        g.label,
        g.accounts
          .map((a) => ({ a, path: accountCategoryPath(a, ledger.categories) }))
          .sort((x, y) => x.path.localeCompare(y.path))
          .map(({ a, path }) => accountNode(a, path)),
      ),
    )
}

const roleOrder = new Map(roles.map((r, i) => [r.id as string, i]))

function roleNodes(ledger: Ledger, acctType: AcctTypeStr): Node[] {
  return groupedNodes(ledger, acctType, (a) => {
    const role = roleCatalog[a.role as RoleId]
    return { id: a.role, label: role?.label ?? a.role, order: roleOrder.get(a.role) ?? 999 }
  })
}

const planningOrder = Object.keys(planningGroupLabels)
const sectionOrder = [...new Set(roles.map((r) => r.section))]

function planningNodes(ledger: Ledger, acctType: AcctTypeStr): Node[] {
  return groupedNodes(ledger, acctType, (a) => {
    const role = roleCatalog[a.role as RoleId]
    // Income and expenses have planning groups; assets and liabilities are grouped by the catalog's sections.
    if (role?.planningGroup) {
      const g = role.planningGroup
      return { id: g, label: planningGroupLabels[g], order: planningOrder.indexOf(g) }
    }
    const section = role?.section ?? 'Other'
    return {
      id: section,
      label: section.replace(/^Asset: /, '').replace(/^\w/, (c) => c.toUpperCase()),
      order: sectionOrder.indexOf(section),
    }
  })
}

function vendorNodes(ledger: Ledger, acctType: AcctTypeStr, amounts: ReadonlyMap<string, number[]>): Node[] {
  const accounts = new Map(ledger.accounts.filter((a) => a.acctType === acctType).map((a) => [a.id as string, a]))
  const byVendor = new Map<string, Account[]>()
  for (const key of amounts.keys()) {
    const [vndrId, acctId] = key.split('|') as [string, string]
    const a = accounts.get(acctId)
    if (!a) continue
    byVendor.set(vndrId, [...(byVendor.get(vndrId) ?? []), a])
  }
  const name = new Map(ledger.vendors.map((v) => [v.id as string, v.name as string]))
  return [...byVendor.entries()]
    .map(([vndrId, accts]) => ({
      vndrId,
      label: vndrId === 'none' ? 'No vendor' : (name.get(vndrId) ?? 'Unknown vendor'),
      accts,
    }))
    .sort((x, y) => Number(x.vndrId === 'none') - Number(y.vndrId === 'none') || x.label.localeCompare(y.label))
    .map(({ vndrId, label, accts }) =>
      groupNode(
        `vendor:${vndrId}`,
        label,
        accts
          .map((a) => ({ a, path: accountCategoryPath(a, ledger.categories) }))
          .sort((x, y) => x.path.localeCompare(y.path))
          .map(({ a, path }) => accountNode(a, path, `${vndrId}|${a.id}`, vndrId)),
        vndrId,
      ),
    )
}

/**
 * One section of a report: the accounts of `acctType`, grouped, with `columns` amounts each. For vendor grouping,
 * `amounts` must be keyed by vendor and account (columnAmounts with byVendor).
 */
export function buildSection(
  id: string,
  heading: string,
  acctType: AcctTypeStr,
  grouping: Grouping,
  ledger: Ledger,
  amounts: ReadonlyMap<string, number[]>,
  columns: number,
): ReportSection {
  const nodes =
    grouping === 'tree'
      ? treeNodes(ledger, acctType)
      : grouping === 'role'
        ? roleNodes(ledger, acctType)
        : grouping === 'planning'
          ? planningNodes(ledger, acctType)
          : vendorNodes(ledger, acctType, amounts)
  const rows: ReportRow[] = []
  const zero = () => new Array<number>(columns).fill(0)
  const walk = (node: Node, depth: number): number[] => {
    const row: ReportRow = {
      id: node.id,
      label: node.label,
      depth,
      kind: node.kind,
      values: zero(),
      drill: node.drill,
      hasChildren: node.children.length > 0,
    }
    rows.push(row)
    if (node.kind === 'account') row.values = [...(amounts.get(node.key!) ?? zero())]
    else for (const child of node.children) addInto(row.values, walk(child, depth + 1))
    return row.values
  }
  const totals = zero()
  for (const node of nodes) addInto(totals, walk(node, 0))
  const acctIds = ledger.accounts.filter((a) => a.acctType === acctType).map((a) => a.id as string)
  return { id, heading, rows, totals, drill: { acctIds } }
}

function addInto(target: number[], values: readonly number[]): void {
  for (let i = 0; i < values.length; i++) target[i]! += values[i]!
}

/** True when every amount in the row is zero (rows that "hide zero rows" leaves out). */
export const isZeroRow = (values: readonly (number | null)[]) => values.every((v) => !v)
