import type { AcctId } from '@/ledger/accounts/AcctId.ts'
import type { DescriptionStr } from '@/ledger/core/Description.ts'
import type { IsoDate } from '@/ledger/core/IsoDate.ts'
import type { OrigId } from '@/ledger/origins/OrigId.ts'
import type { ITransactionSvc } from '@/ledger/services/transactions/ITransactionSvc.ts'
import type { AccountBalance } from '@/ledger/transactions/AccountBalance.ts'
import type { Entry, EntryToWrite } from '@/ledger/transactions/Entry.ts'
import type {
  Transaction,
  TransactionCreationEvent,
  TransactionDeletionEvent,
  TransactionPatchEvent,
} from '@/ledger/transactions/Transaction.ts'
import type { TxnId } from '@/ledger/transactions/TxnId.ts'
import type { VndrId } from '@/ledger/vendors/VndrId.ts'
import type { DbDriver, SqlValue } from '@/store/driver/DbDriver.ts'

export type TransactionRow = {
  id: string
  orig_id: string
  date: string
  code: string
  vndr_id: string | null
  description: string
  needs_review: number
  import_id: string | null
}

export type EntryRow = {
  acct_id: string
  debit_cents: number
  credit_cents: number
}

function rowToEntry(row: EntryRow): Entry {
  return {
    acctId: row.acct_id as AcctId,
    debit: row.debit_cents,
    credit: row.credit_cents,
  } as Entry
}

export function rowToTransaction(row: TransactionRow, entryRows: EntryRow[]): Transaction {
  return {
    id: row.id as TxnId,
    origId: row.orig_id as OrigId,
    date: row.date as IsoDate,
    code: row.code,
    vndrId: row.vndr_id !== null ? (row.vndr_id as VndrId) : undefined,
    description: row.description as DescriptionStr,
    needsReview: row.needs_review === 1,
    ...(row.import_id !== null ? { importId: row.import_id } : {}),
    entries: entryRows.map(rowToEntry),
  } as Transaction
}

/** The materialized-store half of the Transaction entity -- see documentation/materialized-store.md §4.3.
 * Entries have no domain ID of their own and are always fully replaced on a patch that touches them, so they
 * live in their own table keyed only by transaction_id + ordinal (display order). */
export class TransactionMaterializedStoreSvc implements ITransactionSvc {
  private readonly db: DbDriver

  constructor(db: DbDriver) {
    this.db = db
  }

  private insertEntries(transactionId: TxnId, entries: readonly EntryToWrite[]): void {
    entries.forEach((entry, ordinal) => {
      this.db.run(
        `INSERT INTO entries (transaction_id, ordinal, acct_id, debit_cents, credit_cents)
                 VALUES (?, ?, ?, ?, ?)`,
        [transactionId, ordinal, entry.acctId, entry.debit, entry.credit],
      )
    })
  }

  async createTransaction(transactionCreation: TransactionCreationEvent): Promise<TransactionCreationEvent | null> {
    // Creating a deleted id restores it (the undo of a delete); creating a live id is an error.
    const { changes } = this.db.run(
      `INSERT INTO transactions (id, orig_id, date, code, vndr_id, description, needs_review, import_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET orig_id = excluded.orig_id, date = excluded.date, code = excluded.code, vndr_id = excluded.vndr_id, description = excluded.description, needs_review = excluded.needs_review, import_id = excluded.import_id, is_deleted = 0 WHERE transactions.is_deleted = 1`,
      [
        transactionCreation.id,
        transactionCreation.origId,
        transactionCreation.date,
        transactionCreation.code,
        transactionCreation.vndrId ?? null,
        transactionCreation.description,
        transactionCreation.needsReview ? 1 : 0,
        transactionCreation.importId ?? null,
      ],
    )
    if (changes === 0) throw new Error(`createTransaction: id ${transactionCreation.id} already exists`)
    // A restored transaction gets its entries back as given.
    this.db.run(`DELETE FROM entries WHERE transaction_id = ?`, [transactionCreation.id])
    this.insertEntries(transactionCreation.id, transactionCreation.entries)
    return transactionCreation
  }

