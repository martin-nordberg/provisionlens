import { Plus, X } from 'lucide-react'
import { type KeyboardEvent, useMemo, useRef, useState } from 'react'
import { TIP_TRIGGER, Tip } from '@/app/components/Tip.tsx'
import { runCommand } from '@/app/ledger/ledgerData.ts'
import { LEDGER_TIPS } from '@/app/ledger/ledgerTips.ts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { accountFullPath } from '@/ledger/accountCategories/accountTree.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { isDebitNormal } from '@/ledger/transactions/register.ts'
import {
  type EntryLine,
  entriesFor,
  lineAmountPlaceholders,
  linesOf,
  linesProblem,
  ownLine,
} from '@/ledger/transactions/registerDraft.ts'
import type { Transaction } from '@/ledger/transactions/Transaction.ts'
import { genTxnId } from '@/ledger/transactions/TxnId.ts'
import type { Vendor } from '@/ledger/vendors/Vendor.ts'
import { formatCents } from '@/lib/format.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { getStoreClient } from '@/state/storeClient.ts'
import { AmountField, amountLabelsFor, DateField, fieldPlaceholders, ListField, TextField } from './registerFields.tsx'

// The register's row editor [FR-LED-3, FR-UI-31], as Checquery's: keyboard-first, in tab order (date,
// number, vendor, description, then the lines). The register's own account comes first, read-only, with the total
// that balances the other lines; each other line has an account and a debit or a credit (the other column is
// disabled once one has a value). "Add line" makes a split at any time. Enter saves; Escape cancels. A vendor fills in
// its default account.

export interface EditorProps {
  acctId: string
  acctType: AcctTypeStr
  /** The transaction being edited, or null for a new one. */
  txn: Transaction | null
  accounts: Account[]
  categories: AccountCategory[]
  vendors: Vendor[]
  /** The date a new transaction starts with (the last one added in this register this session, or today). */
  defaultDate: string
  /** Saved: `close` for Save and close (or an edit), otherwise the editor stays open for another. */
  onSaved: (date: string, close: boolean) => void
  onCancel: () => void
}

type Side = 'debit' | 'credit'

interface Line {
  key: number
  account: string // the account's path label, as typed
  debit: number | null
  credit: number | null
}

/** One of the two amount columns: its heading, and which side the register's line and the other lines show in it. */
interface Column {
  label: string
  own: Side
  line: Side
}

let nextKey = 1
const blankLine = (): Line => ({ key: nextKey++, account: '', debit: null, credit: null })
const other = (side: Side): Side => (side === 'debit' ? 'credit' : 'debit')

