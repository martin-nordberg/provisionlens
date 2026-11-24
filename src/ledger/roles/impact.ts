import { attrsForRole, type RoleAttrs } from '@/ledger/roles/attributes.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import type { RoleAccount } from '@/ledger/roles/validate.ts'

// What changing an account's role affects, listed before the change is applied [FR-ROLE-9, NFR-TEST-15]. Past
// transactions are never touched. Items that won't fit the new role are flagged, never deleted: links from other
// accounts stay and show up as bad links in the role map until the user fixes them. Budget lines, goals and
// paycheck templates join this list as they arrive (P3.5, P7, P9).

export interface RoleChangeImpact {
  /** The account's own facts the new role doesn't have, which the change drops. */
  dropped: { key: string; label: string }[]
  /** Other accounts that link to this one. */
  linkedFrom: { acctId: string; name: string; attr: string; label: string; compatible: boolean }[]
  /** Required facts the new role needs that the account doesn't have yet. */
  missing: { key: string; label: string }[]
  /** Dependents that won't work with the new role (other than links), as sentences. */
  incompatible: string[]
}

/** Something that depends on an account, contributed by later features (paycheck templates, budget lines, goals). */
export interface RoleDependent {
  acctId: string
  /** Shown in the list, e.g. "Paycheck template Acme". */
  label: string
  /** Whether it still works when the account takes `role`. */
  compatible: (role: RoleId) => boolean
}

export function roleChangeImpact(
  account: RoleAccount,
  newRole: RoleId,
  accounts: readonly RoleAccount[],
  dependents: readonly RoleDependent[] = [],
): RoleChangeImpact {
  const before = roleCatalog[account.role as RoleId]
  const after = roleCatalog[newRole]
  const kept: RoleAttrs = attrsForRole(newRole, account.attrs)
  const dropped = Object.keys(account.attrs)
    .filter((k) => account.attrs[k] !== undefined && !(k in kept))
    .map((key) => ({ key, label: before?.attrs.find((a) => a.key === key)?.label ?? key }))
  const missing = after.attrs
    .filter((a) => a.required && (kept[a.key] === undefined || kept[a.key] === ''))
    .map((a) => ({ key: a.key, label: a.label }))
  const linkedFrom: RoleChangeImpact['linkedFrom'] = []
  for (const other of accounts) {
    if (other.id === account.id) continue
    const def = roleCatalog[other.role as RoleId]
    for (const spec of def?.attrs ?? []) {
      if (spec.kind !== 'link' || other.attrs[spec.key] !== account.id) continue
      linkedFrom.push({
        acctId: other.id,
        name: other.name,
        attr: spec.key,
        label: spec.label,
        compatible: spec.roles.includes(newRole),
      })
    }
  }
  const incompatible = [
    ...linkedFrom
      .filter((l) => !l.compatible)
      .map((l) => `${l.name} links to this account as its ${l.label.toLowerCase()}, which can't be ${after.label}.`),
    ...dependents
      .filter((d) => d.acctId === account.id && !d.compatible(newRole))
      .map((d) => `${d.label} won't work with ${after.label}.`),
  ]
  return { dropped, linkedFrom, missing, incompatible }
}
