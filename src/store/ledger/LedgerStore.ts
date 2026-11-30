import { AccountCategoryTeeSvc } from '@/ledger/services/accountCategories/AccountCategoryTeeSvc.ts'
import { AccountTeeSvc } from '@/ledger/services/accounts/AccountTeeSvc.ts'
import { BalanceAssertionTeeSvc } from '@/ledger/services/balanceAssertions/BalanceAssertionTeeSvc.ts'
import { BudgetLineTeeSvc, BudgetTeeSvc } from '@/ledger/services/budgets/BudgetTeeSvc.ts'
import { OriginTeeSvc } from '@/ledger/services/origins/OriginTeeSvc.ts'
import type { SvcBundle } from '@/ledger/services/SvcBundle.ts'
import { TransactionTeeSvc } from '@/ledger/services/transactions/TransactionTeeSvc.ts'
import { VendorTeeSvc } from '@/ledger/services/vendors/VendorTeeSvc.ts'
import type { ActionLog } from '@/store/actionLog/ActionLog.ts'
import { exclusiveAsyncTransaction } from '@/store/driver/DbDriver.ts'
import type { MaterializedStore } from '@/store/materialized/MaterializedStore.ts'

/**
 * The live, queryable facade over one open .checquery file: an ActionLog (durable, encrypted, append-only) plus
 * a MaterializedStore (in-memory current-state cache), combined so that every write goes to both and every read
 * comes from the store -- see documentation/ledger-store.md.
 *
 * Each entity's cmdSvcs are ordered [actionLog, materializedStore]: ActionLog.appendAction mints the HLC (and
 * ActnId) for the write, and that stamped event must reach MaterializedStore's insert, not the other way round.
 * If the log write succeeds and the store write then throws, that's surfaced as an ordinary rejected promise --
 * per documentation/functional-spec.md §14 there is no rollback for a failed tee, only an error.
 */
export class LedgerStore {
  readonly svcs: SvcBundle
  readonly actionLog: ActionLog
  readonly materializedStore: MaterializedStore

  constructor(actionLog: ActionLog, materializedStore: MaterializedStore) {
    this.actionLog = actionLog
    this.materializedStore = materializedStore
    this.svcs = {
      accounts: new AccountTeeSvc(materializedStore.qrySvcs.accounts, [
        actionLog.cmdSvcs.accounts,
        materializedStore.cmdSvcs.accounts,
      ]),
      accountCategories: new AccountCategoryTeeSvc(materializedStore.qrySvcs.accountCategories, [
        actionLog.cmdSvcs.accountCategories,
        materializedStore.cmdSvcs.accountCategories,
      ]),
      vendors: new VendorTeeSvc(materializedStore.qrySvcs.vendors, [
        actionLog.cmdSvcs.vendors,
        materializedStore.cmdSvcs.vendors,
      ]),
      transactions: new TransactionTeeSvc(materializedStore.qrySvcs.transactions, [
        actionLog.cmdSvcs.transactions,
        materializedStore.cmdSvcs.transactions,
      ]),
      balanceAssertions: new BalanceAssertionTeeSvc(materializedStore.qrySvcs.balanceAssertions, [
        actionLog.cmdSvcs.balanceAssertions,
        materializedStore.cmdSvcs.balanceAssertions,
      ]),
      origins: new OriginTeeSvc(materializedStore.qrySvcs.origins, [
        actionLog.cmdSvcs.origins,
        materializedStore.cmdSvcs.origins,
      ]),
      budgets: new BudgetTeeSvc(materializedStore.qrySvcs.budgets, [
        actionLog.cmdSvcs.budgets,
        materializedStore.cmdSvcs.budgets,
      ]),
      budgetLines: new BudgetLineTeeSvc(materializedStore.qrySvcs.budgetLines, [
        actionLog.cmdSvcs.budgetLines,
        materializedStore.cmdSvcs.budgetLines,
      ]),
      reports: materializedStore.qrySvcs.reports,
    }
  }

  /**
   * Runs `fn` so that its writes land in both the log and the materialized store, or in neither: if it throws, both
   * roll back. Only safe when nothing else writes meanwhile (the session runs it in its write queue).
   */
  atomically<T>(fn: () => Promise<T>): Promise<T> {
    return exclusiveAsyncTransaction(this.actionLog.driver, () =>
      exclusiveAsyncTransaction(this.materializedStore.driver, fn),
    )
  }

  /**
   * Builds a LedgerStore whose MaterializedStore has been hydrated by replaying the given ActionLog into it
   * first. This is how every LedgerStore over a real (possibly non-empty) file must be constructed -- the
   * plain constructor alone leaves the store empty regardless of what's already in the log. Replay goes
   * straight through materializedStore.cmdSvcs, not this.svcs, so replayed actions are never re-appended to
   * the log.
   */
  static async open(actionLog: ActionLog, materializedStore: MaterializedStore): Promise<LedgerStore> {
    await actionLog.replayInto(materializedStore.cmdSvcs)
    return new LedgerStore(actionLog, materializedStore)
  }
}