export function TransactionEditor(props: EditorProps) {
  const { acctId, acctType, txn, accounts, categories, vendors, defaultDate, onSaved, onCancel } = props
  const ledgerView = useSettings((st) => st.ledgerView)
  const hint = fieldPlaceholders(acctType)
  const linePlaceholder = lineAmountPlaceholders(acctType)
  // The accounting view shows Debit and Credit, each line on its own side. The plain view uses the register's own
  // column names (Payment and Deposit, say): each line sits in the column it adds to, so the total is their sum.
  const columns = useMemo<Column[]>(() => {
    if (ledgerView === 'accounting')
      return [
        { label: 'Debit', own: 'debit', line: 'debit' },
        { label: 'Credit', own: 'credit', line: 'credit' },
      ]
    const labels = amountLabelsFor(acctType, 'plain')
    return labels.order.map((which) => {
      const own: Side = (which === 'increase') === isDebitNormal(acctType) ? 'debit' : 'credit'
      return { label: labels[which], own, line: other(own) }
    })
  }, [ledgerView, acctType])
  const pathOf = useMemo(() => {
    const m = new Map(accounts.map((a) => [a.id as string, accountFullPath(a, categories)]))
    return (id: string) => m.get(id) ?? ''
  }, [accounts, categories])
  const idOfPath = useMemo(() => {
    const m = new Map(accounts.map((a) => [accountFullPath(a, categories).toLowerCase(), a.id as string]))
    return (path: string) => m.get(path.trim().toLowerCase()) ?? null
  }, [accounts, categories])
  const accountOptions = useMemo(
    () =>
      accounts
        .filter((a) => a.id !== acctId)
        .map((a) => accountFullPath(a, categories))
        .sort(),
    [accounts, categories, acctId],
  )
  const activeVendors = useMemo(
    () => vendors.filter((v) => v.isActive || v.id === txn?.vndrId).sort((a, b) => a.name.localeCompare(b.name)),
    [vendors, txn],
  )

  const [date, setDate] = useState<string>(txn?.date ?? defaultDate)
  const [code, setCode] = useState<string>(txn?.code ?? '')
  const [vendor, setVendor] = useState<string>(vendors.find((v) => v.id === txn?.vndrId)?.name ?? '')
  const [description, setDescription] = useState<string>(txn?.description ?? '')
  const [lines, setLines] = useState<Line[]>(() => {
    const existing = txn ? linesOf(txn, acctId) : []
    return existing.length > 0
      ? existing.map((l) => ({
          key: nextKey++,
          account: pathOf(l.acctId),
          debit: l.debit || null,
          credit: l.credit || null,
        }))
      : [blankLine()]
  })
  const [review, setReview] = useState<boolean>(txn?.needsReview ?? false)
  // Repeat the prior transaction [FR-UI-31, from Checquery]: offered once a vendor is chosen, until something other
  // than the date, number or vendor is changed by hand.
  const [touched, setTouched] = useState(false)
  const touch = () => setTouched(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const containerRef = useRef<HTMLFieldSetElement>(null)
  /** Focuses a line's account field (Add line moves focus, keyboard-first). */
  const focusLine = (index: number) =>
    setTimeout(() => containerRef.current?.querySelector<HTMLInputElement>(`[data-line="${index}"] input`)?.focus(), 0)

  // The register's own line balances the others: computed, never typed.
  const own = ownLine(lines.map((l) => ({ debit: l.debit ?? 0, credit: l.credit ?? 0 })))

  const remove = async () => {
    if (txn && (await runCommand('transactions', 'deleteTransaction', { id: txn.id }))) onCancel()
  }

  const pickVendor = (text: string) => {
    setVendor(text)
    const v = vendors.find((x) => x.name.toLowerCase() === text.trim().toLowerCase())
    // Picking a vendor fills its default account into an empty first line [FR-UI-31].
    if (v?.defaultAcctId && lines.length === 1 && !lines[0]!.account) {
      setLines([{ ...lines[0]!, account: pathOf(v.defaultAcctId) }])
    }
  }

  const setLine = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  /** A debit or a credit, never both: a value on one side clears the other. */
  const setAmount = (key: number, side: Side, cents: number | null) =>
    setLine(key, cents === null ? { [side]: null } : { [side]: cents, [other(side)]: null })

  const chosenVendor = vendors.find((x) => x.name.toLowerCase() === vendor.trim().toLowerCase())
  const canRepeat = !txn && !!chosenVendor && !touched
  /** Copies the vendor's latest transaction in this register: its description, accounts and amounts. */
  const repeatPrior = async () => {
    if (!chosenVendor) return
    const prior = (await getStoreClient().request('query', {
      entity: 'transactions',
      method: 'findLatestTransactionForVendorAndAccount',
      args: [chosenVendor.id, acctId],
    })) as Transaction | null
    if (!prior) return setProblem(`There’s no earlier transaction with ${chosenVendor.name} in this register.`)
    setProblem(null)
    setDescription(prior.description ?? '')
    const priorLines = linesOf(prior, acctId)
    setLines(
      priorLines.length > 0
        ? priorLines.map((l) => ({
            key: nextKey++,
            account: pathOf(l.acctId),
            debit: l.debit || null,
            credit: l.credit || null,
          }))
        : [blankLine()],
    )
  }

  const save = async (close = false) => {
    if (saving) return
    const vendorText = vendor.trim()
    const v = vendorText ? vendors.find((x) => x.name.toLowerCase() === vendorText.toLowerCase()) : undefined
    if (vendorText && !v) return setProblem(`There is no vendor named “${vendorText}”. Add it on Setup › Vendors.`)
    if (!v && !description.trim()) return setProblem('Enter a vendor or a description.')
    const unknown = lines.find((l) => l.account.trim() && !idOfPath(l.account))
    if (unknown) return setProblem(`There is no account “${unknown.account}”. Pick one from the list.`)
    const entryLines: EntryLine[] = lines.map((l) => ({
      acctId: idOfPath(l.account) ?? '',
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
    }))
    const issue = linesProblem(entryLines, acctId)
    if (issue) return setProblem(issue)
    setProblem(null)
    setSaving(true)
    const entries = entriesFor(acctId, entryLines)
    const ok = txn
      ? await runCommand('transactions', 'patchTransaction', {
          id: txn.id,
          date,
          code,
          vndrId: v?.id ?? null,
          description,
          needsReview: review,
          entries,
        })
      : await runCommand('transactions', 'createTransaction', {
          id: genTxnId(),
          date,
          code,
          ...(v ? { vndrId: v.id } : {}),
          description,
          needsReview: review,
          entries,
        })
    setSaving(false)
    if (ok) onSaved(date, close || !!txn)
  }

  const saveRef = useRef(save)
  saveRef.current = save

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      e.stopPropagation()
      // Let the focused field commit (amounts evaluate on blur), then save with the state that produces.
      ;(e.target as HTMLElement).blur?.()
      setTimeout(() => void saveRef.current(), 0)
    }
  }

  // Account, the two amount columns, and room for each line's remove button: the same grid for every row.
  const row = 'grid grid-cols-[1fr_8rem_8rem_1.75rem] items-center gap-2'
  return (
    <fieldset
      ref={containerRef}
      aria-label={txn ? 'Edit transaction' : 'New transaction'}
      className="grid gap-2 p-2"
      onKeyDown={onKeyDown}
    >
      <div className="grid grid-cols-[8rem_5rem_1fr_1fr] gap-2">
        <DateField label="Date" tip={LEDGER_TIPS['txn.date']} value={date} onChange={setDate} autoFocus steppers />
        <TextField
          label="Number"
          tip={LEDGER_TIPS['txn.code']}
          value={code}
          onChange={setCode}
          placeholder={hint.code}
        />
        <ListField
          label="Vendor"
          tip={LEDGER_TIPS['txn.vendor']}
          value={vendor}
          onChange={pickVendor}
          options={activeVendors.map((v) => v.name)}
          placeholder={hint.vendor}
        />
        <TextField
          label="Description"
          tip={LEDGER_TIPS['txn.description']}
          value={description}
          onChange={(t) => {
            setDescription(t)
            touch()
          }}
          placeholder={hint.description}
        />
      </div>
      {/* The lines, as a two-column ledger: this register's account (its total) first, then the lines. */}
      <fieldset aria-label="Lines" className="grid gap-1">
        <div className={`${row} text-[11px] text-muted-foreground`}>
          <Tip tip={LEDGER_TIPS['split.account']}>
            <span className={`${TIP_TRIGGER} w-fit`}>Account</span>
          </Tip>
          {columns.map((c) => (
            <Tip key={c.label} tip={LEDGER_TIPS['split.amount']}>
              <span className={`${TIP_TRIGGER} ml-auto w-fit`}>{c.label}</span>
            </Tip>
          ))}
          <span />
        </div>
        <div className={row} data-testid="register-line">
          <div className="h-7 truncate rounded border bg-muted px-1.5 text-sm leading-7">{pathOf(acctId)}</div>
          {columns.map((c) => (
            <div key={c.label} className="h-7 px-1.5 text-right text-sm tabular-nums leading-7">
              {own[c.own] ? formatCents(own[c.own]) : ''}
            </div>
          ))}
          <span />
        </div>
        {lines.map((l, i) => (
          <div key={l.key} data-line={i} className={row}>
            <ListField
              label={`Line ${i + 1} account`}
              hideLabel
              tip={LEDGER_TIPS['split.account']}
              value={l.account}
              onChange={(t) => {
                setLine(l.key, { account: t })
                touch()
              }}
              options={accountOptions}
              invalid={!!l.account.trim() && !idOfPath(l.account)}
              placeholder={hint.account}
            />
            {columns.map((c) => {
              const otherSide = l[other(c.line)]
              return (
                <AmountField
                  key={c.label}
                  label={`Line ${i + 1} ${c.label}`}
                  hideLabel
                  tip={LEDGER_TIPS['split.amount']}
                  cents={l[c.line]}
                  onChange={(cents) => {
                    setAmount(l.key, c.line, cents)
                    touch()
                  }}
                  disabled={otherSide !== null}
                  placeholder={otherSide !== null ? '' : linePlaceholder[c.line]}
                />
              )
            })}
            {lines.length > 1 ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={`Remove line ${i + 1}`}
                onClick={() => {
                  setLines((ls) => ls.filter((x) => x.key !== l.key))
                  touch()
                }}
              >
                <X className="size-3.5" />
              </Button>
            ) : (
              <span />
            )}
          </div>
        ))}
        <div className="flex items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setLines((ls) => [...ls, blankLine()])
              touch()
              focusLine(lines.length)
            }}
          >
            <Plus className="size-3.5" /> Add line
          </Button>
          <span className="flex items-center gap-1">
            <Checkbox
              id="txn-review"
              checked={review}
              onCheckedChange={(c) => {
                setReview(c === true)
                touch()
              }}
            />
            <Tip tip={LEDGER_TIPS['txn.review']}>
              <label htmlFor="txn-review" className={`${TIP_TRIGGER} text-xs`}>
                Review
              </label>
            </Tip>
          </span>
        </div>
      </fieldset>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>
          {txn ? 'Save' : 'Save and add another'}
        </Button>
        {!txn && (
          <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={() => void save(true)}>
            Save and close
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {txn &&
          (confirmDelete ? (
            <span className="flex items-center gap-1 text-sm" role="alert">
              Delete this transaction?
              <Button type="button" size="sm" variant="destructive" onClick={() => void remove()}>
                Delete
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </span>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={() => setConfirmDelete(true)}
            >
              Delete…
            </Button>
          ))}
        <span className="text-muted-foreground text-xs">
          {txn ? 'Enter saves' : 'Enter saves and adds another'} · Escape cancels
        </span>
        {problem && (
          <p role="alert" className="text-destructive text-xs">
            {problem}
          </p>
        )}
        {!txn && (
          <Tip tip={LEDGER_TIPS['txn.repeat']}>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="ml-auto"
              disabled={!canRepeat}
              onClick={() => void repeatPrior()}
            >
              Repeat the prior transaction
            </Button>
          </Tip>
        )}
      </div>
    </fieldset>
  )
}
