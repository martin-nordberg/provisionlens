// Form fields that parse and format like grid cells [FR-UI-4]. Values commit on blur or Enter.
import type { LucideIcon } from 'lucide-react'
import { createContext, type ReactNode, useContext, useEffect, useId, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { updateScenario } from '@/state/scenario.ts'
import { DatePicker } from './DatePicker.tsx'
import { type CellType, formatCell, parseCell } from './grid/DataGrid.tsx'
import { TIP_TRIGGER, Tip } from './Tip.tsx'

/** Default lever range around the current value. */
export function leverRange(type: CellType, v: number): { min: number; max: number; step: number } {
  if (type === 'percent') {
    const span = Math.max(0.05, Math.abs(v))
    return { min: Math.max(-1, v - span), max: Math.min(1, v + span), step: 0.0025 }
  }
  if (type === 'currency') {
    const max = Math.max(1000, Math.ceil((v * 2) / 1000) * 1000)
    return { min: 0, max, step: Math.max(50, Math.round(max / 40 / 50) * 50) }
  }
  const span = Math.max(1, Math.abs(v))
  return { min: v - span, max: v + span, step: span / 20 }
}

function addToConsole(path: string, label: string, type: CellType, value: number) {
  updateScenario((s) => {
    if (s.consoleLevers.some((l) => l.path === path)) return
    s.consoleLevers.push({ path, label, ...leverRange(type, value) })
  }, 'add lever')
}

// A field is label / control / help. Inside a FieldRow it takes three rows of the row's grid (subgrid), so a
// two-line label or a hint in one field never shifts its neighbours' boxes.
export const FIELD = 'grid min-w-0 row-span-3 grid-rows-subgrid gap-1'
export const LABEL = 'self-end text-brand text-xs'

type FieldProps = {
  /** Scenario-relative path; enables right-click "Add to Console" [FR-UI-7a]. */
  leverPath?: string
  label: string
  /** Tooltip on the label (5–40 words). */
  tip: string
  type: Exclude<CellType, 'select' | 'boolean'>
  value: unknown
  onCommit: (value: unknown) => void
  optional?: boolean
  min?: number
  max?: number
  hint?: ReactNode
  placeholder?: string
  className?: string
}

export function Field({
  label,
  tip,
  type,
  value,
  onCommit,
  optional,
  min,
  max,
  hint,
  placeholder,
  className,
  leverPath,
}: FieldProps) {
  const id = useId()
  const display = formatCell(type, value)
  const [text, setText] = useState(display)
  const [error, setError] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused) setText(display)
  }, [display, focused])

  const commit = () => {
    const r = parseCell({ type, optional, min, max }, text)
    if (!r.ok) {
      setError(r.error)
      return
    }
    setError(null)
    if (r.value !== value) onCommit(r.value)
    setText(formatCell(type, r.value))
  }

  const [menu, setMenu] = useState(false)
  // A date or a month: the date picker, with its calendar or month pop-up.
  const picker = (type === 'date' || type === 'yearMonth') && (
    <DatePicker
      id={id}
      month={type === 'yearMonth'}
      value={typeof value === 'string' ? value : ''}
      optional={optional}
      placeholder={placeholder}
      description={tip}
      aria-describedby={hint ? `${id}-help` : undefined}
      onChange={(v) => {
        if (v === '') {
          if (optional) onCommit(undefined)
          return
        }
        if (v !== value) onCommit(v)
      }}
    />
  )
  const field = picker || (
    <input
      id={id}
      value={text}
      placeholder={placeholder}
      aria-invalid={!!error}
      aria-describedby={error || hint ? `${id}-help` : undefined}
      aria-description={tip}
      className={cn(
        'h-7 w-full min-w-0 rounded-md border bg-background px-2 font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        error && 'border-destructive',
      )}
      onFocus={() => setFocused(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setFocused(false)
        commit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') {
          setText(display)
          setError(null)
        }
      }}
      onContextMenu={
        leverPath && typeof value === 'number'
          ? (e) => {
              e.preventDefault()
              setMenu(true)
            }
          : undefined
      }
    />
  )
  return (
    <div className={cn(FIELD, className)}>
      <Tip tip={tip}>
        <Label htmlFor={id} className={cn(LABEL, TIP_TRIGGER)}>
          {label}
        </Label>
      </Tip>
      {leverPath && typeof value === 'number' ? (
        <DropdownMenu open={menu} onOpenChange={setMenu}>
          <div className="relative grid">
            {field}
            <DropdownMenuTrigger asChild>
              <span aria-hidden className="pointer-events-none absolute bottom-0 left-0 size-0" />
            </DropdownMenuTrigger>
          </div>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => addToConsole(leverPath, label, type, value)}>
              Add to Console
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        field
      )}
      {(error || hint) && (
        <span id={`${id}-help`} className={cn('text-xs', error ? 'text-destructive' : 'text-muted-foreground')}>
          {error ?? hint}
        </span>
      )}
    </div>
  )
}

