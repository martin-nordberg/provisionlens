import { Link } from '@tanstack/react-router'
import { Plus, X } from 'lucide-react'
import {
  type BudgetRow,
  describePattern,
  patternFor,
  type QuickPattern,
  quickOf,
  quickPatterns,
  toCents,
  toDollars,
} from '@/app/budget/budgetRows.ts'
import { Field, FieldRow, Panel, SelectField, SwitchField } from '@/app/components/fields.tsx'
import { Button } from '@/components/ui/button'
import { builtInProfiles } from '@/engine/budget/profiles.ts'
import type { Frequency, Pattern, SeasonalProfile } from '@/ledger/budget/pattern.ts'
import { useActiveScenario } from '@/state/scenario.ts'

// The pattern inspector [FR-BUD-6 to FR-BUD-10, FR-BUD-13]: every detail of the selected line's pattern — frequency,
// anchor, duration, steps and weekend shifting for recurring lines; monthly amounts or a profile for seasonal ones;
// the rate and base for percentages; the payment day and any override or extra principal for loan payments; and the
// rollover and earmark options [FR-BUD-20].

type Props = {
  row: BudgetRow
  year: number
  profiles: readonly SeasonalProfile[]
  /** The line's account offers the loan-payment pattern. */
  loan: boolean
  readOnly: boolean
  onChange: (row: BudgetRow) => void
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const shiftOptions = [
  { value: 'none', label: 'Keep the date' },
  { value: 'earlier', label: 'Friday before' },
  { value: 'later', label: 'Monday after' },
]

type Every = 'week' | 'semimonth' | 'month' | 'year'
const frequencyOptions: { value: Every; label: string }[] = [
  { value: 'week', label: 'Every N weeks' },
  { value: 'semimonth', label: 'Twice a month' },
  { value: 'month', label: 'Every N months' },
  { value: 'year', label: 'Every N years' },
]

const defaultFrequency = (unit: Every): Frequency =>
  unit === 'semimonth' ? { unit, days: [1, 15] } : unit === 'month' ? { unit, every: 1 } : { unit, every: 1 }

export function PatternInspector({ row, year, profiles, loan, readOnly, onChange }: Props) {
  const p = row.pattern
  const set = (pattern: Pattern) => !readOnly && onChange({ ...row, pattern })
  const kinds = quickPatterns.filter((q) => q.value !== 'custom' && (q.value !== 'loan-payment' || loan))
  return (
    <div className="grid gap-4">
      <Panel title="Pattern" description={describePattern(p)}>
        <FieldRow>
          <SelectField
            label="Kind"
            tip="How the line's amounts fall: on a schedule, by season, once, spread over the year, as a percentage, or as a loan payment."
            value={quickOf(p)}
            options={[...kinds, ...(quickOf(p) === 'custom' ? [{ value: 'custom' as const, label: 'Custom' }] : [])]}
            onChange={(v) => v !== quickOf(p) && set(patternFor(v as QuickPattern, year, p))}
          />
        </FieldRow>
        {p.kind === 'recurring' && <RecurringFields p={p} set={set} />}
        {p.kind === 'seasonal' && <SeasonalFields p={p} set={set} profiles={profiles} />}
        {p.kind === 'one-time' && (
          <FieldRow>
            <Field
              label="Date"
              tip="The day the amount falls."
              type="date"
              value={p.date}
              onCommit={(v) => v && set({ ...p, date: v as never })}
            />
            <Field
              label="Amount"
              tip="The one-time amount."
              type="currency"
              value={toDollars(p.amount)}
              min={0}
              onCommit={(v) => set({ ...p, amount: toCents(v as number) })}
            />
          </FieldRow>
        )}
        {p.kind === 'irregular' && (
          <FieldRow>
            <Field
              label="Year’s total"
              tip="What you expect to spend over the year, spread evenly by month for tracking."
              type="currency"
              value={toDollars(p.annual)}
              min={0}
              onCommit={(v) => set({ ...p, annual: toCents(v as number) })}
            />
          </FieldRow>
        )}
        {p.kind === 'percentage' && (
          <FieldRow>
            <Field
              label="Rate"
              tip="The share of income, such as 10% for a tithe."
              type="percent"
              value={p.rate}
              min={0}
              max={1}
              onCommit={(v) => set({ ...p, rate: v as number })}
            />
            <SelectField
              label="Of"
              tip="Gross income is before taxes; net income is after withholding and payroll taxes."
              value={p.base}
              options={[
                { value: 'gross-income', label: 'Gross income' },
                { value: 'net-income', label: 'Net income' },
              ]}
              onChange={(v) => set({ ...p, base: v })}
            />
          </FieldRow>
        )}
        {p.kind === 'loan-payment' && (
          <FieldRow>
            <Field
              label="Day"
              tip="The day of the month the payment is due; 31 means the last day."
              type="integer"
              value={p.day}
              min={1}
              max={31}
              onCommit={(v) => set({ ...p, day: v as number })}
            />
            <Field
              label="Payment"
              tip="Leave blank to use the loan's monthly payment from its account."
              type="currency"
              optional
              value={toDollars(p.amount)}
              min={0}
              onCommit={(v) => set({ ...p, amount: v === undefined ? undefined : toCents(v as number) })}
            />
            <Field
              label="Extra principal"
              tip="Regular extra principal paid with each payment."
              type="currency"
              optional
              value={toDollars(p.extra)}
              min={0}
              onCommit={(v) => set({ ...p, extra: v === undefined ? undefined : toCents(v as number) })}
            />
            <ShiftField value={p.shift} onChange={(shift) => set({ ...p, shift })} />
          </FieldRow>
        )}
      </Panel>
      <Panel title="Tracking">
        <FieldRow>
          <SwitchField
            label="Roll over unspent amounts"
            tip="What isn't spent in a month carries into the next ones. On by default for earmarked irregular lines."
            checked={row.rollover ?? (row.earmark === true && p.kind === 'irregular')}
            onChange={(rollover) => !readOnly && onChange({ ...row, rollover })}
          />
          {p.kind === 'irregular' && (
            <SwitchField
              label="Earmark (sinking fund)"
              tip="Set the monthly share aside inside your cash, and spend it down as the expenses come."
              checked={row.earmark ?? false}
              onChange={(earmark) => !readOnly && onChange({ ...row, earmark })}
            />
          )}
        </FieldRow>
        <GoalLink row={row} />
      </Panel>
    </div>
  )
}

/** A line the plan counts as a goal's [P15.8]: a goal's spending, or an earmark a goal owns. */
function GoalLink({ row }: { row: BudgetRow }) {
  const s = useActiveScenario()
  const acctId = row.target.startsWith('a:') ? row.target.slice(2) : undefined
  const spends = row.goalId ? s?.goals.find((g) => g.id === row.goalId) : undefined
  const saves = row.earmark && acctId ? s?.goals.find((g) => g.earmark === acctId) : undefined
  const goal = spends ?? saves
  if (!goal) return null
  return (
    <p className="text-xs" data-testid="line-goal">
      {spends ? 'This line is the goal ' : 'This earmark saves for the goal '}
      <Link to="/goals/$goalId" params={{ goalId: goal.id }} className="text-brand underline underline-offset-2">
        {goal.name}
      </Link>
      {spends
        ? ': the plan counts it as the goal’s spending, not the budget’s.'
        : ': the plan counts its line as the goal’s saving, not spending.'}
    </p>
  )
}

function ShiftField({
  value,
  onChange,
}: {
  value: string | undefined
  onChange: (v: 'none' | 'earlier' | 'later') => void
}) {
  return (
    <SelectField
      label="On a weekend"
      tip="Whether a date that falls on a Saturday or Sunday moves to the Friday before or the Monday after. Holidays aren't considered."
      value={(value ?? 'none') as 'none' | 'earlier' | 'later'}
      options={shiftOptions as { value: 'none' | 'earlier' | 'later'; label: string }[]}
      onChange={onChange}
    />
  )
}

type Recurring = Extract<Pattern, { kind: 'recurring' }>

function RecurringFields({ p, set }: { p: Recurring; set: (p: Pattern) => void }) {
  const f = p.frequency
  return (
    <>
      <FieldRow>
        <Field
          label="Amount"
          tip="Each occurrence's amount, before any change below."
          type="currency"
          value={toDollars(p.amount)}
          min={0}
          onCommit={(v) => set({ ...p, amount: toCents(v as number) })}
        />
        <SelectField
          label="Repeats"
          tip="How often the amount falls."
          value={f.unit}
          options={frequencyOptions}
          onChange={(unit) => set({ ...p, frequency: defaultFrequency(unit) })}
        />
        {f.unit !== 'semimonth' && (
          <Field
            label={f.unit === 'week' ? 'Every N weeks' : f.unit === 'month' ? 'Every N months' : 'Every N years'}
            tip="1 for every week, month or year; 2 for every other; 3 months for quarterly; 6 for twice a year."
            type="integer"
            value={f.every}
            min={1}
            max={f.unit === 'week' ? 52 : f.unit === 'month' ? 60 : 50}
            onCommit={(v) => set({ ...p, frequency: { ...f, every: v as number } })}
          />
        )}
        {f.unit === 'semimonth' &&
          ([0, 1] as const).map((k) => (
            <Field
              key={k}
              label={k === 0 ? 'First day' : 'Second day'}
              tip="A day of the month; 31 means the last day."
              type="integer"
              value={f.days[k]}
              min={1}
              max={31}
              onCommit={(v) => {
                const days = [...f.days] as [number, number]
                days[k] = v as number
                set({ ...p, frequency: { ...f, days } })
              }}
            />
          ))}
        {f.unit === 'month' && (
          <Field
            label="Day of month"
            tip="Leave blank for the first date's day; 31 means the last day of every month."
            type="integer"
            optional
            value={f.day}
            min={1}
            max={31}
            onCommit={(v) => set({ ...p, frequency: { ...f, day: v as number | undefined } })}
          />
        )}
        <Field
          label="First date"
          tip="The first occurrence; the schedule runs from here, so a biweekly paycheck's date sets which Fridays."
          type="date"
          value={p.anchor}
          onCommit={(v) => v && set({ ...p, anchor: v as never })}
        />
        <ShiftField value={p.shift} onChange={(shift) => set({ ...p, shift })} />
      </FieldRow>
      <FieldRow>
        <Field
          label="Starts"
          tip="Optional: no occurrences before this date, such as daycare from September."
          type="date"
          optional
          value={p.start}
          onCommit={(v) => set({ ...p, start: v as never })}
        />
        <Field
          label="Ends"
          tip="Optional: no occurrences after this date."
          type="date"
          optional
          value={p.end}
          onCommit={(v) => set({ ...p, end: v as never })}
        />
        <Field
          label="Times"
          tip="Optional: the number of occurrences from the first date, such as 10 remaining car payments."
          type="integer"
          optional
          value={p.count}
          min={1}
          onCommit={(v) => set({ ...p, count: v as number | undefined })}
        />
      </FieldRow>
      <div className="grid gap-1">
        <span className="text-muted-foreground text-xs">Changes within the year (a raise, a rent increase)</span>
        {(p.steps ?? []).map((s, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids; editing keeps their order
          <div key={i} className="flex items-end gap-2">
            <Field
              label="From"
              tip="The date the new amount applies from."
              type="date"
              value={s.from}
              onCommit={(v) =>
                v && set({ ...p, steps: p.steps!.map((x, j) => (j === i ? { ...x, from: v as never } : x)) })
              }
            />
            <Field
              label="Amount"
              tip="The amount from that date on."
              type="currency"
              value={toDollars(s.amount)}
              min={0}
              onCommit={(v) =>
                set({ ...p, steps: p.steps!.map((x, j) => (j === i ? { ...x, amount: toCents(v as number) } : x)) })
              }
            />
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Remove this change"
              onClick={() => set({ ...p, steps: p.steps!.filter((_, j) => j !== i) })}
            >
              <X />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          variant="outline"
          className="justify-self-start"
          onClick={() =>
            set({
              ...p,
              steps: [...(p.steps ?? []), { from: `${p.anchor.slice(0, 4)}-07-01` as never, amount: p.amount }],
            })
          }
        >
          <Plus /> Add a change
        </Button>
      </div>
    </>
  )
}

type Seasonal = Extract<Pattern, { kind: 'seasonal' }>

function SeasonalFields({
  p,
  set,
  profiles,
}: {
  p: Seasonal
  set: (p: Pattern) => void
  profiles: readonly SeasonalProfile[]
}) {
  const byMonth = p.monthly !== undefined
  const names = [...profiles, ...builtInProfiles].map((x) => x.name)
  return (
    <>
      <FieldRow>
        <SelectField
          label="Enter"
          tip="Twelve monthly amounts, or a year's total spread by a seasonal profile."
          value={byMonth ? 'months' : 'profile'}
          options={[
            { value: 'profile', label: 'Total and profile' },
            { value: 'months', label: 'Monthly amounts' },
          ]}
          onChange={(v) =>
            set(
              v === 'months'
                ? {
                    kind: 'seasonal',
                    monthly: Array(12).fill(Math.round((p.annual ?? 0) / 12)),
                    day: p.day,
                    shift: p.shift,
                  }
                : {
                    kind: 'seasonal',
                    annual: (p.monthly ?? []).reduce((s, x) => s + x, 0),
                    profile: 'Even',
                    day: p.day,
                    shift: p.shift,
                  },
            )
          }
        />
        {!byMonth && (
          <>
            <Field
              label="Year’s total"
              tip="The year's total, split by the profile to the cent."
              type="currency"
              value={toDollars(p.annual)}
              min={0}
              onCommit={(v) => set({ ...p, annual: toCents(v as number) })}
            />
            <SelectField
              label="Profile"
              tip="Twelve monthly weights: Heating is high in winter, Cooling in summer."
              value={p.profile ?? 'Even'}
              options={names.map((n) => ({ value: n, label: n }))}
              onChange={(profile) => set({ ...p, profile })}
            />
          </>
        )}
        <Field
          label="Day"
          tip="The day of each month the amount falls; 31 means the last day."
          type="integer"
          optional
          value={p.day}
          min={1}
          max={31}
          onCommit={(v) => set({ ...p, day: v as number | undefined })}
        />
        <ShiftField value={p.shift} onChange={(shift) => set({ ...p, shift })} />
      </FieldRow>
      {byMonth && (
        <FieldRow>
          {MONTHS.map((m, i) => (
            <Field
              key={m}
              label={m}
              tip={`The amount in ${m}.`}
              type="currency"
              value={toDollars(p.monthly![i])}
              min={0}
              onCommit={(v) => set({ ...p, monthly: p.monthly!.map((x, j) => (j === i ? toCents(v as number) : x)) })}
            />
          ))}
        </FieldRow>
      )}
    </>
  )
}
