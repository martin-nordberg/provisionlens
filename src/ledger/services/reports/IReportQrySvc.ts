import type { Transaction } from '@/ledger/transactions/Transaction.ts'

// The ledger reports' queries [FR-RPT-1, NFR-RPT-1]. Reports ask the store for totals already grouped by account
// (and optionally vendor) over date ranges, then build their rows in TypeScript (src/ledger/reports), so no report
// moves every transaction across the worker boundary. Reports use the posted date, as the statements always have.

/** An inclusive range of posted dates. An empty start means from the beginning (a balance as of `end`). */
export interface DateRange {
  start: string
  end: string
}

/** Debit and credit totals for one account in one range (and one vendor, when asked). Cents. */
export interface RangeTotal {
  /** The range's index in the request. */
  col: number
  acctId: string
  /** Only when grouped by vendor; null for transactions without one. */
  vndrId: string | null
  /** Only when adjustments are split out: whether the transaction has an entry against Net Worth (an opening
   *  balance or a revaluation, rather than money moving). */
  adjustment: boolean
  debit: number
  credit: number
}

export interface RangeTotalsOptions {
  byVendor?: boolean
  splitAdjustments?: boolean
}

/** Which transactions a filtered register or search shows [RPT-LED-11, FR-RPT-3]. Every field narrows. */
export interface TransactionFilter {
  start?: string
  end?: string
  /** Transactions with an entry in any of these accounts. */
  acctIds?: string[]
  /** A vendor's id, or 'none' for transactions without a vendor. */
  vndrId?: string
  /** Transactions with an entry of at least / at most this many cents. */
  minCents?: number
  maxCents?: number
  /** In the description, the check number or the vendor's name, ignoring case. */
  text?: string
  needsReview?: boolean
  cleared?: 'cleared' | 'uncleared'
  /** At most this many, oldest first (default 10,000). */
  limit?: number
}

export interface IReportQrySvc {
  /** Totals per account for each range, in request order. Accounts with no entries in a range are left out. */
  rangeTotals(ranges: DateRange[], options?: RangeTotalsOptions): Promise<RangeTotal[]>

  /** Live transactions matching the filter, oldest first by posted date. */
  filterTransactions(filter: TransactionFilter): Promise<Transaction[]>
}
