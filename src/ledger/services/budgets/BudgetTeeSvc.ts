import type { BdgtId } from '@/ledger/budget/BdgtId.ts'
import type { BdlnId } from '@/ledger/budget/BdlnId.ts'
import type { Budget, BudgetCreationEvent, BudgetDeletionEvent, BudgetPatchEvent } from '@/ledger/budget/Budget.ts'
import type {
  BudgetLine,
  BudgetLineCreationEvent,
  BudgetLineDeletionEvent,
  BudgetLinePatchEvent,
} from '@/ledger/budget/BudgetLine.ts'
import type {
  IBudgetCmdSvc,
  IBudgetLineCmdSvc,
  IBudgetLineQrySvc,
  IBudgetLineSvc,
  IBudgetQrySvc,
  IBudgetSvc,
} from '@/ledger/services/budgets/IBudgetSvc.ts'

/** Runs a command through each command service in turn (the action log, then the materialized store). */
async function tee<E, S>(svcs: S[], event: E, run: (svc: S, e: E) => Promise<E | null>): Promise<E | null> {
  let result: E | null = event
  for (const svc of svcs) result = result ? await run(svc, result) : null
  return result
}

export class BudgetTeeSvc implements IBudgetSvc {
  private readonly qrySvc: IBudgetQrySvc
  private readonly cmdSvcs: IBudgetCmdSvc[]

  constructor(qrySvc: IBudgetQrySvc, cmdSvcs: IBudgetCmdSvc[]) {
    this.qrySvc = qrySvc
    this.cmdSvcs = cmdSvcs
  }

  createBudget(e: BudgetCreationEvent): Promise<BudgetCreationEvent | null> {
    return tee(this.cmdSvcs, e, (s, x) => s.createBudget(x))
  }

  patchBudget(e: BudgetPatchEvent): Promise<BudgetPatchEvent | null> {
    return tee(this.cmdSvcs, e, (s, x) => s.patchBudget(x))
  }

  deleteBudget(e: BudgetDeletionEvent): Promise<BudgetDeletionEvent | null> {
    return tee(this.cmdSvcs, e, (s, x) => s.deleteBudget(x))
  }

  findBudgetById(id: BdgtId): Promise<Budget | null> {
    return this.qrySvc.findBudgetById(id)
  }

  findBudgetsAll(): Promise<Budget[]> {
    return this.qrySvc.findBudgetsAll()
  }
}

export class BudgetLineTeeSvc implements IBudgetLineSvc {
  private readonly qrySvc: IBudgetLineQrySvc
  private readonly cmdSvcs: IBudgetLineCmdSvc[]

  constructor(qrySvc: IBudgetLineQrySvc, cmdSvcs: IBudgetLineCmdSvc[]) {
    this.qrySvc = qrySvc
    this.cmdSvcs = cmdSvcs
  }

  createBudgetLine(e: BudgetLineCreationEvent): Promise<BudgetLineCreationEvent | null> {
    return tee(this.cmdSvcs, e, (s, x) => s.createBudgetLine(x))
  }

  patchBudgetLine(e: BudgetLinePatchEvent): Promise<BudgetLinePatchEvent | null> {
    return tee(this.cmdSvcs, e, (s, x) => s.patchBudgetLine(x))
  }

  deleteBudgetLine(e: BudgetLineDeletionEvent): Promise<BudgetLineDeletionEvent | null> {
    return tee(this.cmdSvcs, e, (s, x) => s.deleteBudgetLine(x))
  }

  findBudgetLineById(id: BdlnId): Promise<BudgetLine | null> {
    return this.qrySvc.findBudgetLineById(id)
  }

  findBudgetLinesByBudget(id: BdgtId): Promise<BudgetLine[]> {
    return this.qrySvc.findBudgetLinesByBudget(id)
  }

  findBudgetLinesAll(): Promise<BudgetLine[]> {
    return this.qrySvc.findBudgetLinesAll()
  }
}
