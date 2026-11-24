import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { type RoleId, roleCatalog, roles } from '@/ledger/roles/catalog.ts'

// Role suggestions for accounts that still have their type's generic role [FR-ROLE-10, FR-MIG-1]: words in the
// account's name or its categories ("IRA", "401k", "mortgage") that match a role's hints. The user confirms each
// one in the role map; nothing is assigned automatically.

export interface SuggestInput {
  id: string
  name: string
  acctType: AcctTypeStr
  role: string
  /** Category names from the root down to the account's parent. */
  categoryPath: readonly string[]
}

export interface RoleSuggestion {
  acctId: string
  role: RoleId
  /** The words that matched, for showing why. */
  because: string
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** True when `hint` starts a word in `text` (so "utilit" matches "Utilities", but "ira" doesn't match "Mirage"). */
function matches(text: string, hint: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRegex(hint)}`, 'i').test(text)
}

/**
 * The best role for each generic-role account whose name or categories match a role's hints. A match in the name
 * beats one in a category, and a longer hint beats a shorter one ("roth ira" over "ira"); ties go to catalog order.
 */
export function suggestRoles(accounts: readonly SuggestInput[]): RoleSuggestion[] {
  const out: RoleSuggestion[] = []
  for (const acct of accounts) {
    const current = roleCatalog[acct.role as RoleId]
    if (current && !current.generic) continue
    let best: { role: RoleId; score: number; because: string } | null = null
    for (const role of roles) {
      if (role.acctType !== acct.acctType || role.generic || role.fixed) continue
      for (const hint of role.hints) {
        const inName = matches(acct.name, hint)
        const inCategory = !inName && acct.categoryPath.some((c) => matches(c, hint))
        if (!inName && !inCategory) continue
        const score = hint.length * (inName ? 2 : 1)
        if (!best || score > best.score) best = { role: role.id, score, because: hint }
      }
    }
    if (best) out.push({ acctId: acct.id, role: best.role, because: best.because })
  }
  return out
}
