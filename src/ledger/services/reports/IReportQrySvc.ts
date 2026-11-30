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

/** How often a vendor appears in a range [RPT-LED-10]. */
export interface VendorActivity {
  vndrId: string
  count: number
  /** The latest posted date. */
  lastDate: string
}

/** A balance check with the register's balance at the end of its date (by transaction date, as registers order). */
export interface AssertionStatus {
  asrtId: string
  acctId: string
  date: string
  /** The statement's balance, cents. */
  stated: number
  /** The register's balance, cents, in the account's normal direction. */
  balance: number
}

export interface IReportQrySvc {
  /** Totals per account for each range, in request order. Accounts with no entries in a range are left out. */
  rangeTotals(ranges: DateRange[], options?: RangeTotalsOptions): Promise<RangeTotal[]>

  /** Live transactions matching the filter, oldest first by posted date. */
  filterTransactions(filter: TransactionFilter): Promise<Transaction[]>

  /**
   * Money moved between asset accounts in each range [RPT-LED-14]: the debits of transactions whose entries are all
   * in asset accounts (a transfer from checking to savings, say), in cents.
   */
  assetTransfers(ranges: DateRange[]): Promise<number[]>

  /** Each account's first posted date (an entry against Net Worth on it is an opening balance) [RPT-LED-17]. */
  accountFirstDates(): Promise<{ acctId: string; date: string }[]>

  /** Each vendor's number of transactions and latest date in a range. */
  vendorActivity(range: DateRange): Promise<VendorActivity[]>

  /** Every live balance check with the register's balance at its date [RPT-LED-18]. */
  assertionStatuses(): Promise<AssertionStatus[]>
}
