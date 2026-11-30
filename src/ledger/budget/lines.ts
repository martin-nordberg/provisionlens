import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { type Budget, maxOpenBudgets, type OriginalLine } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'

// The budget's structural rules [FR-BUD-1, FR-BUD-2, D: OQ-BUD-2, D: OQ-BUD-18], as pure functions over the ledger's
// accounts and categories, so the store session can enforce them for every client and the editor can explain them.

/** The account types a line can be on [FR-BUD-2]. */
export const budgetableTypes: readonly AcctTypeStr[] = ['INCOME', 'EXPENSE', 'ASSET', 'LIABILITY']

type Tree = { accounts: readonly Pick<Account, 'id' | 'parentCtgId'>[]; categories: readonly AccountCategory[] }
type Target = Pick<BudgetLine, 'acctId' | 'acctCtgId'>

/** The categories above a line's account or category, nearest first (roots included). */
export function ancestorsOf(target: Target, tree: Tree): string[] {
  const byId = new Map(tree.categories.map((c) => [c.id as string, c]))
  const start = target.acctId
    ? tree.accounts.find((a) => a.id === target.acctId)?.parentCtgId
    : byId.get(target.acctCtgId as string)?.parentCtgId
  const out: string[] = []
  for (let id: string | undefined = start; id !== undefined; id = byId.get(id)?.parentCtgId) out.push(id)
  return out
}

/**
 * The category-line rule [D: OQ-BUD-2]: a category with a line covers everything beneath it, so no account or category
 * beneath it can have a line of its own, and a category can't take a line while something beneath it has one. Returns
 * the conflicting line, or null.
 */
export function categoryLineConflict(target: Target, others: readonly BudgetLine[], tree: Tree): BudgetLine | null {
  const above = new Set(ancestorsOf(target, tree))
  for (const other of others) {
    if (other.acctCtgId && above.has(other.acctCtgId)) return other
    if (target.acctCtgId && ancestorsOf(other, tree).includes(target.acctCtgId)) return other
  }
  return null
}

/**
 * Where an account's actuals land [D: OQ-BUD-2, FR-BUD-16]: on its own lines, else on the nearest category above it
 * with a line. Null when nothing covers it: the account is unbudgeted.
 */
export function lineTargetFor(
  acctId: string,
  lines: readonly BudgetLine[],
  tree: Tree,
): { acctId: string } | { acctCtgId: string } | null {
  if (lines.some((l) => l.acctId === acctId)) return { acctId }
  const withLines = new Set(lines.flatMap((l) => (l.acctCtgId ? [l.acctCtgId as string] : [])))
  const covering = ancestorsOf({ acctId: acctId as never }, tree).find((id) => withLines.has(id))
  return covering ? { acctCtgId: covering } : null
}

/** Why a budget can't take this status, or null [D: OQ-BUD-18]. */
export function statusProblem(budget: Pick<Budget, 'id' | 'status'>, all: readonly Budget[]): string | null {
  const others = all.filter((b) => b.id !== budget.id)
  if (budget.status === 'closed') return null
  if (others.filter((b) => b.status !== 'closed').length >= maxOpenBudgets) {
    return `At most ${maxOpenBudgets} budgets can be open at once: this year’s, next year’s and the year after’s. Close an older one first.`
  }
  if (budget.status === 'active' && others.some((b) => b.status === 'active')) {
    return 'Only one budget can be active: this year’s. Close the other first.'
  }
  return null
}

/** Whether a role offers the loan-payment pattern [FR-ROLE-2, D: OQ-BUD-11]. */
export function offersLoanPayment(role: string): boolean {
  return roleCatalog[role as RoleId]?.budget.loanPayment ?? false
}

/** The patch that makes a draft budget active, keeping its lines as the original version [FR-BUD-15]. */
export function activationPatch(
  budget: Budget,
  lines: readonly BudgetLine[],
): { id: string; status: 'active'; original?: OriginalLine[] } {
  if (budget.original) return { id: budget.id, status: 'active' }
  const original = lines.map(({ origId: _o, bdgtId: _b, ...body }) => body as OriginalLine)
  return { id: budget.id, status: 'active', original }
}
