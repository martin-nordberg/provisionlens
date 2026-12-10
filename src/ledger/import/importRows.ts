import { type Paycheck, paycheckEntries } from '@/ledger/paychecks/paycheck.ts'

// Imported transactions, whatever the format (CSV, OFX) [FR-IMP-1, FR-IMP-2, FR-IMP-4]: one row per bank line,
// duplicate detection against what's already in the account, and the transactions to create.

/** One transaction from a bank file. */
export interface ImportRow {
  /** Where it is in the file, for messages. */
  line: number
  /** The bank's date, the transaction's date when it's entered [FR-IMP-4, D: OQ-LED-10]. */
  date: string
  description: string
  /** Check number. */
  code: string
  /** Signed cents from the household's side: positive is money in (a deposit, a card payment), negative money out. */
  amount: number
  /** The bank's own id for the transaction (OFX FITID), when the file has one. */
  fitId?: string
}

/** A transaction already in the account, as duplicate detection sees it. */
export interface ExistingLine {
  txnId: string
  date: string
  /** The check number or reference code. */
  code: string
  /** Signed cents, same sign convention as ImportRow. */
  amount: number
  description: string
  fitId?: string
}

/** A transaction in the account as duplicate detection sees it, its amount signed from the account's side. */
export function existingLine(
  txn: {
    id: string
    date: string
    code: string
    description: string
    importId?: string | undefined
    entries: readonly { acctId: string; debit: number; credit: number }[]
  },
  acctId: string,
): ExistingLine {
  return {
    txnId: txn.id,
    date: txn.date,
    code: txn.code,
    amount: txn.entries.filter((e) => e.acctId === acctId).reduce((s, e) => s + e.debit - e.credit, 0),
    description: txn.description,
    ...(txn.importId ? { fitId: txn.importId } : {}),
  }
}

const DAY = 86_400_000
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  )

/** How long a check may take to clear and still match the one entered by its number [FR-IMP-2]. */
export const CHECK_MATCH_DAYS = 90

/**
 * Possible duplicates [FR-IMP-2]: by the bank's id where both have one; then a check whose number and amount match an
 * entered transaction's within 90 days (a check can take weeks to clear); otherwise the same amount within three
 * days, preferring a description in common. Each existing transaction matches at most one row. Possible duplicates
 * are shown for the user to confirm, never dropped silently.
 */
export function findDuplicates(
  rows: readonly ImportRow[],
  existing: readonly ExistingLine[],
): Map<number, ExistingLine> {
  const out = new Map<number, ExistingLine>()
  const used = new Set<string>()
  for (const row of rows) {
    if (!row.fitId) continue
    const match = existing.find((e) => e.fitId === row.fitId && !used.has(e.txnId))
    if (match) {
      out.set(row.line, match)
      used.add(match.txnId)
    }
  }
  for (const row of rows) {
    if (out.has(row.line) || !row.code) continue
    const match = existing
      .filter((e) => !used.has(e.txnId) && e.code === row.code && e.amount === row.amount && !(row.fitId && e.fitId))
      .map((e) => ({ e, gap: days(e.date, row.date) }))
      .filter((c) => c.gap <= CHECK_MATCH_DAYS)
      .sort((a, b) => a.gap - b.gap)[0]
    if (match) {
      out.set(row.line, match.e)
      used.add(match.e.txnId)
    }
  }
  for (const row of rows) {
    if (out.has(row.line)) continue
    const rowWords = words(row.description)
    const candidates = existing
      .filter((e) => !used.has(e.txnId) && e.amount === row.amount && !(row.fitId && e.fitId))
      .map((e) => ({
        e,
        gap: days(e.date, row.date),
        shared: [...words(e.description)].filter((w) => rowWords.has(w)).length,
      }))
      .filter((c) => c.gap <= 3)
      .sort((a, b) => b.shared - a.shared || a.gap - b.gap)
    const best = candidates[0]
    if (best) {
      out.set(row.line, best.e)
      used.add(best.e.txnId)
    }
  }
  return out
}

/**
 * The patch that moves a matched transaction to the bank's date (a check written before it cleared), or null when
 * the dates agree [FR-IMP-2, D: OQ-LED-10]. The balance on the statement's date then agrees with the statement.
 */
export function dateMove(row: ImportRow, duplicate: ExistingLine): { id: string; date: string } | null {
  return row.date === duplicate.date ? null : { id: duplicate.txnId, date: row.date }
}

/** How one row is to be entered. */
export type RowPlan =
  | { kind: 'transfer'; counterAcctId: string; needsReview: boolean; vndrId?: string | undefined }
  | { kind: 'paycheck'; wagesAcctId: string; paycheck: Paycheck }
  | { kind: 'skip' }

/** The createTransaction input for a row, or null when it's skipped. */
export function importTransaction(
  row: ImportRow,
  acctId: string,
  plan: RowPlan,
  id: string,
): Record<string, unknown> | null {
  if (plan.kind === 'skip') return null
  const base = {
    id,
    // The bank's date, so a statement's balance assertion passes [FR-IMP-4, D: OQ-LED-10].
    date: row.date,
    description: row.description,
    code: row.code,
    ...(row.fitId ? { importId: row.fitId } : {}),
  }
  if (plan.kind === 'paycheck') {
    return { ...base, needsReview: false, entries: paycheckEntries(plan.wagesAcctId, plan.paycheck) }
  }
  const cents = Math.abs(row.amount)
  const into = row.amount > 0
  return {
    ...base,
    ...(plan.vndrId ? { vndrId: plan.vndrId } : {}),
    needsReview: plan.needsReview,
    entries: [
      { acctId, debit: into ? cents : 0, credit: into ? 0 : cents },
      { acctId: plan.counterAcctId, debit: into ? 0 : cents, credit: into ? cents : 0 },
    ],
  }
}