type SelectProps<T extends string | number> = {
  label: string
  /** Tooltip on the label (5–40 words). */
  tip: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  hint?: ReactNode
  className?: string
}

export function SelectField<T extends string | number>({
  label,
  tip,
  value,
  options,
  onChange,
  hint,
  className,
}: SelectProps<T>) {
  const id = useId()
  return (
    <div className={cn(FIELD, className)}>
      <Tip tip={tip}>
        <Label htmlFor={id} className={cn(LABEL, TIP_TRIGGER)}>
          {label}
        </Label>
      </Tip>
      <select
        id={id}
        aria-description={tip}
        value={String(value)}
        className="h-7 w-full min-w-0 truncate rounded-md border bg-background px-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        onChange={(e) => {
          const o = options.find((x) => String(x.value) === e.target.value)
          if (o) onChange(o.value)
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
    </div>
  )
}

export function SwitchField({
  label,
  tip,
  checked,
  onChange,
}: {
  label: string
  /** Tooltip on the label (5–40 words). */
  tip: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  const id = useId()
  return (
    <div className={FIELD}>
      <span aria-hidden />
      <div className="flex h-7 items-center gap-2">
        <Switch id={id} checked={checked} onCheckedChange={onChange} size="sm" aria-description={tip} />
        <Tip tip={tip}>
          <Label htmlFor={id} className={cn('text-xs', TIP_TRIGGER)}>
            {label}
          </Label>
        </Tip>
      </div>
    </div>
  )
}

export function Panel({
  title,
  description,
  children,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="grid gap-3">
      <PanelHeader title={title} description={description} />
      {/* Only the page's own title shows its icon, not panels inside it. */}
      <PageIconContext.Provider value={null}>{children}</PageIconContext.Provider>
    </section>
  )
}

/** The icon of the page a panel is the whole of (a Setup item), shown left of its title [FR-UI-21]. */
export const PageIconContext = createContext<LucideIcon | null>(null)

/** Whether a Setup plan item is the same in every scenario or belongs to the active one; none outside the plan. */
export type PlanScope = 'all' | 'this'
export const PlanScopeContext = createContext<PlanScope | null>(null)

/** " (all scenarios)" or " (this scenario)" after a plan item's title or heading. */
export function ScopeNote({ scope }: { scope: PlanScope | null }) {
  if (!scope) return null
  return (
    <span className="font-normal text-muted-foreground">
      {scope === 'all' ? ' (all scenarios)' : ' (this scenario)'}
    </span>
  )
}

/** A Setup item's title and description, as every Setup page starts. Plan items say which scenarios they apply to. */
export function PanelHeader({ title, description }: { title: string; description?: ReactNode }) {
  const scope = useContext(PlanScopeContext)
  const Icon = useContext(PageIconContext)
  return (
    <header>
      <h2 className="font-semibold text-sm">
        {Icon && <Icon className="mr-1.5 inline size-4 align-[-0.2em]" aria-hidden />}
        {title}
        <ScopeNote scope={scope} />
      </h2>
      {description && <p className="text-muted-foreground text-xs">{description}</p>}
    </header>
  )
}

/** Lays fields out in columns; each field spans three shared rows so labels, boxes and hints line up. */
export function FieldRow({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-3 gap-y-1 [&>*]:pb-2">{children}</div>
  )
}
