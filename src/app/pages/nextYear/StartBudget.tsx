import { useState } from 'react'
import { toast } from 'sonner'
import { useBudgetLines, useBudgets } from '@/app/budget/budgetData.ts'
import { type BudgetTracking, useBudgetTracking } from '@/app/budget/budgetTracking.ts'
import { type StartFrom, startCommands } from '@/app/budget/startBudget.ts'
import { Field, SelectField } from '@/app/components/fields.tsx'
import { useAccounts, useEditable } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import { yearEndForecast } from '@/engine/budget/forecast.ts'
import { budgetTemplates } from '@/engine/budget/start.ts'
import { GOAL_LINE_ROLE, type GoalSpending, goalSpendingIn } from '@/engine/goals/budgetOffer.ts'
import { genBdlnId } from '@/ledger/budget/BdlnId.ts'
import type { LedgerCommand } from '@/ledger/compensation.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents } from '@/lib/format.ts'
import { runLedgerBatch } from '@/state/ledgerUndo.ts'
import { usePrepared } from '@/state/scenario.ts'

// Starting a budget [FR-BUD-12, FR-BUD-1, D: OQ-BUD-13, D: OQ-BUD-14]: from the year before's budget rolled forward
// (next year's from this year's, the year after's from next year's draft), from the last twelve months' actuals, from
// a template for the household's life stage, or blank. A budget started mid-year still covers the whole year. Goals
// that spend in the year are offered as one-time lines linked to them [P15.8, Q12].

type Choice = 'forecast' | 'roll' | 'average' | 'same-month' | 'template' | 'blank'

export function StartBudget({ year }: { year: number }) {
  const editable = useEditable()
  const accounts = useAccounts()
  const before = useBudgets().find((b) => b.year === year - 1)
  const beforeLines = useBudgetLines(before?.id)
  const [picked, setChoice] = useState<Choice | null>(null)
  // Until the user picks, roll forward when there's a budget before this one (it may load after the first render).
  const tracking = useBudgetTracking(before, beforeLines)
  // This year's active budget has a forecast: next year starts from it (FR-BUD-1, FR-BUD-18).
  const hasForecast = before?.status === 'active'
  const choice: Choice = picked ?? (hasForecast ? 'forecast' : before ? 'roll' : 'average')
  const [inflation, setInflation] = useState(0.03)
  const [templateId, setTemplateId] = useState(budgetTemplates[0]!.id)
  const [busy, setBusy] = useState(false)
  const goals = useGoalOffer(year)

  const options: { value: Choice; label: string; disabled?: boolean }[] = [
    ...(hasForecast
      ? [
          {
            value: 'forecast' as const,
            label: `From the ${year - 1} forecast (actuals so far plus what’s still budgeted)`,
          },
        ]
      : []),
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
        choice === 'forecast'
          ? {
              kind: 'forecast',
              lines: beforeLines,
              ...forecastMaps(tracking),
              fromYear: year - 1,
              inflation,
            }
          : choice === 'roll'
            ? { kind: 'roll', lines: beforeLines, fromYear: year - 1, inflation }
            : choice === 'average' || choice === 'same-month'
              ? { kind: 'actuals', mode: choice }
              : choice === 'template'
                ? { kind: 'template', templateId }
                : { kind: 'blank' }
      const { commands, missing } = await startCommands(year, from, accounts, todayIso())
      const bdgtId = (commands[0]!.input as { id: string }).id
      if (await runLedgerBatch([...commands, ...goals.commands(bdgtId)], `Start the ${year} budget`)) {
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
      {(choice === 'roll' || choice === 'forecast') && (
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
      {goals.offer}
      <Button className="self-start" disabled={!editable || busy} onClick={() => void start()}>
        Start the {year} budget
      </Button>
    </section>
  )
}

/** Each line's budget for the year and its forecast. */
function forecastMaps(t: BudgetTracking): { budgeted: Map<string, number>; forecast: Map<string, number> } {
  const rows = yearEndForecast(
    t.occurrences,
    (o) => (o.part === 'interest' ? undefined : o.lineId),
    t.actuals.byLine,
    t.today,
  )
  return {
    budgeted: new Map([...rows].map(([k, r]) => [k, r.budget])),
    forecast: new Map([...rows].map(([k, r]) => [k, r.forecast])),
  }
}

/**
 * Goals that spend in the year, offered as one-time lines linked to each goal [P15.8, Q12]: checked by default, on the
 * expense account the goal's kind suggests. The plan counts them as the goals' spending, so nothing is counted twice.
 */
function useGoalOffer(year: number) {
  const prep = usePrepared()
  const accounts = useAccounts()
  const expense = accounts.filter((a) => a.acctType === 'EXPENSE')
  const spending: GoalSpending[] = prep ? goalSpendingIn(prep, year) : []
  const [choice, setChoice] = useState<Record<string, { on: boolean; acctId?: string }>>({})
  const defaultAcct = (kind: string) =>
    (
      expense.find((a) => a.role === (GOAL_LINE_ROLE[kind] ?? 'discretionary')) ??
      expense.find((a) => a.role === 'discretionary') ??
      expense[0]
    )?.id as string | undefined
  const pick = (g: GoalSpending) => ({ on: true, acctId: defaultAcct(g.kind), ...choice[g.goalId] })
  const commands = (bdgtId: string): LedgerCommand[] =>
    spending.flatMap((g) => {
      const c = pick(g)
      if (!c.on || !c.acctId) return []
      return [
        {
          entity: 'budgetLines',
          method: 'createBudgetLine',
          input: {
            id: genBdlnId(),
            bdgtId,
            acctId: c.acctId,
            description: g.name,
            pattern: { kind: 'one-time', date: `${year}-${String(g.month).padStart(2, '0')}-01`, amount: g.cents },
            goalId: g.goalId,
          },
        } as LedgerCommand,
      ]
    })
  const offer =
    spending.length === 0 ? null : (
      <fieldset className="grid gap-2 rounded-md border border-dashed p-3" aria-label={`Goals in ${year}`}>
        <legend className="px-1 font-medium">Goals that spend in {year}</legend>
        <p className="text-muted-foreground text-xs">
          Each becomes a one-time line linked to its goal, at its expected cost. The plan counts the line as the goal’s
          spending, not twice.
        </p>
        {spending.map((g) => {
          const c = pick(g)
          return (
            <div key={g.goalId} className="flex flex-wrap items-center gap-2" data-testid="goal-offer">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={c.on}
                  onChange={(e) => setChoice((m) => ({ ...m, [g.goalId]: { ...c, on: e.target.checked } }))}
                />
                {g.name}: {formatCents(g.cents)} in{' '}
                {new Date(Date.UTC(year, g.month - 1, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })}
              </label>
              <SelectField
                label={`Account for ${g.name}`}
                tip="The expense account the goal's line goes on; its actuals are tracked against the line."
                value={c.acctId ?? ''}
                options={expense.map((a) => ({ value: a.id as string, label: a.name }))}
                onChange={(v) => setChoice((m) => ({ ...m, [g.goalId]: { ...c, acctId: v } }))}
                className="max-w-56"
              />
            </div>
          )
        })}
      </fieldset>
    )
  return { offer, commands }
}
