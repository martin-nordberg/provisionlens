import { acctCtgRootId, isRootAcctCtgId } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { acctIdNetWorth } from '@/ledger/accounts/NetWorthAccount.ts'
import type { BudgetStatus } from '@/ledger/budget/Budget.ts'
import {
  ancestorsOf,
  budgetableTypes,
  categoryLineConflict,
  offersLoanPayment,
  statusProblem,
} from '@/ledger/budget/lines.ts'
import { type Paycheck, paycheckProblems } from '@/ledger/paychecks/paycheck.ts'
import { attrProblems } from '@/ledger/roles/attributes.ts'
import { isRoleId, type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import type { LedgerStore } from '@/store/ledger/LedgerStore.ts'

// The ledger's structural rules [FR-LED-1], checked by the store session before each command, so every client gets
// them (Checquery checked them in its pages):
// - accounts and categories sit under a category of their own type, and categories never form a cycle;
// - names are unique among a parent's children (accounts and categories share one namespace, like files and
//   folders), and among vendors, ignoring case;
// - something in use (an account with entries or a vendor default, a category with children, a vendor with
//   transactions) can't be deleted;
// - references (a vendor's default account, a transaction's accounts and vendor) point at live records;
// - Net Worth can't be changed or deleted;
// - an account's role fits its type, and its role attributes fit the role (Net Worth's role is its alone); links
//   point at live accounts, and an account another account links to can't be deleted [FR-ROLE-1, FR-ROLE-5];
// - a category's default role fits its type [FR-ROLE-6];
// - balance checks are for asset and liability accounts, at most one per account and date;
// - one budget per year, at most three open and one active; a budget with lines can't be deleted, and a closed
//   budget's lines can't change; a line is on one live account or category of a budgetable type, a category's line
//   covers everything beneath it, and loan payments are on loan accounts [FR-BUD-1, FR-BUD-2, D: OQ-BUD-2].

/** A command that breaks a ledger rule. The message is shown to the user. */
export class LedgerRuleError extends Error {}

type Event = Record<string, unknown>

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0

async function snapshot(store: LedgerStore) {
  const [categories, accounts] = await Promise.all([
    store.svcs.accountCategories.findAccountCategoriesAll(),
    store.svcs.accounts.findAccountsAll(),
  ])
  return { categories, accounts }
}

type Snapshot = Awaited<ReturnType<typeof snapshot>>

/** The account type of a category id (a root or a live category), or null if there's no such category. */
function categoryType(s: Snapshot, id: string): string | null {
  if (isRootAcctCtgId(id as never)) {
    return Object.entries(acctCtgRootId).find(([, rootId]) => rootId === id)![0]
  }
  return s.categories.find((c) => c.id === id)?.acctType ?? null
}

function checkParent(s: Snapshot, parentCtgId: string, acctType: string): void {
  const type = categoryType(s, parentCtgId)
  if (type === null) throw new LedgerRuleError('That category no longer exists.')
  if (type !== acctType) throw new LedgerRuleError('An item can only be moved under a category of the same type.')
}

function checkSiblingName(s: Snapshot, parentCtgId: string, name: string, selfId: string): void {
  const taken =
    s.categories.some((c) => c.parentCtgId === parentCtgId && c.id !== selfId && same(c.name, name)) ||
    s.accounts.some((a) => a.parentCtgId === parentCtgId && a.id !== selfId && same(a.name, name))
  if (taken) throw new LedgerRuleError(`There is already an account or category named “${name}” here.`)
}

/** Checks an account's role and role attributes (incompatible links are reported by validateRoles, not refused). */
function checkRole(s: Snapshot, id: string, acctType: string, role: unknown, attrs: Record<string, unknown>): void {
  if (!isRoleId(role)) throw new LedgerRuleError('That role doesn’t exist.')
  const def = roleCatalog[role]
  if (def.acctType !== acctType) {
    throw new LedgerRuleError(`${def.label} is a role for ${def.acctType.toLowerCase()} accounts.`)
  }
  if (def.fixed && id !== acctIdNetWorth)
    throw new LedgerRuleError(`Only the Net Worth account has the ${def.label} role.`)
  const problems = attrProblems(role, attrs)
  if (problems.length > 0) throw new LedgerRuleError(problems.map((p) => p.message).join(' '))
  for (const spec of def.attrs) {
    const target = attrs[spec.key]
    if (spec.kind === 'paycheck' && target !== undefined) {
      const problems = paycheckProblems(target as Paycheck, s.accounts)
      if (problems.length > 0) throw new LedgerRuleError(problems.join(' '))
    }
    if (spec.kind !== 'link' || target === undefined) continue
    if (target === id) throw new LedgerRuleError(`An account can’t be its own ${spec.label.toLowerCase()}.`)
    if (!s.accounts.some((a) => a.id === target))
      throw new LedgerRuleError(`That ${spec.label.toLowerCase()} account no longer exists.`)
  }
}

function checkDefaultRole(role: unknown, acctType: string): void {
  if (role === undefined || role === null) return
  if (!isRoleId(role) || roleCatalog[role as RoleId].fixed) throw new LedgerRuleError('That role can’t be a default.')
  if (roleCatalog[role].acctType !== acctType) {
    throw new LedgerRuleError(
      `${roleCatalog[role].label} is a role for ${roleCatalog[role].acctType.toLowerCase()} accounts.`,
    )
  }
}

export async function checkLedgerRules(store: LedgerStore, command: string, event: Event): Promise<void> {
  const id = event.id as string
  switch (command) {
    case 'accountCategories.createAccountCategory': {
      const s = await snapshot(store)
      checkParent(s, event.parentCtgId as string, event.acctType as string)
      checkSiblingName(s, event.parentCtgId as string, event.name as string, id)
      checkDefaultRole(event.defaultRole, event.acctType as string)
      return
    }
    case 'accountCategories.patchAccountCategory': {
      const s = await snapshot(store)
      const current = s.categories.find((c) => c.id === id)
      if (!current || current.parentCtgId === undefined) throw new LedgerRuleError('That category can’t be changed.')
      const parentCtgId = (event.parentCtgId as string | undefined) ?? current.parentCtgId
      if (event.parentCtgId !== undefined) {
        checkParent(s, parentCtgId, current.acctType)
        // No cycles: the new parent can't be this category or one of its descendants.
        for (let p: string | undefined = parentCtgId; p !== undefined; ) {
          if (p === id) throw new LedgerRuleError('A category can’t be moved inside itself.')
          p = s.categories.find((c) => c.id === p)?.parentCtgId
        }
      }
      checkSiblingName(s, parentCtgId, (event.name as string | undefined) ?? current.name, id)
      checkDefaultRole(event.defaultRole, current.acctType)
      return
    }
    case 'accountCategories.deleteAccountCategory':
      if (await store.svcs.accountCategories.isAccountCategoryInUse(id as never)) {
        throw new LedgerRuleError('This category still has accounts or categories in it. Move or delete them first.')
      }
      return
    case 'accounts.createAccount': {
      const s = await snapshot(store)
      checkParent(s, event.parentCtgId as string, event.acctType as string)
      checkSiblingName(s, event.parentCtgId as string, event.name as string, id)
      checkRole(s, id, event.acctType as string, event.role, (event.roleAttrs as Record<string, unknown>) ?? {})
      return
    }
    case 'accounts.patchAccount': {
      if (id === acctIdNetWorth) throw new LedgerRuleError('Net Worth can’t be changed.')
      const s = await snapshot(store)
      const current = s.accounts.find((a) => a.id === id)
      if (!current) throw new LedgerRuleError('That account no longer exists.')
      const parentCtgId = (event.parentCtgId as string | undefined) ?? current.parentCtgId
      if (event.parentCtgId !== undefined) checkParent(s, parentCtgId, current.acctType)
      checkSiblingName(s, parentCtgId, (event.name as string | undefined) ?? current.name, id)
      if (event.role !== undefined || event.roleAttrs !== undefined) {
        const role = event.role ?? current.role
        checkRole(s, id, current.acctType, role, (event.roleAttrs as Record<string, unknown>) ?? current.roleAttrs)
      }
      return
    }
    case 'accounts.deleteAccount':
      if (id === acctIdNetWorth) throw new LedgerRuleError('Net Worth can’t be deleted.')
      if (await store.svcs.accounts.isAccountInUse(id as never)) {
        throw new LedgerRuleError(
          'This account has transactions, is a vendor’s default account, or is linked from another account, so it can’t be deleted.',
        )
      }
      return
    case 'vendors.createVendor':
    case 'vendors.patchVendor': {
      const [vendors, accounts] = await Promise.all([
        store.svcs.vendors.findVendorsAll(),
        store.svcs.accounts.findAccountsAll(),
      ])
      if (typeof event.name === 'string' && vendors.some((v) => v.id !== id && same(v.name, event.name as string))) {
        throw new LedgerRuleError(`There is already a vendor named “${event.name}”.`)
      }
      if (event.defaultAcctId !== undefined && !accounts.some((a) => a.id === event.defaultAcctId)) {
        throw new LedgerRuleError('That default account no longer exists.')
      }
      if (command === 'vendors.patchVendor' && !vendors.some((v) => v.id === id)) {
        throw new LedgerRuleError('That vendor no longer exists.')
      }
      return
    }
    case 'vendors.deleteVendor':
      if (await store.svcs.vendors.isVendorInUse(id as never)) {
        throw new LedgerRuleError('This vendor has transactions, so it can’t be deleted. You can make it inactive.')
      }
      return
    case 'transactions.createTransaction':
    case 'transactions.patchTransaction': {
      const entries = event.entries as { acctId: string }[] | undefined
      if (entries) {
        const live = new Set((await store.svcs.accounts.findAccountsAll()).map((a) => a.id as string))
        if (entries.some((e) => !live.has(e.acctId))) throw new LedgerRuleError('An entry’s account no longer exists.')
      }
      if (typeof event.vndrId === 'string') {
        const vendors = await store.svcs.vendors.findVendorsAll()
        if (!vendors.some((v) => v.id === event.vndrId)) throw new LedgerRuleError('That vendor no longer exists.')
      }
      if (command === 'transactions.patchTransaction') {
        // After the patch, the transaction still needs a vendor or a description (FR-LED-1).
        const current = await store.svcs.transactions.findTransactionById(id as never)
        if (!current) throw new LedgerRuleError('That transaction no longer exists.')
        const vndrId = event.vndrId === null ? undefined : (event.vndrId ?? current.vndrId)
        const description = (event.description as string | undefined) ?? current.description
        if (vndrId === undefined && description.trim() === '') {
          throw new LedgerRuleError('A transaction needs a vendor or a description.')
        }
      }
      return
    }
    case 'balanceAssertions.createBalanceAssertion':
    case 'balanceAssertions.patchBalanceAssertion': {
      const all = await store.svcs.balanceAssertions.findBalanceAssertionsAll()
      const current = all.find((a) => a.id === id)
      if (command === 'balanceAssertions.patchBalanceAssertion' && !current) {
        throw new LedgerRuleError('That balance check no longer exists.')
      }
      const acctId = (event.acctId as string | undefined) ?? current!.acctId
      const date = (event.assertionDate as string | undefined) ?? current!.assertionDate
      const account = (await store.svcs.accounts.findAccountsAll()).find((a) => a.id === acctId)
      if (!account) throw new LedgerRuleError('That account no longer exists.')
      if (account.acctType !== 'ASSET' && account.acctType !== 'LIABILITY') {
        throw new LedgerRuleError('Balance checks are for asset and liability accounts, which have statements.')
      }
      if (all.some((a) => a.id !== id && a.acctId === acctId && a.assertionDate === date)) {
        throw new LedgerRuleError('This account already has a balance check for that date.')
      }
      return
    }
    case 'budgets.createBudget':
    case 'budgets.patchBudget': {
      const all = await store.svcs.budgets.findBudgetsAll()
      const current = all.find((b) => b.id === id)
      if (command === 'budgets.patchBudget' && !current) throw new LedgerRuleError('That budget no longer exists.')
      if (command === 'budgets.createBudget' && all.some((b) => b.year === event.year)) {
        throw new LedgerRuleError(`There is already a budget for ${event.year}.`)
      }
      const status = (event.status as BudgetStatus | undefined) ?? current!.status
      if (event.status !== undefined && event.status !== current?.status) {
        const problem = statusProblem({ id: id as never, status }, all)
        if (problem) throw new LedgerRuleError(problem)
      }
      return
    }
    case 'budgets.deleteBudget':
      if ((await store.svcs.budgetLines.findBudgetLinesByBudget(id as never)).length > 0) {
        throw new LedgerRuleError('This budget still has lines. Delete them first.')
      }
      return
    case 'budgetLines.createBudgetLine':
    case 'budgetLines.patchBudgetLine':
    case 'budgetLines.deleteBudgetLine':
      await checkBudgetLine(store, command, event)
      return
    default:
      return
  }
}

/** A line's budget is open, it's on one live account or category of a budgetable type, and the category rule holds. */
async function checkBudgetLine(store: LedgerStore, command: string, event: Event): Promise<void> {
  const id = event.id as string
  const current = await store.svcs.budgetLines.findBudgetLineById(id as never)
  if (command !== 'budgetLines.createBudgetLine' && !current)
    throw new LedgerRuleError('That budget line no longer exists.')
  const merged = { ...current, ...event } as Record<string, unknown>
  for (const key of ['acctId', 'acctCtgId', 'vndrId']) if (merged[key] === null) delete merged[key]
  const budget = await store.svcs.budgets.findBudgetById(merged.bdgtId as never)
  if (!budget) throw new LedgerRuleError('That budget no longer exists.')
  if (budget.status === 'closed')
    throw new LedgerRuleError(`The ${budget.year} budget is closed. Reopen it to change it.`)
  if (command === 'budgetLines.deleteBudgetLine') return

  const s = await snapshot(store)
  const acctId = merged.acctId as string | undefined
  const acctCtgId = merged.acctCtgId as string | undefined
  if ((acctId === undefined) === (acctCtgId === undefined)) {
    throw new LedgerRuleError('A budget line is on one account or one category.')
  }
  const account = acctId ? s.accounts.find((a) => a.id === acctId) : undefined
  const category = acctCtgId ? s.categories.find((c) => c.id === acctCtgId) : undefined
  if (acctId && !account) throw new LedgerRuleError('That account no longer exists.')
  if (acctCtgId && (!category || category.parentCtgId === undefined)) {
    throw new LedgerRuleError('A line can be on any category except a top-level one.')
  }
  const acctType = (account?.acctType ?? category?.acctType) as AcctTypeStr
  if (!budgetableTypes.includes(acctType)) {
    throw new LedgerRuleError('Budget lines are on income, expense, asset or liability accounts.')
  }
  if (typeof merged.vndrId === 'string') {
    const vendors = await store.svcs.vendors.findVendorsAll()
    if (!vendors.some((v) => v.id === merged.vndrId)) throw new LedgerRuleError('That vendor no longer exists.')
  }
  const pattern = merged.pattern as { kind: string }
  if (pattern.kind === 'loan-payment' && !(account && offersLoanPayment(account.role))) {
    throw new LedgerRuleError(
      'A loan payment is on a loan’s account: a mortgage, home equity, student, auto or personal loan.',
    )
  }
  const others = (await store.svcs.budgetLines.findBudgetLinesByBudget(budget.id)).filter((l) => l.id !== id)
  const conflict = categoryLineConflict({ acctId, acctCtgId } as never, others, s)
  if (conflict) {
    throw new LedgerRuleError(
      conflict.acctCtgId && ancestorsOf({ acctId, acctCtgId } as never, s).includes(conflict.acctCtgId)
        ? 'A category above this one already has a line, which covers it.'
        : 'Something beneath this category already has a line. A category line covers everything beneath it.',
    )
  }
}
