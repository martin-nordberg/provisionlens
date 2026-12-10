import type { BdgtId } from '@/ledger/budget/BdgtId.ts'
import type { BdlnId } from '@/ledger/budget/BdlnId.ts'
import type { Budget, BudgetCreationEvent, BudgetDeletionEvent, BudgetPatchEvent } from '@/ledger/budget/Budget.ts'
import type {
  BudgetLine,
  BudgetLineCreationEvent,
  BudgetLineDeletionEvent,
  BudgetLinePatchEvent,
} from '@/ledger/budget/BudgetLine.ts'
import type { IBudgetLineSvc, IBudgetSvc } from '@/ledger/services/budgets/IBudgetSvc.ts'
import type { DbDriver, SqlValue } from '@/store/driver/DbDriver.ts'

// The materialized-store half of budgets and budget lines [FR-BUD-5]. A budget's settings beyond its year, status and
// description (the original snapshot, profiles, cash-flow settings) are kept as one JSON column; a line's pattern too.

type BudgetRow = { id: string; orig_id: string; year: number; status: string; description: string; extra: string }

const extraKeys = ['original', 'profiles', 'cashAcctIds', 'cashFloor'] as const

function rowToBudget(row: BudgetRow): Budget {
  return {
    id: row.id,
    origId: row.orig_id,
    year: row.year,
    status: row.status,
    description: row.description,
    ...(JSON.parse(row.extra) as object),
  } as Budget
}

function extraOf(e: Partial<Record<(typeof extraKeys)[number], unknown>>): Record<string, unknown> {
  return Object.fromEntries(extraKeys.filter((k) => e[k] !== undefined).map((k) => [k, e[k]]))
}

export class BudgetMaterializedStoreSvc implements IBudgetSvc {
  private readonly db: DbDriver

  constructor(db: DbDriver) {
    this.db = db
  }

  async createBudget(e: BudgetCreationEvent): Promise<BudgetCreationEvent | null> {
    // Creating a deleted id restores it (the undo of a delete); creating a live id is an error.
    const { changes } = this.db.run(
      `INSERT INTO budgets (id, orig_id, year, status, description, extra) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET orig_id = excluded.orig_id, year = excluded.year, status = excluded.status,
         description = excluded.description, extra = excluded.extra, is_deleted = 0 WHERE budgets.is_deleted = 1`,
      [e.id, e.origId, e.year, e.status, e.description, JSON.stringify(extraOf(e))],
    )
    if (changes === 0) throw new Error(`createBudget: id ${e.id} already exists`)
    return e
  }

  async patchBudget(e: BudgetPatchEvent): Promise<BudgetPatchEvent | null> {
    const row = this.db.get<BudgetRow>(`SELECT * FROM budgets WHERE id = ?`, [e.id])
    if (!row) throw new Error(`patchBudget: no budget with id ${e.id}`)
    const extra = { ...(JSON.parse(row.extra) as object), ...extraOf(e) }
    this.db.run(`UPDATE budgets SET orig_id = ?, status = ?, description = ?, extra = ? WHERE id = ?`, [
      e.origId,
      e.status ?? row.status,
      e.description ?? row.description,
      JSON.stringify(extra),
      e.id,
    ])
    return e
  }

  async deleteBudget(e: BudgetDeletionEvent): Promise<BudgetDeletionEvent | null> {
    const { changes } = this.db.run(`UPDATE budgets SET is_deleted = 1, orig_id = ? WHERE id = ?`, [e.origId, e.id])
    if (changes === 0) throw new Error(`deleteBudget: no budget with id ${e.id}`)
    return e
  }

  async findBudgetById(id: BdgtId): Promise<Budget | null> {
    const row = this.db.get<BudgetRow>(`SELECT * FROM budgets WHERE id = ? AND is_deleted = 0`, [id])
    return row ? rowToBudget(row) : null
  }

  async findBudgetsAll(): Promise<Budget[]> {
    return this.db.all<BudgetRow>(`SELECT * FROM budgets WHERE is_deleted = 0 ORDER BY year`).map(rowToBudget)
  }
}

type LineRow = {
  id: string
  orig_id: string
  bdgt_id: string
  acct_id: string | null
  acct_ctg_id: string | null
  vndr_id: string | null
  description: string
  pattern: string
  rollover: number | null
  earmark: number | null
  goal_id: string | null
}

