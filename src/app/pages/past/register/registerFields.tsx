import { CalendarDays } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { TIP_TRIGGER, Tip } from '@/app/components/Tip.tsx'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { amountToCents } from '@/lib/calculator.ts'
import { dateShortcut, parseDateInput, todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents } from '@/lib/format.ts'
import { cn } from '@/lib/utils'

// Inputs for the register's row editor [FR-UI-31]: dates with shortcut keys, amounts with the inline calculator,
// and pickers that autocomplete from a list (accounts, vendors).

type AmountLabels = { decrease: string; increase: string; order: ('decrease' | 'increase')[] }

/** The register's two amount columns in the plain view [FR-HLP-6]: labels for a decrease and an increase. */
export const amountLabels: Record<AcctTypeStr, AmountLabels> = {
  ASSET: { decrease: 'Payment', increase: 'Deposit', order: ['decrease', 'increase'] },
  LIABILITY: { decrease: 'Payment', increase: 'Charge', order: ['increase', 'decrease'] },
  INCOME: { decrease: 'Refund', increase: 'Received', order: ['increase', 'decrease'] },
  EXPENSE: { decrease: 'Refund', increase: 'Spent', order: ['increase', 'decrease'] },
  EQUITY: { decrease: 'Decrease', increase: 'Increase', order: ['decrease', 'increase'] },
}

/**
 * The amount columns for a view [FR-HLP-6, D: OQ-HLP-6]: plain words by default, or debits and credits (a debit
 * increases assets and expenses; a credit increases liabilities and income).
 */
export function amountLabelsFor(acctType: AcctTypeStr, view: 'plain' | 'accounting'): AmountLabels {
  if (view === 'plain') return amountLabels[acctType]
  const debitIncreases = acctType === 'ASSET' || acctType === 'EXPENSE'
  return debitIncreases
    ? { increase: 'Debit', decrease: 'Credit', order: ['increase', 'decrease'] }
    : { increase: 'Credit', decrease: 'Debit', order: ['decrease', 'increase'] }
}

/**
 * The row editor's placeholders [FR-UI-31], by the register's own account type, as in Checquery: what each field is
 * for. A line's amounts use lineAmountPlaceholders (registerDraft.ts).
 */
export interface FieldPlaceholders {
  code: string
  vendor: string
  description: string
  account: string
}

export function fieldPlaceholders(acctType: AcctTypeStr): FieldPlaceholders {
  switch (acctType) {
    case 'ASSET':
      return {
        code: 'Check #',
        vendor: 'Who you paid, or who paid you',
        description: 'What it was for',
        account: 'Category, e.g. Groceries',
      }
    case 'LIABILITY':
      return {
        code: 'Ref #',
        vendor: 'Where you bought it',
        description: 'What it was for',
        account: 'Category, or the account paying it',
      }
    case 'INCOME':
      return {
        code: 'Ref #',
        vendor: 'Who paid you',
        description: 'What it was for',
        account: 'Where it went, e.g. Checking',
      }
    case 'EXPENSE':
      return {
        code: 'Ref #',
        vendor: 'Who you paid',
        description: 'What it was for',
        account: 'Paid from, e.g. Credit card',
      }
    case 'EQUITY':
      return {
        code: 'Ref #',
        vendor: 'Vendor',
        description: 'What it was for',
        account: 'Account',
      }
  }
}

const inputClass =
  'h-7 w-full rounded border bg-background px-1.5 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive'

interface FieldProps {
  label: string
  /** Tooltip (5–40 words) [FR-UI-37]. */
  tip: string
  className?: string
  /** A hint shown while the field is empty. */
  placeholder?: string
  /** Label for assistive technology only (a heading row above names the column instead). */
  hideLabel?: boolean
}

function FieldLabel({
  htmlFor,
  label,
  tip,
  hidden,
}: {
  htmlFor: string
  label: string
  tip: string
  hidden?: boolean
}) {
  if (hidden)
    return (
      <label htmlFor={htmlFor} className="sr-only">
        {label}
      </label>
    )
  return (
    <Tip tip={tip}>
      <label htmlFor={htmlFor} className={cn(TIP_TRIGGER, 'block w-fit text-[11px] text-muted-foreground')}>
        {label}
      </label>
    </Tip>
  )
}

/**
 * A date: type it ("11/23", "23", "2026-11-23"), use the shortcut keys (t today, + and − a day, PageUp and PageDown a
 * month, m/h the month's first and last day, y/r the year's), or pick it from the calendar button's pop-up (Alt+↓).
 */
