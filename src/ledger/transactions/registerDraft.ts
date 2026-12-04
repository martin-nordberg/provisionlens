import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { Transaction } from '@/ledger/transactions/Transaction.ts'

// A transaction as entered in one account's register, and back [FR-LED-3], as Checquery's register did it: the
// register's own account is the first line, read-only, and balances itself against the other lines; each other
// line has an account and either a debit or a credit (never both, never negative). With one other line it's a
// simple transaction; with more, a split. The entries are double-entry and always in balance.

/** One of the other lines: an account and a debit or a credit, in cents (the other one zero). */
export interface EntryLine {
  acctId: string
  debit: number
  credit: number
}

export interface EntryDraft {
  acctId: string
  debit: number
  credit: number
}

/** The other lines of an existing transaction, seen from `acctId`'s register. */
export function linesOf(txn: Pick<Transaction, 'entries'>, acctId: string): EntryLine[] {
  return txn.entries
    .filter((e) => e.acctId !== acctId)
    .map((e) => ({ acctId: e.acctId as string, debit: e.debit, credit: e.credit }))
}

/** The register account's own line: whatever balances the other lines (Checquery's balancedEntries). */
export function ownLine(lines: readonly Pick<EntryLine, 'debit' | 'credit'>[]): { debit: number; credit: number } {
  let net = 0
  for (const l of lines) net += l.debit - l.credit
  return { debit: Math.max(0, -net), credit: Math.max(0, net) }
}

/** Why the lines can't be saved, or null if they can. Lines with no account and no amount are ignored. */
export function linesProblem(lines: readonly EntryLine[], acctId: string): string | null {
  const used = lines.filter((l) => l.acctId || l.debit || l.credit)
  if (used.some((l) => l.debit < 0 || l.credit < 0)) return 'Amounts can’t be negative; use the other column.'
  if (used.some((l) => l.debit && l.credit)) return 'A line has a debit or a credit, not both.'
  if (used.some((l) => !l.acctId)) return 'Choose an account for every line.'
  if (used.length === 0) return 'Choose an account and enter an amount.'
  if (used.some((l) => !l.debit && !l.credit)) return 'Enter an amount on every line.'
  const ids = used.map((l) => l.acctId)
  if (ids.includes(acctId)) return 'A line can’t be this register’s own account.'
  if (new Set(ids).size !== ids.length) return 'An account is on more than one line.'
  const own = ownLine(used)
  if (own.debit === 0 && own.credit === 0) return 'The lines add up to zero.'
  return null
}

/** The double-entry entries: the register account's balancing entry, then one per line. */
export function entriesFor(acctId: string, lines: readonly EntryLine[]): EntryDraft[] {
  const used = lines.filter((l) => l.debit || l.credit)
  return [{ acctId, ...ownLine(used) }, ...used.map((l) => ({ acctId: l.acctId, debit: l.debit, credit: l.credit }))]
}

/**
 * Placeholders for a line's debit and credit, by the register's own account type (Checquery's
 * entryAmountPlaceholders): what an amount on that side of a line means for this register. A line's debit balances
 * a credit to the register's account, and a credit a debit.
 */
export function lineAmountPlaceholders(acctType: AcctTypeStr): { debit: string; credit: string } {
  switch (acctType) {
    case 'ASSET':
      return { debit: 'Expense', credit: 'Income' }
    case 'LIABILITY':
      return { debit: 'Purchase', credit: 'Payment' }
    case 'INCOME':
      return { debit: 'Income', credit: 'Refund' }
    case 'EXPENSE':
      return { debit: 'Refund', credit: 'Expense' }
    case 'EQUITY':
      return { debit: 'Debit', credit: 'Credit' }
  }
}
