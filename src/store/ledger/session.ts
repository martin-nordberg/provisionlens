import type { z } from 'zod'
import {
  accountCategoryCreationEventSchema,
  accountCategoryDeletionEventSchema,
  accountCategoryPatchEventSchema,
} from '@/ledger/accountCategories/AccountCategory.ts'
import {
  accountCreationEventSchema,
  accountDeletionEventSchema,
  accountPatchEventSchema,
} from '@/ledger/accounts/Account.ts'
import {
  balanceAssertionCreationEventSchema,
  balanceAssertionDeletionEventSchema,
  balanceAssertionPatchEventSchema,
} from '@/ledger/balanceAssertions/BalanceAssertion.ts'
import { budgetCreationEventSchema, budgetDeletionEventSchema, budgetPatchEventSchema } from '@/ledger/budget/Budget.ts'
import {
  budgetLineCreationEventSchema,
  budgetLineDeletionEventSchema,
  budgetLinePatchEventSchema,
} from '@/ledger/budget/BudgetLine.ts'
import type { OrigId } from '@/ledger/origins/OrigId.ts'
import { attrsForRole } from '@/ledger/roles/attributes.ts'
import { genericRole, type RoleId } from '@/ledger/roles/catalog.ts'
import type { SvcBundle } from '@/ledger/services/SvcBundle.ts'
import {
  transactionCreationEventSchema,
  transactionDeletionEventSchema,
  transactionPatchEventSchema,
} from '@/ledger/transactions/Transaction.ts'
import {
  vendorCreationEventSchema,
  vendorDeletionEventSchema,
  vendorPatchEventSchema,
} from '@/ledger/vendors/Vendor.ts'
import type { LedgerStore } from '@/store/ledger/LedgerStore.ts'
import { checkLedgerRules, LedgerRuleError } from '@/store/ledger/ledgerRules.ts'

// One open ledger behind the store worker's protocol [NFR-ARCH-8]. Commands are validated with the domain's Zod
// schemas, stamped with the session's origin [FR-LED-4], and run one at a time; each committed command produces a
// change notification. Queries run immediately against the materialized store. No driver or worker code here, so
// it is tested under bun.

export type Entity = keyof SvcBundle

/** One committed change, sent to every listener after the command's action is in the log. */
export interface Change {
  /** A ledger entity, or the planning document (FR-STO-8). */
  entity: Entity | 'plan'
  op: 'create' | 'patch' | 'delete'
  id: string
}

/** The commands the UI may send, with the schema that validates each event. Origins are managed by the session. */
const commandSchemas = {
  'accounts.createAccount': accountCreationEventSchema,
  'accounts.patchAccount': accountPatchEventSchema,
  'accounts.deleteAccount': accountDeletionEventSchema,
  'accountCategories.createAccountCategory': accountCategoryCreationEventSchema,
  'accountCategories.patchAccountCategory': accountCategoryPatchEventSchema,
  'accountCategories.deleteAccountCategory': accountCategoryDeletionEventSchema,
  'vendors.createVendor': vendorCreationEventSchema,
  'vendors.patchVendor': vendorPatchEventSchema,
  'vendors.deleteVendor': vendorDeletionEventSchema,
  'transactions.createTransaction': transactionCreationEventSchema,
  'transactions.patchTransaction': transactionPatchEventSchema,
  'transactions.deleteTransaction': transactionDeletionEventSchema,
  'balanceAssertions.createBalanceAssertion': balanceAssertionCreationEventSchema,
  'balanceAssertions.patchBalanceAssertion': balanceAssertionPatchEventSchema,
  'balanceAssertions.deleteBalanceAssertion': balanceAssertionDeletionEventSchema,
  'budgets.createBudget': budgetCreationEventSchema,
  'budgets.patchBudget': budgetPatchEventSchema,
  'budgets.deleteBudget': budgetDeletionEventSchema,
  'budgetLines.createBudgetLine': budgetLineCreationEventSchema,
  'budgetLines.patchBudgetLine': budgetLinePatchEventSchema,
  'budgetLines.deleteBudgetLine': budgetLineDeletionEventSchema,
} as const satisfies Record<string, z.ZodType>

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** Every command's input, keyed `entity.method`: the schema's input type without `origId` and `hlc`. */
export type CommandInputs = {
  [K in keyof typeof commandSchemas]: DistributiveOmit<z.input<(typeof commandSchemas)[K]>, 'origId' | 'hlc'>
}

const entities: readonly Entity[] = [
  'accounts',
  'accountCategories',
  'vendors',
  'transactions',
  'balanceAssertions',
  'origins',
  'budgets',
  'budgetLines',
  'reports',
]

/** A request the session refuses: an unknown method, a command sent as a query, or an event that fails its schema. */
export class InvalidRequestError extends Error {}

type Method = (...args: unknown[]) => Promise<unknown>

/** A command sent to a read-only session (a second tab, FR-STO-4). */
export class ReadOnlyError extends Error {}

export class LedgerSession {
  readonly store: LedgerStore
  /** The session's origin; null for a read-only session, which refuses every command. */
  readonly origId: OrigId | null
  private readonly onChange: (change: Change) => void
  private writes: Promise<unknown> = Promise.resolve()

  constructor(store: LedgerStore, origId: OrigId | null, onChange: (change: Change) => void) {
    this.store = store
    this.origId = origId
    this.onChange = onChange
  }