  async patchTransaction(transactionPatch: TransactionPatchEvent): Promise<TransactionPatchEvent | null> {
    const sets: string[] = ['orig_id = ?']
    const params: SqlValue[] = [transactionPatch.origId]

    if (transactionPatch.date !== undefined) {
      sets.push('date = ?')
      params.push(transactionPatch.date)
    }
    if (transactionPatch.code !== undefined) {
      sets.push('code = ?')
      params.push(transactionPatch.code)
    }
    if (transactionPatch.vndrId !== undefined) {
      sets.push('vndr_id = ?')
      params.push(transactionPatch.vndrId)
    }
    if (transactionPatch.description !== undefined) {
      sets.push('description = ?')
      params.push(transactionPatch.description)
    }
    if (transactionPatch.needsReview !== undefined) {
      sets.push('needs_review = ?')
      params.push(transactionPatch.needsReview ? 1 : 0)
    }
    params.push(transactionPatch.id)

    const { changes } = this.db.run(`UPDATE transactions SET ${sets.join(', ')} WHERE id = ?`, params)
    if (changes === 0) {
      throw new Error(`patchTransaction: no transaction with id ${transactionPatch.id}`)
    }

    if (transactionPatch.entries !== undefined) {
      this.db.run(`DELETE FROM entries WHERE transaction_id = ?`, [transactionPatch.id])
      this.insertEntries(transactionPatch.id, transactionPatch.entries)
    }

    return transactionPatch
  }

  async deleteTransaction(transactionDeletion: TransactionDeletionEvent): Promise<TransactionDeletionEvent | null> {
    const { changes } = this.db.run(`UPDATE transactions SET is_deleted = 1, orig_id = ? WHERE id = ?`, [
      transactionDeletion.origId,
      transactionDeletion.id,
    ])
    if (changes === 0) {
      throw new Error(`deleteTransaction: no transaction with id ${transactionDeletion.id}`)
    }
    return transactionDeletion
  }

  private hydrate(row: TransactionRow): Transaction {
    const entryRows = this.db.all(
      `SELECT acct_id, debit_cents, credit_cents FROM entries WHERE transaction_id = ? ORDER BY ordinal`,
      [row.id],
    ) as EntryRow[]
    return rowToTransaction(row, entryRows)
  }

  /** Many transactions' entries in one query, rather than one query each [NFR-RPT-1]. */
  private hydrateAll(rows: readonly TransactionRow[]): Transaction[] {
    if (rows.length === 0) return []
    if (rows.length === 1) return [this.hydrate(rows[0]!)]
    const entries = this.db.all(
      `SELECT transaction_id, acct_id, debit_cents, credit_cents FROM entries
       WHERE transaction_id IN (SELECT value FROM json_each(?))
       ORDER BY transaction_id, ordinal`,
      [JSON.stringify(rows.map((r) => r.id))],
    ) as (EntryRow & { transaction_id: string })[]
    const byTxn = new Map<string, EntryRow[]>()
    for (const e of entries) {
      const list = byTxn.get(e.transaction_id)
      if (list) list.push(e)
      else byTxn.set(e.transaction_id, [e])
    }
    return rows.map((row) => rowToTransaction(row, byTxn.get(row.id) ?? []))
  }

  async findTransactionById(transactionId: TxnId): Promise<Transaction | null> {
    const row = this.db.get(`SELECT * FROM transactions WHERE id = ?`, [transactionId]) as TransactionRow | null
    if (!row) return null
    return this.hydrate(row)
  }

  async countTransactionsAll(): Promise<number> {
    const row = this.db.get(`SELECT COUNT(*) as n FROM transactions WHERE is_deleted = 0`) as { n: number }
    return row.n
  }

  async countImportedTransactions(): Promise<number> {
    const row = this.db.get(
      `SELECT COUNT(*) as n FROM transactions WHERE is_deleted = 0 AND import_id IS NOT NULL`,
    ) as { n: number }
    return row.n
  }

  /** Every non-deleted transaction with an entry against this account, ordered oldest-first by date, then
   *  rowid as an insertion-order tie-break (the transactions table has no explicit insert-order column, but
   *  as an ordinary SQLite table it has an implicit rowid that increases with insertion). The register's "last
   *  entered" tie-break (buildRegisterLineItems.ts) only comes out right if same-date rows arrive in entry order. */
  async findTransactionsByAccount(accountId: AcctId): Promise<Transaction[]> {
    const rows = this.db.all(
      `SELECT * FROM transactions t
             WHERE t.is_deleted = 0
               AND EXISTS (SELECT 1 FROM entries e WHERE e.transaction_id = t.id AND e.acct_id = ?)
             ORDER BY t.date, t.rowid`,
      [accountId],
    ) as TransactionRow[]
    return this.hydrateAll(rows)
  }

