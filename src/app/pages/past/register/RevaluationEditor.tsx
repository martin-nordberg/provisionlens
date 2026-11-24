import { type KeyboardEvent, useRef, useState } from 'react'
import { runCommand } from '@/app/ledger/ledgerData.ts'
import { LEDGER_TIPS } from '@/app/ledger/ledgerTips.ts'
import { Button } from '@/components/ui/button'
import { revaluationEntries } from '@/ledger/transactions/revaluation.ts'
import { genTxnId } from '@/ledger/transactions/TxnId.ts'
import { formatCents } from '@/lib/format.ts'
import { AmountField, DateField } from './registerFields.tsx'

// A revaluation in an investment or property register [FR-LED-9, D: OQ-LED-5]: the value a statement (or an
// estimate) shows on a date. The change from the register's balance is entered against Net Worth. Enter saves;
// Escape cancels.

export function RevaluationEditor({
  acctId,
  date,
  balanceAt,
  onDone,
}: {
  acctId: string
  date: string
  /** The register's balance at the end of a date. */
  balanceAt: (date: string) => number
  onDone: () => void
}) {
  const [when, setWhen] = useState(date)
  const [value, setValue] = useState<number | null>(balanceAt(date))
  const saveRef = useRef<() => Promise<void>>(async () => {})
  const current = balanceAt(when)
  const change = (value ?? current) - current

  const save = async () => {
    const entries = revaluationEntries(acctId, current, value ?? current)
    if (!entries) return onDone()
    const ok = await runCommand('transactions', 'createTransaction', {
      id: genTxnId(),
      postDate: when,
      description: 'Revaluation',
      entries,
    })
    if (ok) onDone()
  }
  saveRef.current = save

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onDone()
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      e.stopPropagation()
      ;(e.target as HTMLElement).blur?.()
      setTimeout(() => void saveRef.current(), 0)
    }
  }

  return (
    <fieldset
      aria-label="Revaluation"
      className="flex flex-wrap items-end gap-2 border-y-2 border-ring bg-accent/40 p-2"
      onKeyDown={onKeyDown}
    >
      <DateField label="Value date" tip={LEDGER_TIPS['revalue.date']} value={when} onChange={setWhen} />
      <AmountField
        label="Value"
        tip={LEDGER_TIPS['revalue.value']}
        cents={value}
        onChange={setValue}
        autoFocus
        className="w-40"
      />
      <p className="pb-1 text-sm" data-testid="revaluation-change">
        {change === 0 ? 'No change' : `Change: ${formatCents(change, { plus: true })}`}
      </p>
      <Button type="button" size="sm" onClick={() => void save()}>
        Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
    </fieldset>
  )
}
