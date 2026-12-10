// Setup's red marks follow the facts [P15.11, U9, FR-UI-19]: a fact the ledger lacks marks the ledger page that holds
// it (the role map) and every plan page that reads it. A loan without a rate marks Role map and Debts; a pension
// without its amount, Role map and Other income; a home or property without its cost basis, Home; a paycheck account
// without its template, Paychecks and Work and pay; an investment account's missing fact, Accounts in the plan.
// Pure, so it's tested without React.
import { isRoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import type { RoleIssue } from '@/ledger/roles/validate.ts'

/** The plan's Setup items that read a role's facts. */
export function itemsReadingRole(role: string | undefined): string[] {
  if (!role || !isRoleId(role)) return []
  const def = roleCatalog[role]
  if (role === 'wages') return ['paychecks', 'work']
  if (def.section === 'Liability') return ['debts']
  if (def.section === 'Asset: investments') return ['investmentAccounts']
  if (def.section === 'Asset: property') return ['home']
  if (def.acctType === 'INCOME' && (role === 'pension' || role === 'annuity' || role === 'rental-income'))
    return role === 'rental-income' ? ['home'] : ['income']
  return []
}

/** Setup items marked by role problems: the role map for any, and the plan pages that read the account's facts. */
export function marksFromRoles(issues: readonly RoleIssue[]): Set<string> {
  const out = new Set<string>()
  for (const i of issues) {
    out.add('roles')
    for (const item of itemsReadingRole(i.role)) out.add(item)
  }
  return out
}
