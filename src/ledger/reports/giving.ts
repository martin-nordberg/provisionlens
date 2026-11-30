import { buildSection, type Ledger, type ReportSection } from '@/ledger/reports/grouping.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'

// The giving statement [RPT-LED-12, FR-BUD-22]: giving by recipient (vendor) and year, split into deductible giving
// (roles whose giving is an itemized deduction, such as charitable giving) and giving that isn't (gifts to people).
// Engines read roles, not names [FR-ROLE-7], so an account counts as giving by its role's planning group.

export type GivingKind = 'deductible' | 'not-deductible'

/** Whether an account's role makes it giving, and if so which kind; null when it isn't giving. */
export function givingKind(role: string): GivingKind | null {
  const def = roleCatalog[role as RoleId]
  if (def?.planningGroup !== 'giving') return null
  return def.tax === 'itemized-deduction' ? 'deductible' : 'not-deductible'
}

/**
 * The two sections, recipients as groups and the giving accounts under them. `amounts` are keyed by vendor and
 * account (columnAmounts with byVendor).
 */
export function givingSections(
  ledger: Ledger,
  amounts: ReadonlyMap<string, number[]>,
  columns: number,
): { deductible: ReportSection; notDeductible: ReportSection; total: number[] } {
  const only = (kind: GivingKind): Ledger => ({
    ...ledger,
    accounts: ledger.accounts.filter((a) => a.acctType === 'EXPENSE' && givingKind(a.role) === kind),
  })
  const deductible = buildSection(
    'deductible',
    'Deductible giving',
    'EXPENSE',
    'vendor',
    only('deductible'),
    amounts,
    columns,
  )
  const notDeductible = buildSection(
    'not-deductible',
    'Giving that isn’t deductible',
    'EXPENSE',
    'vendor',
    only('not-deductible'),
    amounts,
    columns,
  )
  return { deductible, notDeductible, total: deductible.totals.map((v, i) => v + notDeductible.totals[i]!) }
}