  /** The most recent non-deleted transaction with an entry against this account whose vndr_id matches. */
  async findLatestTransactionForVendorAndAccount(vndrId: VndrId, accountId: AcctId): Promise<Transaction | null> {
    const row = this.db.get(
      `SELECT * FROM transactions t
             WHERE t.is_deleted = 0
               AND t.vndr_id = ?
               AND EXISTS (SELECT 1 FROM entries e WHERE e.transaction_id = t.id AND e.acct_id = ?)
             ORDER BY t.date DESC, t.rowid DESC
             LIMIT 1`,
      [vndrId, accountId],
    ) as TransactionRow | null
    return row ? this.hydrate(row) : null
  }

  /** Net debit/credit totals per account, summed over every live entry whose transaction's date is on
   *  or before asOfDate. Grouped by account only -- no join out to accounts for acct_type/name, so this
   *  stays a reusable low-level primitive; see materialized-store.md §9 and buildBalanceSheet.ts for how
   *  callers turn this into a report. */
  async findAccountBalancesAsOf(asOfDate: IsoDate): Promise<AccountBalance[]> {
    const rows = this.db.all(
      `SELECT e.acct_id AS acct_id,
                    COALESCE(SUM(e.debit_cents), 0) AS debit_cents,
                    COALESCE(SUM(e.credit_cents), 0) AS credit_cents
             FROM entries e
             JOIN transactions t ON t.id = e.transaction_id
             WHERE t.is_deleted = 0 AND t.date <= ?
             GROUP BY e.acct_id`,
      [asOfDate],
    ) as { acct_id: string; debit_cents: number; credit_cents: number }[]
    return rows.map((row) => ({
      acctId: row.acct_id as AcctId,
      debit: row.debit_cents,
      credit: row.credit_cents,
    }))
  }

  /** Net debit/credit totals per account, summed over every live entry whose transaction's date falls
   *  within [startDate, endDate] inclusive -- same shape as findAccountBalancesAsOf, just bounded on both
   *  ends instead of one. Backs the Income Statement Summary. */
  async findAccountBalancesForPeriod(startDate: IsoDate, endDate: IsoDate): Promise<AccountBalance[]> {
    const rows = this.db.all(
      `SELECT e.acct_id AS acct_id,
                    COALESCE(SUM(e.debit_cents), 0) AS debit_cents,
                    COALESCE(SUM(e.credit_cents), 0) AS credit_cents
             FROM entries e
             JOIN transactions t ON t.id = e.transaction_id
             WHERE t.is_deleted = 0 AND t.date >= ? AND t.date <= ?
             GROUP BY e.acct_id`,
      [startDate, endDate],
    ) as { acct_id: string; debit_cents: number; credit_cents: number }[]
    return rows.map((row) => ({
      acctId: row.acct_id as AcctId,
      debit: row.debit_cents,
      credit: row.credit_cents,
    }))
  }

  /** Every non-deleted transaction whose date falls within [startDate, endDate] inclusive, oldest
   *  first (date, then rowid tie-break, same convention as findTransactionsByAccount). Backs the
   *  Income Statement Details view -- unscoped by which accounts a transaction touches. */
  async findTransactionsForPeriod(startDate: IsoDate, endDate: IsoDate): Promise<Transaction[]> {
    const rows = this.db.all(
      `SELECT * FROM transactions t
             WHERE t.is_deleted = 0 AND t.date >= ? AND t.date <= ?
             ORDER BY t.date, t.rowid`,
      [startDate, endDate],
    ) as TransactionRow[]
    return this.hydrateAll(rows)
  }

  /** See ITransactionQrySvc.searchTransactions [FR-UI-26]. */
  async searchTransactions(text: string, cents: number | null, limit: number): Promise<Transaction[]> {
    const pattern = `%${text.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const hasText = text.trim().length > 0
    const rows = this.db.all(
      `SELECT * FROM transactions t
       WHERE t.is_deleted = 0 AND (
         (? AND (t.description LIKE ? ESCAPE '\\' OR t.code LIKE ? ESCAPE '\\'
                 OR EXISTS (SELECT 1 FROM vendors v WHERE v.id = t.vndr_id AND v.name LIKE ? ESCAPE '\\')))
         OR (? IS NOT NULL AND EXISTS (SELECT 1 FROM entries e WHERE e.transaction_id = t.id
                                       AND (e.debit_cents = ? OR e.credit_cents = ?)))
       )
       ORDER BY t.date DESC, t.rowid DESC
       LIMIT ?`,
      [hasText ? 1 : 0, pattern, pattern, pattern, cents, cents, cents, limit],
    ) as TransactionRow[]
    return this.hydrateAll(rows)
  }
}
