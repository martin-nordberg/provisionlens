
# Future of Cleared Date

**Decision (2026-12-10): option 1, one date** (D: OQ-LED-10). Plan: P16 in `docs/provisionlens-plan.md`. Existing
transactions keep the later of their posted and cleared dates ("Migration" below).

Currently, ledger transactions have two dates: posted and cleared. However, the cleared date has not been used in 
the one and only plens file so far. There does not seem to be as much value as anticipated in having two dates.

## Options:
1. Remove cleared date and rename posted date to just date. Get rid of the warnings for uncleared items. 
   Dates will have to be entered or edited such that
   balance assertions work from bank statements even if a transaction clears well after it was originally entered.
2. Implement customary statement reconciliation including setting cleared date. This becomes semi-redundant
   with balance assertions.
3. Set cleared date when doing imports, but otherwise leave it alone. Do not generate warnings for non-cleared
   transactions if there is a balance assertion after their date.

## Task

Compare the pros and cons for these options. Add additional options worth considering, if any.
Identify the needed changes to user experience in each option.

## How the cleared date is used today

- **Import** puts the bank's date in the cleared date. The posted date gets the file's transaction date when it has one
  (OFX `DTUSER`, a CSV transaction-date column), otherwise the bank's date too [FR-IMP-4]. Duplicate matching compares
  both dates.
- **The register** orders and runs its balance by the transaction date: the cleared date when set, otherwise the
  posted date (`transactionDate()` in `Transaction.ts`).