  private method(entity: string, method: string): Method {
    if (!entities.includes(entity as Entity)) throw new InvalidRequestError(`Unknown entity: ${entity}`)
    const svc = this.store.svcs[entity as Entity] as unknown as Record<string, unknown>
    const fn = svc[method]
    if (typeof fn !== 'function' || method === 'constructor') {
      throw new InvalidRequestError(`Unknown method: ${entity}.${method}`)
    }
    return (fn as Method).bind(svc)
  }

  /** Runs a read-only service method. */
  query(entity: string, method: string, args: unknown[]): Promise<unknown> {
    if (/^(create|patch|delete)/.test(method)) {
      return Promise.reject(new InvalidRequestError(`${entity}.${method} is a command, not a query`))
    }
    try {
      return this.method(entity, method)(...args)
    } catch (err) {
      return Promise.reject(err)
    }
  }

  /** Runs `fn` in the write queue, so no command interleaves with it (file-level operations, e.g. encryption). */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (this.origId === null) return Promise.reject(new ReadOnlyError('This file is open read-only.'))
    const result = this.writes.then(fn, fn)
    this.writes = result.catch(() => undefined)
    return result
  }

  /** Validates a command's input and checks it against the ledger rules, returning the event to run. */
  private async validate(entity: string, method: string, input: unknown): Promise<Record<string, unknown>> {
    if (this.origId === null) throw new ReadOnlyError('This file is open for editing in another tab or window.')
    const schema = (commandSchemas as Record<string, z.ZodType>)[`${entity}.${method}`]
    if (!schema) throw new InvalidRequestError(`Unknown command: ${entity}.${method}`)
    const prepared = await this.withRoleDefaults(`${entity}.${method}`, input as Record<string, unknown>)
    const parsed = schema.safeParse({ ...prepared, origId: this.origId })
    if (!parsed.success) {
      throw new InvalidRequestError(`${entity}.${method}: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
    }
    try {
      await checkLedgerRules(this.store, `${entity}.${method}`, parsed.data as Record<string, unknown>)
    } catch (err) {
      if (err instanceof LedgerRuleError) throw new InvalidRequestError(err.message)
      throw err
    }
    return parsed.data as Record<string, unknown>
  }

  private async execute(entity: string, method: string, event: Record<string, unknown>): Promise<unknown> {
    const result = await this.method(entity, method)(event)
    const op = method.startsWith('create') ? 'create' : method.startsWith('patch') ? 'patch' : 'delete'
    this.onChange({ entity: entity as Entity, op, id: event.id as string })
    return result
  }

  /** Validates, stamps and runs one command after any in-flight one finishes, then reports the change. */
  command(entity: string, method: string, input: unknown): Promise<unknown> {
    const run = async () => this.execute(entity, method, await this.validate(entity, method, input))
    const result = this.writes.then(run, run)
    this.writes = result.catch(() => undefined)
    return result
  }

  /**
   * Runs several creates as a unit (an import, FR-IMP-5, FR-MIG-3): each is validated against the state the earlier
   * ones leave, so a batch can create categories, then accounts in them, then vendors. Patches may follow, for
   * attributes that refer to accounts created after (a sample's paycheck template, P15.7). If any is refused, nothing
   * is written (the log and the materialized store roll back together) and the refusal names it by position
   * (`Item 3: …`). Change notifications go out only once the whole batch is in.
   */
  commandBatch(commands: readonly { entity: string; method: string; input: unknown }[]): Promise<unknown[]> {
    const run = async () => {
      if (commands.some((c) => !c.method.startsWith('create') && !c.method.startsWith('patch'))) {
        throw new InvalidRequestError('Only creates and patches can be batched.')
      }
      const changes: Change[] = []
      const results = await this.store.atomically(async () => {
        const out: unknown[] = []
        for (const [i, { entity, method, input }] of commands.entries()) {
          let event: Record<string, unknown>
          try {
            event = await this.validate(entity, method, input)
          } catch (err) {
            if (err instanceof InvalidRequestError) throw new InvalidRequestError(`Item ${i + 1}: ${err.message}`)
            throw err
          }
          out.push(await this.method(entity, method)(event))
          changes.push({
            entity: entity as Entity,
            op: method.startsWith('create') ? 'create' : 'patch',
            id: event.id as string,
          })
        }
        return out
      })
      for (const change of changes) this.onChange(change)
      return results
    }
    const result = this.writes.then(run, run)
    this.writes = result.catch(() => undefined)
    return result
  }

  /**
   * Makes roles explicit in the change log: a new account takes its category's default role (the nearest one up
   * the tree) or its type's generic role [FR-ROLE-1, FR-ROLE-6]; a role change without attributes keeps only the
   * attributes the new role defines [FR-ROLE-9].
   */
  private async withRoleDefaults(command: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (typeof input !== 'object' || input === null) return input
    if (command === 'accounts.createAccount' && input.role === undefined) {
      const categories = await this.store.svcs.accountCategories.findAccountCategoriesAll()
      let role: RoleId | undefined
      for (let p = input.parentCtgId as string | undefined; p !== undefined && role === undefined; ) {
        const category = categories.find((c) => c.id === p)
        role = category?.defaultRole
        p = category?.parentCtgId
      }
      const generic = genericRole[input.acctType as keyof typeof genericRole] as RoleId | undefined
      return { ...input, role: role ?? generic }
    }
    if (command === 'accounts.patchAccount' && typeof input.role === 'string' && input.roleAttrs === undefined) {
      const current = await this.store.svcs.accounts.findAccountById(input.id as never)
      return { ...input, roleAttrs: attrsForRole(input.role as RoleId, current?.roleAttrs ?? {}) }
    }
    return input
  }
}