export function DateField({
  label,
  tip,
  value,
  onChange,
  optional,
  className,
  autoFocus,
  placeholder,
}: FieldProps & { value: string; onChange: (iso: string) => void; optional?: boolean; autoFocus?: boolean }) {
  const id = useId()
  const [text, setText] = useState(value)
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setText(value)
  }
  const ref = useRef<HTMLInputElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: focuses once, when the editor opens
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [])
  const invalid = text.trim() !== '' && parseDateInput(text, todayIso()) === null
  const [open, setOpen] = useState(false)
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.altKey && e.key === 'ArrowDown') {
      // Alt+↓ opens the calendar, as in a date picker; arrows then move by day and Enter picks.
      e.preventDefault()
      setOpen(true)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const next = dateShortcut(e.key, parseDateInput(text, todayIso()) ?? value, todayIso())
    if (next === null) return
    e.preventDefault()
    setText(next)
    onChange(next)
  }
  const commit = () => {
    if (optional && text.trim() === '') return onChange('')
    const iso = parseDateInput(text, todayIso())
    if (iso) {
      setText(iso)
      onChange(iso)
    }
  }
  const picked = parseDateInput(text, todayIso()) ?? (value || null)
  return (
    <div className={className}>
      <FieldLabel htmlFor={id} label={label} tip={tip} />
      <div className="relative">
        <input
          id={id}
          className={cn(inputClass, 'pr-7')}
          ref={ref}
          value={text}
          aria-invalid={invalid}
          aria-description={tip}
          placeholder={placeholder ?? (optional ? '' : 'YYYY-MM-DD')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={commit}
        />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              // Out of the tab order, so Tab goes straight to the next field; from the keyboard, Alt+↓ in the field
              // opens the calendar.
              tabIndex={-1}
              aria-keyshortcuts="Alt+ArrowDown"
              aria-label="Open the calendar"
              title="Choose from a calendar"
              className="absolute inset-y-0 right-0 flex w-7 items-center justify-center text-muted-foreground hover:text-foreground"
            >
              <CalendarDays className="size-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            className="w-auto p-0"
            align="start"
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              ref.current?.focus()
            }}
          >
            <Calendar
              mode="single"
              autoFocus
              captionLayout="dropdown"
              startMonth={new Date(1900, 0)}
              endMonth={new Date(new Date().getFullYear() + 10, 11)}
              selected={picked ? isoToDate(picked) : undefined}
              defaultMonth={isoToDate(picked ?? todayIso())}
              onSelect={(d) => {
                if (!d) return
                const iso = dateToIso(d)
                setText(iso)
                onChange(iso)
                setOpen(false)
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}

/** An ISO date as a local Date at midnight (the calendar's days are local). */
const isoToDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}
const dateToIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** An amount in dollars; arithmetic is evaluated when the field is left ("45.50 + 4.50" becomes $50.00). */
export function AmountField({
  label,
  tip,
  cents,
  onChange,
  className,
  allowNegative,
  autoFocus,
  placeholder,
  hideLabel,
  disabled,
}: FieldProps & {
  cents: number | null
  onChange: (cents: number | null) => void
  allowNegative?: boolean
  autoFocus?: boolean
  disabled?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: focuses once, when the editor opens
  useEffect(() => {
    if (autoFocus) {
      ref.current?.focus()
      ref.current?.select()
    }
  }, [])

  const id = useId()
  const toText = (c: number | null) => (c === null || c === 0 ? '' : (c / 100).toFixed(2))
  const [text, setText] = useState(toText(cents))
  const [shown, setShown] = useState(cents)
  const [error, setError] = useState<string | null>(null)
  if (cents !== shown) {
    setShown(cents)
    setText(toText(cents))
  }
  const commit = () => {
    const result = amountToCents(text)
    if ('error' in result) return setError(result.error)
    if (result.cents < 0 && !allowNegative) return setError('Enter a positive amount; use the other column instead.')
    setError(null)
    setShown(result.cents === 0 ? null : result.cents)
    setText(toText(result.cents))
    onChange(result.cents === 0 ? null : result.cents)
  }
  return (
    <div className={className}>
      <FieldLabel htmlFor={id} label={label} tip={tip} hidden={hideLabel} />
      <input
        id={id}
        ref={ref}
        className={cn(inputClass, 'text-right disabled:bg-muted disabled:opacity-60')}
        value={text}
        inputMode="decimal"
        disabled={disabled}
        placeholder={placeholder}
        aria-invalid={error !== null}
        aria-description={tip}
        title={error ?? undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  )
}

/** Text with suggestions from a list (native datalist: type to filter, arrows and Enter to pick). */
export function ListField({
  label,
  tip,
  value,
  onChange,
  options,
  invalid,
  className,
  placeholder,
  hideLabel,
}: FieldProps & { value: string; onChange: (text: string) => void; options: string[]; invalid?: boolean }) {
  const id = useId()
  const listId = `${id}-list`
  return (
    <div className={className}>
      <FieldLabel htmlFor={id} label={label} tip={tip} hidden={hideLabel} />
      <input
        id={id}
        list={listId}
        className={inputClass}
        value={value}
        autoComplete="off"
        placeholder={placeholder}
        aria-invalid={invalid}
        aria-description={tip}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </div>
  )
}

export function TextField({
  label,
  tip,
  value,
  onChange,
  className,
  placeholder,
}: FieldProps & { value: string; onChange: (text: string) => void }) {
  const id = useId()
  return (
    <div className={className}>
      <FieldLabel htmlFor={id} label={label} tip={tip} />
      <input
        id={id}
        className={inputClass}
        value={value}
        placeholder={placeholder}
        aria-description={tip}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

/** Cents for a register column: blank for zero. */
export function amountCell(cents: number): string {
  return cents === 0 ? '' : formatCents(cents)
}
