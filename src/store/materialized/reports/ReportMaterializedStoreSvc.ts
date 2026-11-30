import { acctIdNetWorth } from '@/ledger/accounts/NetWorthAccount.ts'
import type {
  DateRange,
  IReportQrySvc,
  RangeTotal,
  RangeTotalsOptions,
  TransactionFilter,
} from '@/ledger/services/reports/IReportQrySvc.ts'
import type { Transaction } from '@/ledger/transactions/Transaction.ts'
import type { DbDriver, SqlValue } from '@/store/driver/DbDriver.ts'
import {
  type EntryRow,
  rowToTransaction,
  type TransactionRow,
} from '@/store/materialized/crudServices/TransactionMaterializedStoreSvc.ts'

// The reports' queries over the materialized store [FR-RPT-1, NFR-RPT-1]: one grouped pass over the entries per
// report, so a report over ten years of a household's transactions stays fast.

const DEFAULT_LIMIT = 10_000

export class ReportMaterializedStoreSvc implements IReportQrySvc {
  private readonly db: DbDriver

  constructor(db: DbDriver) {
    this.db = db
  }

  async rangeTotals(ranges: DateRange[], options: RangeTotalsOptions = {}): Promise<RangeTotal[]> {
    if (ranges.length === 0) return []
    const values = ranges.map(() => '(?, ?, ?)').join(', ')
    const params: SqlValue[] = ranges.flatMap((r, i) => [i, r.start || '0000-01-01', r.end])
    const vendor = options.byVendor ? 't.vndr_id' : 'NULL'
    const adjustment = options.splitAdjustments
      ? `EXISTS (SELECT 1 FROM entries n WHERE n.transaction_id = t.id AND n.acct_id = '${acctIdNetWorth}')`
      : '0'
    const rows = this.db.all(
      `WITH r(col, s, e) AS (VALUES ${values})
       SELECT r.col AS col, en.acct_id AS acct_id, ${vendor} AS vndr_id, ${adjustment} AS adjustment,
              SUM(en.debit_cents) AS debit_cents, SUM(en.credit_cents) AS credit_cents
       FROM r
       JOIN transactions t ON t.post_date >= r.s AND t.post_date <= r.e AND t.is_deleted = 0
       JOIN entries en ON en.transaction_id = t.id
       GROUP BY 1, 2, 3, 4
       ORDER BY 1`,
      params,
    ) as {
      col: number
      acct_id: string
      vndr_id: string | null
      adjustment: number
      debit_cents: number
      credit_cents: number
    }[]
    return rows.map((row) => ({
      col: row.col,
      acctId: row.acct_id,
      vndrId: row.vndr_id,
      adjustment: row.adjustment === 1,
      debit: row.debit_cents,
      credit: row.credit_cents,
    }))
  }

  async filterTransactions(filter: TransactionFilter): Promise<Transaction[]> {
    const where = ['t.is_deleted = 0']
    const params: SqlValue[] = []
    if (filter.start) {
      where.push('t.post_date >= ?')
      params.push(filter.start)
    }
    if (filter.end) {
      where.push('t.post_date <= ?')
      params.push(filter.end)
    }
    if (filter.acctIds) {
      if (filter.acctIds.length === 0) return []
      where.push(
        `EXISTS (SELECT 1 FROM entries e WHERE e.transaction_id = t.id AND e.acct_id IN (${filter.acctIds
          .map(() => '?')
          .join(', ')}))`,
      )
      params.push(...filter.acctIds)
    }
    if (filter.vndrId === 'none') where.push('t.vndr_id IS NULL')
    else if (filter.vndrId) {
      where.push('t.vndr_id = ?')
      params.push(filter.vndrId)
    }
    if (filter.minCents !== undefined || filter.maxCents !== undefined) {
      const min = filter.minCents ?? 0
      const max = filter.maxCents ?? Number.MAX_SAFE_INTEGER
      where.push(
        `EXISTS (SELECT 1 FROM entries e WHERE e.transaction_id = t.id
                 AND ((e.debit_cents > 0 AND e.debit_cents BETWEEN ? AND ?)
                   OR (e.credit_cents > 0 AND e.credit_cents BETWEEN ? AND ?)))`,
      )
      params.push(min, max, min, max)
    }
    const text = filter.text?.trim()
    if (text) {
      const pattern = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
      where.push(
        `(t.description LIKE ? ESCAPE '\\' OR t.code LIKE ? ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM vendors v WHERE v.id = t.vndr_id AND v.name LIKE ? ESCAPE '\\'))`,
      )
      params.push(pattern, pattern, pattern)
    }
    if (filter.needsReview !== undefined) where.push(filter.needsReview ? 't.needs_review = 1' : 't.needs_review = 0')
    if (filter.cleared === 'cleared') where.push('t.cleared_date IS NOT NULL')
    else if (filter.cleared === 'uncleared') where.push('t.cleared_date IS NULL')

    const matched = `SELECT t.* FROM transactions t WHERE ${where.join(' AND ')}
                     ORDER BY t.post_date, t.rowid LIMIT ${Math.max(1, Math.floor(filter.limit ?? DEFAULT_LIMIT))}`
    const rows = this.db.all(matched, params) as TransactionRow[]
    if (rows.length === 0) return []
    // All the matched transactions' entries in one pass, rather than a query per transaction.
    const entries = this.db.all(
      `WITH m AS (${matched})
       SELECT e.transaction_id AS transaction_id, e.acct_id, e.debit_cents, e.credit_cents
       FROM entries e JOIN m ON m.id = e.transaction_id
       ORDER BY e.transaction_id, e.ordinal`,
      params,
    ) as (EntryRow & { transaction_id: string })[]
    const byTxn = new Map<string, EntryRow[]>()
    for (const e of entries) {
      const list = byTxn.get(e.transaction_id)
      if (list) list.push(e)
      else byTxn.set(e.transaction_id, [e])
    }
    return rows.map((row) => rowToTransaction(row, byTxn.get(row.id) ?? []))
  }
}