function rowToLine(row: LineRow): BudgetLine {
  return {
    id: row.id,
    origId: row.orig_id,
    bdgtId: row.bdgt_id,
    ...(row.acct_id !== null ? { acctId: row.acct_id } : {}),
    ...(row.acct_ctg_id !== null ? { acctCtgId: row.acct_ctg_id } : {}),
    ...(row.vndr_id !== null ? { vndrId: row.vndr_id } : {}),
    description: row.description,
    pattern: JSON.parse(row.pattern),
    ...(row.rollover !== null ? { rollover: row.rollover === 1 } : {}),
    ...(row.earmark !== null ? { earmark: row.earmark === 1 } : {}),
    ...(row.goal_id !== null ? { goalId: row.goal_id } : {}),
  } as BudgetLine
}

const flag = (b: boolean | undefined) => (b === undefined ? null : b ? 1 : 0)

export class BudgetLineMaterializedStoreSvc implements IBudgetLineSvc {
  private readonly db: DbDriver

  constructor(db: DbDriver) {
    this.db = db
  }

  async createBudgetLine(e: BudgetLineCreationEvent): Promise<BudgetLineCreationEvent | null> {
    const values: SqlValue[] = [
      e.origId,
      e.bdgtId,
      e.acctId ?? null,
      e.acctCtgId ?? null,
      e.vndrId ?? null,
      e.description,
      JSON.stringify(e.pattern),
      flag(e.rollover),
      flag(e.earmark),
      e.goalId ?? null,
    ]
    const { changes } = this.db.run(
      `INSERT INTO budget_lines (id, orig_id, bdgt_id, acct_id, acct_ctg_id, vndr_id, description, pattern, rollover, earmark, goal_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET orig_id = excluded.orig_id, bdgt_id = excluded.bdgt_id, acct_id = excluded.acct_id,
         acct_ctg_id = excluded.acct_ctg_id, vndr_id = excluded.vndr_id, description = excluded.description,
         pattern = excluded.pattern, rollover = excluded.rollover, earmark = excluded.earmark, goal_id = excluded.goal_id,
         is_deleted = 0
       WHERE budget_lines.is_deleted = 1`,
      [e.id, ...values],
    )
    if (changes === 0) throw new Error(`createBudgetLine: id ${e.id} already exists`)
    return e
  }

  async patchBudgetLine(e: BudgetLinePatchEvent): Promise<BudgetLinePatchEvent | null> {
    const sets: string[] = ['orig_id = ?']
    const params: SqlValue[] = [e.origId]
    const set = (column: string, value: SqlValue) => {
      sets.push(`${column} = ?`)
      params.push(value)
    }
    if (e.acctId !== undefined) set('acct_id', e.acctId)
    if (e.acctCtgId !== undefined) set('acct_ctg_id', e.acctCtgId)
    if (e.vndrId !== undefined) set('vndr_id', e.vndrId)
    if (e.description !== undefined) set('description', e.description)
    if (e.pattern !== undefined) set('pattern', JSON.stringify(e.pattern))
    if (e.rollover !== undefined) set('rollover', flag(e.rollover))
    if (e.earmark !== undefined) set('earmark', flag(e.earmark))
    if (e.goalId !== undefined) set('goal_id', e.goalId)
    params.push(e.id)
    const { changes } = this.db.run(`UPDATE budget_lines SET ${sets.join(', ')} WHERE id = ?`, params)
    if (changes === 0) throw new Error(`patchBudgetLine: no line with id ${e.id}`)
    return e
  }

  async deleteBudgetLine(e: BudgetLineDeletionEvent): Promise<BudgetLineDeletionEvent | null> {
    const { changes } = this.db.run(`UPDATE budget_lines SET is_deleted = 1, orig_id = ? WHERE id = ?`, [
      e.origId,
      e.id,
    ])
    if (changes === 0) throw new Error(`deleteBudgetLine: no line with id ${e.id}`)
    return e
  }

  async findBudgetLineById(id: BdlnId): Promise<BudgetLine | null> {
    const row = this.db.get<LineRow>(`SELECT * FROM budget_lines WHERE id = ? AND is_deleted = 0`, [id])
    return row ? rowToLine(row) : null
  }

  async findBudgetLinesByBudget(id: BdgtId): Promise<BudgetLine[]> {
    return this.db
      .all<LineRow>(`SELECT * FROM budget_lines WHERE bdgt_id = ? AND is_deleted = 0 ORDER BY seq`, [id])
      .map(rowToLine)
  }

  async findBudgetLinesAll(): Promise<BudgetLine[]> {
    return this.db.all<LineRow>(`SELECT * FROM budget_lines WHERE is_deleted = 0 ORDER BY seq`).map(rowToLine)
  }
}
