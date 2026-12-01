// Importing a household YAML into the .plens file's plan [FR-MIG-2, FR-STO-9]. People come across as they are
// (Primary and Spouse became Person 1 and Person 2 in schema migration 4). Each of the plan's accounts is linked to
// a ledger account of the matching role, chosen by the user or created; each expense line is linked to an expense
// account with a planning-group role, matched by name or created. Starting balances stay as entered, so the plan's
// results are the same as the YAML file's (NFR-TEST-8). One-time expenses stay expense lines until goals exist (P9,
// FR-GOAL-40).

import { convertToGoals } from '../engine/goals/convert.ts'
import type { AccountCategory } from '../ledger/accountCategories/AccountCategory.ts'
import { genAcctCtgId } from '../ledger/accountCategories/AcctCtgId.ts'
import { acctCtgRootId } from '../ledger/accountCategories/AcctCtgRoot.ts'
import type { Account } from '../ledger/accounts/Account.ts'
import { genAcctId } from '../ledger/accounts/AcctId.ts'
import type { RoleId } from '../ledger/roles/catalog.ts'
import type { AccountT, ExpenseItemT, HouseholdFile } from './model.ts'

/** The ledger role for one of the plan's accounts. */
export function planAccountRole(a: AccountT): RoleId {
  switch (a.type) {
    case 'traditional_ira':
      return 'traditional-ira'
    case 'roth_ira':
      return 'roth-ira'
    case 'traditional_401k':
      return 'traditional-employer-plan'
    case 'roth_401k':
      return 'roth-employer-plan'
    case 'inherited_ira':
      return a.flavor === 'roth' ? 'inherited-roth-ira' : 'inherited-traditional-ira'
    case 'hsa':
      return 'hsa'
    case 'taxable':
      return 'taxable-brokerage'
    case 'cash':
      return 'savings'
    case 'education_529':
      return 'plan-529'
  }
}

/** Ledger roles that can stand for a plan account (cash may be checking, savings or a money market). */
export function compatibleRoles(a: AccountT): RoleId[] {
  return a.type === 'cash' ? ['savings', 'checking', 'money-market'] : [planAccountRole(a)]
}

/** The expense role for one of the plan's expense lines, by its deduction, its kind, or its words. */
export function expenseRole(item: ExpenseItemT, discretionary: boolean): RoleId {
  if (item.deductible === 'charity') return 'charitable-giving'
  if (item.deductible === 'medical' || item.indexing === 'medical') return 'medical-out-of-pocket'
  if (discretionary) return 'discretionary'
  const l = item.label.toLowerCase()
  if (/\b(roof|repair|kitchen|maintenance|remodel)/.test(l)) return 'home-maintenance'
  if (/\b(utilit|electric|water|power)/.test(l)) return 'utilities'
  if (/\binsurance\b/.test(l)) return 'home-insurance'
  return 'essential-living'
}

export type ImportLedger = { accounts: readonly Account[]; categories: readonly AccountCategory[] }

/** Suggested ledger account for each plan account: the first unused one with a compatible role and the same owner. */
export function suggestMatches(file: HouseholdFile, scenarioIndex: number, ledger: ImportLedger): (string | null)[] {
  const used = new Set<string>()
  return file.scenarios[scenarioIndex]!.accounts.map((a) => {
    const owner = 'owner' in a ? a.owner : a.beneficiary
    const roles = compatibleRoles(a)
    const pick =
      ledger.accounts.find(
        (x) =>
          !used.has(x.id) &&
          roles.includes(x.role as RoleId) &&
          ((x.roleAttrs as Record<string, unknown>)?.owner ?? owner) === owner,
      ) ?? ledger.accounts.find((x) => !used.has(x.id) && roles.includes(x.role as RoleId))
    if (pick) used.add(pick.id)
    return pick?.id ?? null
  })
}

export type Command = { entity: string; method: string; input: Record<string, unknown> }

export type PlanImport = {
  /** The plan with every account and expense line linked to a ledger account. */
  plan: HouseholdFile
  /** Ledger creates for the categories and accounts that didn't exist, in order. */
  commands: Command[]
  created: { accounts: number; categories: number }
}

const typeLabel: Record<AccountT['type'], string> = {
  traditional_ira: 'Traditional IRA',
  roth_ira: 'Roth IRA',
  traditional_401k: 'Traditional 401(k)',
  roth_401k: 'Roth 401(k)',
  inherited_ira: 'Inherited IRA',
  hsa: 'HSA',
  taxable: 'Brokerage',
  cash: 'Savings',
  education_529: '529 plan',
}

