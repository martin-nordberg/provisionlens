// A plan value the ledger holds [P15.1, U8 in docs/unification.md, FR-LED-6, D: OQ-ROLE-11]. One look for every such
// field (a balance now; loans, the home, pay and pensions later): the ledger's value with where it comes from, and a
// per-scenario override that the user turns on, edits and resets. When the ledger lacks the fact, it says so and
// links to where it's entered. An override can be saved to the account, where the fact belongs.
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { FIELD, Field, LABEL } from './fields.tsx'
import { type CellType, formatCell } from './grid/DataGrid.tsx'
import { TIP_TRIGGER, Tip } from './Tip.tsx'

export type LedgerValueProps = {
  label: string
  /** Tooltip on the label (5–40 words). */
  tip: string
  type: Extract<CellType, 'currency' | 'percent' | 'number' | 'integer'>
  /** The ledger's value; undefined when the ledger lacks it. */
  ledgerValue: number | undefined
  /** The ledger account it comes from, usually a link to its register or account editor. */
  source: ReactNode
  /** The date the ledger's value is as of, when it has one (a balance). */
  asOf?: string
  /** The scenario's value; undefined while the ledger's is used. */
  override: number | undefined
  /** Turn the override on (with a value) or off (undefined: use the ledger's). */
  onOverride: (value: number | undefined) => void
  /** Write the override to the ledger account (a role attribute), which ends the override. */
  onSaveToAccount?: (value: number) => void
  min?: number
  max?: number
  className?: string
}

export type LedgerValueState = 'ledger' | 'overridden' | 'missing'

/** Which of the three looks a value takes. */
export function ledgerValueState(ledgerValue: number | undefined, override: number | undefined): LedgerValueState {
  if (override !== undefined) return 'overridden'
  return ledgerValue === undefined ? 'missing' : 'ledger'
}

const ACTION = 'h-6 px-1.5 text-xs'

export function LedgerValue({
  label,
  tip,
  type,
  ledgerValue,
  source,
  asOf,
  override,
  onOverride,
  onSaveToAccount,
  min,
  max,
  className,
}: LedgerValueProps) {
  const state = ledgerValueState(ledgerValue, override)
  const shown = (v: number) => formatCell(type, v)
  const from = (
    <>
      from {source}
      {asOf && `, as of ${asOf}`}
    </>
  )

  if (state === 'overridden') {
    return (
      <Field
        className={className}
        label={label}
        tip={tip}
        type={type}
        value={override}
        min={min}
        max={max}
        onCommit={(v) => onOverride(v as number)}
        hint={
          <span data-ledger-value="overridden" className="flex flex-wrap items-center gap-x-1">
            <span className="text-amber-700 dark:text-amber-400">Overridden in this scenario.</span>
            <span>
              {ledgerValue === undefined ? (
                <>The ledger has none ({from}).</>
              ) : (
                <>
                  The ledger’s is {shown(ledgerValue)} ({from}).
                </>
              )}
            </span>
            {ledgerValue !== undefined && (
              <Button type="button" variant="ghost" className={ACTION} onClick={() => onOverride(undefined)}>
                Use the ledger’s
              </Button>
            )}
            {onSaveToAccount && (
              <Button type="button" variant="ghost" className={ACTION} onClick={() => onSaveToAccount(override!)}>
                Save to the account
              </Button>
            )}
          </span>
        }
      />
    )
  }

  return (
    <div className={cn(FIELD, className)} data-ledger-value={state}>
      <Tip tip={tip}>
        <span className={cn(LABEL, TIP_TRIGGER)}>{label}</span>
      </Tip>
      {state === 'ledger' ? (
        <output className="h-7 content-center text-xs tabular-nums">{shown(ledgerValue!)}</output>
      ) : (
        <output className="h-7 content-center text-destructive text-xs">Not in the ledger</output>
      )}
      <span className="flex flex-wrap items-center gap-x-1 text-muted-foreground text-xs">
        <span>{state === 'ledger' ? from : <>Enter it on {source}, or for this scenario only.</>}</span>
        <Button
          type="button"
          variant="ghost"
          className={ACTION}
          onClick={() => onOverride(ledgerValue ?? 0)}
          aria-label={`Override ${label.toLowerCase()} in this scenario`}
        >
          Override in this scenario
        </Button>
      </span>
    </div>
  )
}
