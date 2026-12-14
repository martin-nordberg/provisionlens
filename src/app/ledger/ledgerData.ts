import { usePlensFile } from '@/app/files/plensFile.ts'
import { personLabels } from '@/app/views/setup/people.ts'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import { type RoleIssue, validateRoles } from '@/ledger/roles/validate.ts'
import type { Vendor } from '@/ledger/vendors/Vendor.ts'
import { useDocument } from '@/state/documentStore.ts'
import { runLedgerCommand } from '@/state/ledgerUndo.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import type { CommandInput, CommandMethod, Entity } from '@/worker/storeProtocol.ts'

// Ledger data for pages: queries that refresh on every change (useStoreQuery), and commands that report failures
// to the user. Pages never touch SQLite [NFR-ARCH-8].

const NONE: never[] = []

export function useAccounts(): Account[] {
  return useStoreQuery(getStoreClient(), 'accounts', 'findAccountsAll').data ?? NONE
}

export function useCategories(): AccountCategory[] {
  return useStoreQuery(getStoreClient(), 'accountCategories', 'findAccountCategoriesAll').data ?? NONE
}

export function useVendors(): Vendor[] {
  return useStoreQuery(getStoreClient(), 'vendors', 'findVendorsAll').data ?? NONE
}

/** True when the open file can be edited here (not read-only in a second window, FR-STO-4). */
export function useEditable(): boolean {
  return usePlensFile((s) => s.file !== null && !s.file.readOnly)
}

/**
 * Sends a command that can be undone [FR-LED-11]; a refusal (a broken rule, a read-only window) is shown as a message
 * and resolves false. The worker stamps the origin.
 */
export function runCommand<E extends Exclude<Entity, 'origins' | 'reports'>, M extends CommandMethod<E>>(
  entity: E,
  method: M,
  input: CommandInput<E, M>,
): Promise<boolean> {
  return runLedgerCommand(entity, method, input)
}

/** The file's role-map problems [FR-ROLE-10]: Setup marks the role map and the plan pages that read the facts. */
export function useRoleIssues(): RoleIssue[] {
  const accounts = useAccounts()
  const plan = useDocument((s) => s.file)
  return validateRoles(
    accounts.map((a) => ({
      id: a.id as string,
      name: a.name as string,
      acctType: a.acctType,
      role: a.role as string,
      attrs: (a.roleAttrs ?? {}) as never,
    })),
    {
      adults: plan?.household.people.person2 ? 2 : 1,
      stateIncomeTax: (plan?.household.state ?? 'SC') === 'SC',
      names: personLabels(plan),
    },
  )
}

/** How many role-map problems the file's accounts have [FR-ROLE-10]: the Dashboard checklist and Setup's Role map mark. */
export function useRoleProblemCount(): number {
  return useRoleIssues().length
}