/**
 * The import: `choices[i]` is the ledger account for scenario accounts[i] (null to create one). The same choices
 * apply to every scenario whose account list has the same length and types; other scenarios get their own matches.
 * New accounts go in "Imported plan" categories; expense lines are matched by name to expense accounts, else created.
 * One-time expenses and a planned home sale become goals first.
 */
export function buildPlanImport(file: HouseholdFile, ledger: ImportLedger, choices: (string | null)[]): PlanImport {
  const commands: Command[] = []
  const created = { accounts: 0, categories: 0 }
  const accounts = [...ledger.accounts]
  const categories = [...ledger.categories]
  const category = (acctType: 'ASSET' | 'EXPENSE', name: string) => {
    const root = acctCtgRootId[acctType]
    const found = categories.find((c) => c.parentCtgId === root && c.name === name)
    if (found) return found.id as string
    const id = genAcctCtgId()
    commands.push({
      entity: 'accountCategories',
      method: 'createAccountCategory',
      input: { id, parentCtgId: root, acctType, name },
    })
    categories.push({ id, parentCtgId: root, acctType, name } as unknown as AccountCategory)
    created.categories++
    return id as string
  }
  const unique = (parent: string, name: string) => {
    const taken = new Set(accounts.filter((a) => a.parentCtgId === parent).map((a) => a.name as string))
    let n = name.slice(0, 50)
    for (let k = 2; taken.has(n); k++) n = `${name.slice(0, 45)} (${k})`
    return n
  }
  const createAccount = (
    acctType: 'ASSET' | 'EXPENSE',
    ctgName: string,
    name: string,
    role: RoleId,
    roleAttrs: object,
  ) => {
    const parentCtgId = category(acctType, ctgName)
    const id = genAcctId()
    const input = { id, parentCtgId, acctType, name: unique(parentCtgId, name), role, roleAttrs }
    commands.push({ entity: 'accounts', method: 'createAccount', input })
    accounts.push(input as unknown as Account)
    created.accounts++
    return id as string
  }
  const ownerOf = (a: AccountT) => ('owner' in a ? a.owner : a.beneficiary)
  const attrsFor = (a: AccountT): Record<string, unknown> => {
    const owner = ownerOf(a)
    if (a.type === 'inherited_ira') {
      return {
        owner,
        decedentBirthDate: a.decedentBirthDate,
        decedentDeathDate: a.decedentDeathDate,
        beneficiaryClass: a.beneficiaryClass,
      }
    }
    // Brokerage and cash accounts may be joint; retirement accounts belong to one person.
    return owner === 'joint' && a.type !== 'taxable' && a.type !== 'cash' ? {} : { owner }
  }
  const first = file.scenarios[0]
  const sameShape = (s: HouseholdFile['scenarios'][number]) =>
    first !== undefined &&
    s.accounts.length === first.accounts.length &&
    s.accounts.every((a, i) => a.type === first.accounts[i]!.type)

  const linkedByName = new Map<string, string>()
  const linkExpense = (item: ExpenseItemT, discretionary: boolean): string => {
    const key = item.label.trim().toLowerCase()
    const known = linkedByName.get(key)
    if (known) return known
    const role = expenseRole(item, discretionary)
    const match = accounts.find((a) => a.acctType === 'EXPENSE' && (a.name as string).toLowerCase() === key)
    const id = match?.id ?? createAccount('EXPENSE', 'Imported plan', item.label, role, {})
    linkedByName.set(key, id)
    return id
  }

  // ssmodel's one-time expenses and home sale plan come in as goals [FR-GOAL-40, D: OQ-BLD-32].
  const scenarios = file.scenarios.map((s0, si) => {
    const s = convertToGoals(s0).scenario
    const picks = si === 0 || sameShape(s) ? choices : suggestMatches(file, si, { accounts, categories })
    const createdFor = new Map<number, string>()
    const linked = s.accounts.map((a, i) => {
      let id = picks[i] ?? null
      if (!id) {
        id =
          createdFor.get(i) ??
          createAccount('ASSET', 'Imported plan', a.label ?? typeLabel[a.type], planAccountRole(a), attrsFor(a))
        createdFor.set(i, id)
        if (si === 0) choices[i] = id // later scenarios of the same shape reuse it
      }
      return { ...a, ledgerAcctId: id }
    })
    const items = s.expenses.items.map((e) => ({ ...e, ledgerAcctId: linkExpense(e, false) }))
    const discretionary = s.expenses.discretionary.map((e) => ({ ...e, ledgerAcctId: linkExpense(e, true) }))
    return {
      ...s,
      ledgerAccounts: 'linked' as const,
      accounts: linked,
      expenses: { ...s.expenses, items, discretionary },
    }
  })
  return { plan: { ...file, scenarios } as HouseholdFile, commands, created }
}