- **Balance checks** (assertions, and the register's checkbox that confirms a balance) sum entries whose transaction
  date is on or before the check's date. Only here does a cleared date change a number.
- **Reports and budget actuals** (income statement, spending, budget vs. actual) use the posted date only.
- **The review queue** lists every transaction without a cleared date that's older than N days (45 by default), and
  Home's count includes them [RPT-LED-18]. **Transaction search** filters on cleared or not cleared, and its CSV export
  has a Cleared column [RPT-LED-11].
- **The transaction editor** has a Cleared field beside the date, which can't be before the date.

So in a file where nothing has a cleared date, the posted date already does everything. The only effect is noise: every
transaction older than 45 days shows in the review queue as not cleared.

## The options compared

### 1. One date: remove the cleared date

The transaction has a single **Date**. Balance checks, the register and reports all use it.

Pros:
- One date to enter and understand. The editor, the register and search lose a field, and the review queue loses its
  noisiest list.
- Reports and the register agree: a transaction's month is the same in both.
- Less code: no `transactionDate()`, no clamp, no cleared filter, and one date to match on import.

Cons:
- A balance check against a statement fails when something was entered before the statement date but cleared after
  it, such as a check written Dec 28 and cashed Jan 4. The fix is to move its date to the day it cleared, which then
  moves it to January in the reports too.
- Import has to choose one of the bank's two dates. The bank's date matches statements, so balance checks pass. The
  transaction date puts a card purchase in the month it was made. A few days' difference only matters at month and
  year ends.
- An outstanding check has no "not yet cleared" state, so it can't be told apart from a mistake until a balance check
  fails.
- Needs a ledger change-log migration that folds `clearedDate` into the date. It's trivial for the owner's file, which
  has none, but a file with imports would have to pick a rule (keep the posted date, or take the cleared date).

UX changes:
- Transaction editor: the Cleared field goes, and the date's tooltip says it's the date that matches the statement.
- Register: no change to look at, but it orders by the one date.
- Import: one date column. CSV mapping loses "transaction date", or keeps it with a choice of which date wins. The
  preview shows the one date.
- When an import matches a transaction already entered with a different date, offer to move it to the bank's date
  (or move it without asking and say so). That handles the uncashed check without manual re-dating. Today a possible
  duplicate is skipped and the existing transaction isn't touched, so this is new.
- Review queue: the "Not cleared after N days" section and its setting go, and Home's count drops them.
- Transaction search: the Cleared filter and the CSV export's Cleared column go.
- Help, tooltips and FR-IMP-4, RPT-LED-11 and RPT-LED-18 are updated.

### 2. Statement reconciliation

A **Reconcile** page per account: enter the statement's date and ending balance, tick off each transaction on the
statement (each gets that cleared date), and finish when the difference is zero, which also records a balance check.

Pros:
- Familiar from Quicken and other personal-finance apps, and it catches a missing or doubled transaction line by line.
- Outstanding checks and deposits in transit are explicit: what's left unticked.
- Keeps reports on the date the money was spent and the balance on the date the bank moved it.

Cons:
- Most work for the user: a step per account per month. Imports already bring the bank's dates, and a balance check
  already pins the total.
- Mostly redundant with balance checks plus import's duplicate matching. The owner hasn't missed it so far.
- Most work to build: a new page, a session state (started, finished, undo), and a rule for editing a transaction
  that's already reconciled.

UX changes:
- New Reconcile page, reached from each register: statement date and balance, the unticked transactions up to that
  date, a running difference, and Finish.
- The register shows a cleared or reconciled mark per row instead of a date column. The Cleared field in the editor
  becomes read-only, or a checkbox.
- Editing or deleting a reconciled transaction asks first.
- The review queue's "not cleared" list stays, but means "not on a reconciled statement."

### 3. Cleared date from imports only

Keep the field. Import sets it; nobody has to. The review queue lists an uncleared transaction only when no balance
check on its account is on or after its date.

Pros:
- Smallest change: the import code, the register and balance checks stay as they are.
- Imported transactions keep both dates, so an outstanding check balances on the statement date once its import
  clears it.
- The review queue's list becomes meaningful: a transaction no balance check has covered.

Cons:
- Two dates stay in the model, the editor and search for what's mostly a hidden import detail. Entering a transaction
  by hand still shows a field the owner doesn't use.
- A transaction entered by hand never clears today: import skips a possible duplicate and leaves the existing
  transaction as it is. The match has to write the bank's date to the existing transaction's cleared date, or the
  review list stays full of hand-entered items.
- "Covered by a balance check" depends on the check passing. Should a failing check still cover transactions? That
  needs a rule.

UX changes:
- Review queue: the list becomes "Not covered by a balance check" (per account, after its latest check), and its
  tooltip explains it.
- Transaction editor: Cleared moves under "More", or shows only when it's set.
- Import: a skipped duplicate sets the existing transaction's cleared date to the bank's date (new; the preview says so).

## More options

### 4. Covered by a balance check, with no stored cleared state

Like option 1 (one date), plus a status the app works out rather than stores: a transaction is **checked** when a
passing balance check on its account is on or after its date. The register shades or marks checked rows. The review
queue lists accounts with no check in N days, not individual transactions.

- Pros: one date and no data entry, and the register still shows what a statement has confirmed. It builds on the
  balance checks the owner already uses (the register's checkbox).
- Cons: the same outstanding-check problem as option 1, and a failing check leaves everything after the previous one
  unchecked, which doesn't say which transaction is wrong.
- UX: everything in option 1, plus a checked mark in the register and "Accounts not checked in N days" in the review
  queue in place of the transactions list.

### 5. Keep everything, hide it by default

No model change. The Cleared field and the search filter go behind "More", and the review queue's "not cleared" list
is off unless turned on in Settings.

- Pros: a day's work, nothing to migrate, and it can be undone later.
- Cons: keeps the concept and the code while removing its only visible use. It puts off the decision rather than
  making it.
- UX: a setting for the review list, and the editor's "More" section.

### 6. A cleared flag instead of a date

A per-transaction state (not cleared, cleared, reconciled, as in GnuCash) set by import or by a click in the register.
Balance checks use the transaction date.

- Pros: a single date, with outstanding items still visible. A click in the register is lighter than typing a date.
- Cons: without a date, a check that clears after the statement still fails that statement's balance check, so the
  flag adds bookkeeping without fixing the case the cleared date exists for.
- UX: a flag column in the register, a cleared filter in search, and the review queue's list as today.

## Recommendation

**Option 1, with import re-dating matched transactions** (the UX change listed under option 1).

- It removes a concept the owner doesn't use, and makes the register, balance checks and reports agree on one date.
- Its one real cost, a check entered before it clears, is handled at the moment the bank's data arrives.
- If outstanding checks turn out to be common, **option 4** adds the checked mark in the register on top of option 1
  without bringing a second date back.
- Before deciding, confirm the owner's file truly has no cleared dates (imports would have set them): a query on
  `cleared_date IS NOT NULL` in the materialized store answers that.

## Migration

Change-log payload migration `src/store/actionLog/migrations/0007_one_date.ts` (P16.1, done; the file is the reference,
the sketch below is the design), frozen like `0004_cents.ts`:
it doesn't import the live domain schemas. Rule: each transaction's date is the **later of its posted date and its
cleared date** (when set). The register and balance assertions already ordered and summed by the cleared date when
there was one, and the store clamped a cleared date up to the posted date, so the later date is exactly what they used.
Register order, balances and assertion statuses don't change. Reports and budget actuals, which used the posted date,
move for a transaction that cleared in a later month.

Updates are patches that may carry only one of the two dates, so the migration walks the log in HLC order and keeps
each live transaction's dates:

```ts
type Payload = Record<string, unknown>
type Dates = { postDate: string; clearedDate?: string }

/** The later of the two dates (ISO dates compare as text). */
const later = (d: Dates): string => (d.clearedDate && d.clearedDate > d.postDate ? d.clearedDate : d.postDate)

/**
 * One transaction action's payload with `date` in place of `postDate` and `clearedDate`, or null when it needs no
 * change. `state` holds each live transaction's dates so far; call it on the actions in HLC order.
 */
export function oneDatePayload(
  actionType: string,
  payload: Payload,
  state: Map<string, Dates>,
  where: string,
): Payload | null {
  const id = payload.id as string
  if (actionType === 'delete-transaction') {
    state.delete(id)
    return null
  }
  if (actionType !== 'create-transaction' && actionType !== 'update-transaction') return null
  const { postDate, clearedDate, ...rest } = payload
  if (postDate === undefined && clearedDate === undefined) {
    if (actionType === 'create-transaction' && typeof payload.date !== 'string') throw new Error(`${where}: no date`)
    return null // an update that doesn't touch the dates, or an action already migrated
  }
  if (actionType === 'create-transaction') {
    const dates: Dates = { postDate: (postDate ?? clearedDate) as string }
    if (typeof clearedDate === 'string') dates.clearedDate = clearedDate
    state.set(id, dates)
    return { ...rest, date: later(dates) }
  }
  const before = state.get(id)
  if (!before) throw new Error(`${where}: an update to a transaction the log hasn't created`)
  const after: Dates = { postDate: typeof postDate === 'string' ? postDate : before.postDate }
  // null clears the cleared date; undefined keeps it.
  const cleared = clearedDate === undefined ? before.clearedDate : clearedDate === null ? undefined : clearedDate
  if (typeof cleared === 'string') after.clearedDate = cleared
  state.set(id, after)
  return later(after) === later(before) ? rest : { ...rest, date: later(after) }
}
```

The `up` function reads the `create-`, `update-` and `delete-transaction` rows in HLC order, decodes each payload, calls
`oneDatePayload`, re-encodes the changed ones under a fresh IV and updates them all in one transaction, as `0004_cents.ts`
does. A payload that comes back with its date fields dropped and no `date` (an update that didn't move the later date)
is still rewritten.

