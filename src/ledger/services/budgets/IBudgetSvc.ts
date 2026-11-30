import type { BdgtId } from '@/ledger/budget/BdgtId.ts'
import type { BdlnId } from '@/ledger/budget/BdlnId.ts'
import type { Budget, BudgetCreationEvent, BudgetDeletionEvent, BudgetPatchEvent } from '@/ledger/budget/Budget.ts'
import type {
  BudgetLine,
  BudgetLineCreationEvent,
  BudgetLineDeletionEvent,
  BudgetLinePatchEvent,
} from '@/ledger/budget/BudgetLine.ts'

// Budgets and their lines [FR-BUD-1, FR-BUD-5]: two change-log entities, each with the usual command and query halves.

export interface IBudgetCmdSvc {
  createBudget(budgetCreation: BudgetCreationEvent): Promise<BudgetCreationEvent | null>
  patchBudget(budgetPatch: BudgetPatchEvent): Promise<BudgetPatchEvent | null>
  deleteBudget(budgetDeletion: BudgetDeletionEvent): Promise<BudgetDeletionEvent | null>
}

export interface IBudgetQrySvc {
  findBudgetById(budgetId: BdgtId): Promise<Budget | null>
  /** Every live budget, by year. */
  findBudgetsAll(): Promise<Budget[]>
}

export interface IBudgetSvc extends IBudgetCmdSvc, IBudgetQrySvc {}

export interface IBudgetLineCmdSvc {
  createBudgetLine(lineCreation: BudgetLineCreationEvent): Promise<BudgetLineCreationEvent | null>
  patchBudgetLine(linePatch: BudgetLinePatchEvent): Promise<BudgetLinePatchEvent | null>
  deleteBudgetLine(lineDeletion: BudgetLineDeletionEvent): Promise<BudgetLineDeletionEvent | null>
}

export interface IBudgetLineQrySvc {
  findBudgetLineById(lineId: BdlnId): Promise<BudgetLine | null>
  /** A budget's live lines, in creation order. */
  findBudgetLinesByBudget(budgetId: BdgtId): Promise<BudgetLine[]>
  /** Every live line of every budget. */
  findBudgetLinesAll(): Promise<BudgetLine[]>
}

export interface IBudgetLineSvc extends IBudgetLineCmdSvc, IBudgetLineQrySvc {}
