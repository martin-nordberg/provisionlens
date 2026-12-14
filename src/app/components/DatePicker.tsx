import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { addToIso, dateShortcut, parseDateInput, todayIso } from '@/lib/dateShortcuts.ts'
import { cn } from '@/lib/utils'
import { parseYearMonth } from './grid/parse.ts'

// The app's date field [FR-UI-31]: type a date ("11/23", "23", "2026-11-23") or use the shortcut keys (t today, + and
// − a day, PageUp and PageDown a month, m/h the month's first and last day, y/r the year's), or pick it from the
// calendar button's pop-up (Alt+↓). `month` makes it a month field (YYYY-MM) with a month pop-up. `steppers` adds
// small up and down arrows that move the date a day (the register's dialogs).

export type DatePickerProps = {
  id?: string
  /** ISO date (YYYY-MM-DD), or YYYY-MM with `month`; '' for none. */
  value: string
  /** Called with the new value when it's picked, stepped, or typed and the field is left; '' when an optional field is cleared. */
  onChange: (value: string) => void
  month?: boolean
  optional?: boolean
  autoFocus?: boolean
  disabled?: boolean
  placeholder?: string
  steppers?: boolean
  className?: string
  inputClassName?: string
  'aria-label'?: string
  'aria-describedby'?: string
  /** The field's tooltip, for screen readers. */
  description?: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const isoToDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, m! - 1, d ?? 1)
}
const dateToIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const thisMonth = () => todayIso().slice(0, 7)

const BASE_INPUT =
  'h-7 w-full min-w-0 rounded-md border bg-background px-2 font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:opacity-50'

export function DatePicker({
  id,
  value,
  onChange,
  month = false,
  optional,
  autoFocus,
  disabled,
  placeholder,
  steppers,
  className,
  inputClassName,
  description,
  ...aria
}: DatePickerProps) {
  const [text, setText] = useState(value)
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setText(value)
  }
  const ref = useRef<HTMLInputElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: focuses once, when the form opens
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [])
  const parse = (t: string): string | null => {
    if (month) {
      const r = parseYearMonth(t)
      return r.ok ? r.value : null
    }
    return parseDateInput(t, todayIso())
  }
  const invalid = text.trim() !== '' && parse(text) === null
  const [open, setOpen] = useState(false)
  const set = (next: string) => {
    setText(next)
    if (next !== value) onChange(next)
  }
  const current = parse(text) ?? (value || null)
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.altKey && e.key === 'ArrowDown') {
      // Alt+↓ opens the pop-up, as in a date picker; arrows then move in it and Enter picks.
      e.preventDefault()
      setOpen(true)
      return
    }
    if (e.key === 'Enter') commit()
    if (month || e.ctrlKey || e.metaKey || e.altKey) return
    const next = dateShortcut(e.key, current ?? '', todayIso())
    if (next === null) return
    e.preventDefault()
    set(next)
  }
  const commit = () => {
    if (text.trim() === '') {
      if (optional && value !== '') onChange('')
      else if (!optional) setText(value)
      return
    }
    const parsed = parse(text)
    if (parsed) set(parsed)
  }
  const step = (days: number) => set(addToIso(current ?? todayIso(), days))
  const buttons = steppers ? 'pr-11' : 'pr-7'
  return (
    <div className={cn('relative', className)}>
      <input
        id={id}
        ref={ref}
        className={cn(BASE_INPUT, buttons, inputClassName)}
        value={text}
        disabled={disabled}
        aria-invalid={invalid}
        aria-description={description}
        placeholder={placeholder ?? (optional ? '' : month ? 'YYYY-MM' : 'YYYY-MM-DD')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        {...aria}
      />
      <div className="absolute inset-y-0 right-0 flex items-center">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              // Out of the tab order, so Tab goes straight to the next field; from the keyboard, Alt+↓ in the field
              // opens the pop-up.
              tabIndex={-1}
              aria-keyshortcuts="Alt+ArrowDown"
              aria-label={month ? 'Choose a month' : 'Open the calendar'}
              title={month ? 'Choose a month' : 'Choose from a calendar'}
              className="flex h-full w-7 items-center justify-center text-muted-foreground hover:text-foreground"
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
            {month ? (
              <MonthGrid
                value={current}
                onPick={(ym) => {
                  set(ym)
                  setOpen(false)
                }}
              />
            ) : (
              <Calendar
                mode="single"
                autoFocus
                captionLayout="dropdown"
                startMonth={new Date(1900, 0)}
                endMonth={new Date(new Date().getFullYear() + 80, 11)}
                selected={current ? isoToDate(current) : undefined}
                defaultMonth={isoToDate(current ?? todayIso())}
                onSelect={(d) => {
                  if (!d) return
                  set(dateToIso(d))
                  setOpen(false)
                }}
              />
            )}
          </PopoverContent>
        </Popover>
        {steppers && !month && (
          // Out of the tab order like the calendar button: in the field, + and − do the same.
          <div className="mr-0.5 flex h-full flex-col justify-center">
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-keyshortcuts="+"
              aria-label="Next day"
              title="Next day (+)"
              className="flex h-3 w-3.5 items-center justify-center text-muted-foreground hover:text-foreground"
              onClick={() => step(1)}
            >
              <ChevronUp className="size-3" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-keyshortcuts="-"
              aria-label="Previous day"
              title="Previous day (−)"
              className="flex h-3 w-3.5 items-center justify-center text-muted-foreground hover:text-foreground"
              onClick={() => step(-1)}
            >
              <ChevronDown className="size-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A month pop-up: the year with arrows, and its twelve months. */
function MonthGrid({ value, onPick }: { value: string | null; onPick: (ym: string) => void }) {
  const [year, setYear] = useState(Number((value ?? thisMonth()).slice(0, 4)))
  const grid = useRef<HTMLDivElement>(null)
  // The chosen month (or this one) has the focus when the pop-up opens, so arrows and Enter work at once.
  useEffect(() => {
    grid.current?.querySelector<HTMLButtonElement>('[data-current]')?.focus()
  }, [])
  return (
    <div className="grid gap-2 p-2" ref={grid}>
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous year"
          className="rounded p-1 hover:bg-accent"
          onClick={() => setYear(year - 1)}
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="font-medium text-sm tabular-nums">{year}</span>
        <button
          type="button"
          aria-label="Next year"
          className="rounded p-1 hover:bg-accent"
          onClick={() => setYear(year + 1)}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {MONTH_NAMES.map((name, i) => {
          const ym = `${year}-${pad(i + 1)}`
          return (
            <button
              key={name}
              type="button"
              aria-pressed={ym === value}
              data-current={ym === (value ?? thisMonth()) ? '' : undefined}
              className={cn(
                'rounded px-2 py-1 text-xs hover:bg-accent',
                ym === value && 'bg-primary text-primary-foreground hover:bg-primary',
              )}
              onClick={() => onPick(ym)}
            >
              {name}
            </button>
          )
        })}
      </div>
    </div>
  )
}
