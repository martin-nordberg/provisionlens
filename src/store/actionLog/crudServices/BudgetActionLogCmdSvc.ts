import type { BudgetCreationEvent, BudgetDeletionEvent, BudgetPatchEvent } from '@/ledger/budget/Budget.ts'
import type {
  BudgetLineCreationEvent,
  BudgetLineDeletionEvent,
  BudgetLinePatchEvent,
} from '@/ledger/budget/BudgetLine.ts'
import type { IBudgetCmdSvc, IBudgetLineCmdSvc } from '@/ledger/services/budgets/IBudgetSvc.ts'
import type { ActionLog } from '@/store/actionLog/ActionLog.ts'

export class BudgetActionLogCmdSvc implements IBudgetCmdSvc {
  private readonly log: ActionLog

  constructor(log: ActionLog) {
    this.log = log
  }

  createBudget(e: BudgetCreationEvent): Promise<BudgetCreationEvent | null> {
    return this.log.appendAction('create-budget', e)
  }

  patchBudget(e: BudgetPatchEvent): Promise<BudgetPatchEvent | null> {
    return this.log.appendAction('update-budget', e)
  }

  deleteBudget(e: BudgetDeletionEvent): Promise<BudgetDeletionEvent | null> {
    return this.log.appendAction('delete-budget', e)
  }
}

export class BudgetLineActionLogCmdSvc implements IBudgetLineCmdSvc {
  private readonly log: ActionLog

  constructor(log: ActionLog) {
    this.log = log
  }

  createBudgetLine(e: BudgetLineCreationEvent): Promise<BudgetLineCreationEvent | null> {
    return this.log.appendAction('create-budget-line', e)
  }

  patchBudgetLine(e: BudgetLinePatchEvent): Promise<BudgetLinePatchEvent | null> {
    return this.log.appendAction('update-budget-line', e)
  }

  deleteBudgetLine(e: BudgetLineDeletionEvent): Promise<BudgetLineDeletionEvent | null> {
    return this.log.appendAction('delete-budget-line', e)
  }
}
