import { useState } from 'react'
import { toast } from 'sonner'
import { useBudgetLines, useBudgets } from '@/app/budget/budgetData.ts'
import { type StartFrom, startCommands } from '@/app/budget/startBudget.ts'
import { Field, SelectField } from '@/app/components/fields.tsx'
import { useAccounts, useEditable } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import { budgetTemplates } from '@/engine/budget/start.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { runLedgerBatch } from '@/state/ledgerUndo.ts'

// Starting a budget [FR-BUD-12, FR-BUD-1, D: OQ-BUD-13, D: OQ-BUD-14]: from the year before's budget rolled forward
// (next year's from this year's, the year after's from next year's draft), from the last twelve months' actuals, from
// a template for the household's life stage, or blank. A budget started mid-year still covers the whole year.

type Choice = 'roll' | 'average' | 'same-month' | 'template' | 'blank'

export function StartBudget({ year }: { year: number }) {
  const editable = useEditable()
  const accounts = useAccounts()
  const before = useBudgets().find((b) => b.year === year - 1)
  const beforeLines = useBudgetLines(before?.id)
  const [picked, setChoice] = useState<Choice | null>(null)
  // Until the user picks, roll forward when there's a budget before this one (it may load after the first render).
  const choice: Choice = picked ?? (before ? 'roll' : 'average')
  const [inflation, setInflation] = useState(0.03)
  const [templateId, setTemplateId] = useState(budgetTemplates[0]!.id)
  const [busy, setBusy] = useState(false)

  const options: { value: Choice; label: string; disabled?: boolean }[] = [
    {
      value: 'roll',
      label: before ? `From the ${year - 1} budget, rolled forward` : `From the ${year - 1} budget (there isn’t one)`,
      disabled: !before,
    },
    { value: 'average', label: 'From the last 12 months’ actuals: monthly averages' },
    { value: 'same-month', label: 'From the last 12 months’ actuals: the same months' },
    { value: 'template', label: 'From a template' },
    { value: 'blank', label: 'Blank' },
  ]

  const start = async () => {
    setBusy(true)
    try {
      const from: StartFrom =
        choice === 'roll'
          ? { kind: 'roll', lines: beforeLines, fromYear: year - 1, inflation }
          : choice === 'average' || choice === 'same-month'
            ? { kind: 'actuals', mode: choice }
            : choice === 'template'
              ? { kind: 'template', templateId }
              : { kind: 'blank' }
      const { commands, missing } = await startCommands(year, from, accounts, todayIso())
      if (await runLedgerBatch(commands, `Start the ${year} budget`)) {
        if (missing.length > 0) {
          toast.info(
            `No account has these roles yet, so their lines were left out: ${missing.join(', ')}. Give an account the role in Setup › Role map to add them.`,
          )
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label={`Start the ${year} budget`}
      className="flex max-w-xl flex-col gap-3 rounded-md border p-4 text-sm"
    >
      <p>
        There’s no budget for {year} yet. Start it from one of these; you can change every line afterwards. A budget
        always covers the whole year.
      </p>
      <fieldset className="grid gap-1">
        <legend className="sr-only">Start from</legend>
        {options.map((o) => (
          <label key={o.value} className="flex items-center gap-2">
            <input
              type="radio"
              name="start-from"
              value={o.value}
              checked={choice === o.value}
              disabled={o.disabled}
              onChange={() => setChoice(o.value)}
            />
            {o.label}
          </label>
        ))}
      </fieldset>
      {choice === 'roll' && (
        <Field
          label="Raise amounts by"
          tip="Inflation for the year: amounts grow by this much, except loan payments and percentages."
          type="percent"
          value={inflation}
          min={0}
          max={0.5}
          onCommit={(v) => setInflation(v as number)}
          className="max-w-40"
        />
      )}
      {choice === 'template' && (
        <SelectField
          label="Template"
          tip="Typical lines for a life stage, put on the accounts that have each line's role."
          value={templateId}
          options={budgetTemplates.map((t) => ({ value: t.id, label: `${t.label}: ${t.description}` }))}
          onChange={setTemplateId}
        />
      )}
      <Button className="self-start" disabled={!editable || busy} onClick={() => void start()}>
        Start the {year} budget
      </Button>
    </section>
  )
}
