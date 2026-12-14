import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { startCommands } from '@/app/budget/startBudget.ts'
import { Field, FieldRow, SelectField, SwitchField } from '@/app/components/fields.tsx'
import { loadFilePlan } from '@/app/files/planSync.ts'
import { newPlens, usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts } from '@/app/ledger/ledgerData.ts'
import { usePersonLabels } from '@/app/views/setup/people.ts'
import { Button } from '@/components/ui/button'
import { budgetTemplates } from '@/engine/budget/start.ts'
import { supportedStates } from '@/engine/tax/state/index.ts'
import { chartCommands } from '@/ledger/charts/applyChart.ts'
import { type ChartId, chartById, charts, withPeopleNames } from '@/ledger/charts/charts.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { cn } from '@/lib/utils'
import type { PlanDocument } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'
import { updateScenario } from '@/state/scenario.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { PageHeader } from '../PageHeader.tsx'
import {
  type AdultAnswer,
  defaultAdult,
  planFromAnswers,
  STEPS,
  suggestedChart,
  suggestedGoals,
  suggestedTemplate,
  useOnboarding,
} from './onboarding.ts'

// Onboarding [FR-HLP-3, FR-LED-8, FR-PRD-4]: create the file; answer a few life-stage questions; take the chart of
// accounts they suggest; enter starting balances (or import statements); start a budget from a suggested template;
// pick goals for the stage; then where retirement's facts go, last, as the order of work has it (Q1, P15.11). Every
// step can be skipped and come back to from the step list (and the Dashboard checklist).

const NET_WORTH = 'acctnetworth0000000000000000'

export function OnboardingPage() {
  const step = useOnboarding((s) => s.step)
  const done = useOnboarding((s) => s.done)
  const set = useOnboarding((s) => s.set)
  const navigate = useNavigate()
  const next = () => {
    const d = new Set(done)
    d.add(step)
    if (step >= STEPS.length - 1) {
      set({ done: d })
      void navigate({ to: '/' })
      toast.success('You’re set up. The Dashboard checklist shows anything left to do.')
      return
    }
    set({ step: step + 1, done: d })
  }
  return (
    <div className="grid max-w-4xl gap-4 p-4">
      <PageHeader
        title="Set up your household"
        description="A few questions and suggestions. Skip any step and come back to it."
      />
      <nav aria-label="Setup steps">
        <ol className="flex flex-wrap gap-1 text-xs">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                aria-current={i === step ? 'step' : undefined}
                onClick={() => set({ step: i })}
                className={cn(
                  'rounded-full border px-3 py-1',
                  i === step && 'border-brand bg-brand/10 font-semibold',
                  done.has(i) && i !== step && 'text-muted-foreground',
                )}
              >
                {i + 1}. {s}
                {done.has(i) ? ' ✓' : ''}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <section aria-label={`Step ${step + 1}: ${STEPS[step]}`} className="grid gap-3 rounded-lg border p-4">
        {step === 0 && <FileStep onDone={next} />}
        {step === 1 && <HouseholdStep onDone={next} />}
        {step === 2 && <AccountsStep onDone={next} />}
        {step === 3 && <BalancesStep onDone={next} />}
        {step === 4 && <BudgetStep onDone={next} />}
        {step === 5 && <GoalsStep onDone={next} />}
        {step === 6 && <RetirementStep />}
        <div className="flex gap-2 border-t pt-3">
          {step > 0 && (
            <Button variant="ghost" size="sm" onClick={() => set({ step: step - 1 })}>
              Back
            </Button>
          )}
          <Button variant="outline" size="sm" className="ml-auto" onClick={next}>
            {step === STEPS.length - 1 ? 'Finish' : 'Skip'}
          </Button>
        </div>
      </section>
    </div>
  )
}

function NeedsFile() {
  return <p className="text-muted-foreground text-sm">This step needs a file: go back to step 1 to create one.</p>
}

function FileStep({ onDone }: { onDone: () => void }) {
  const file = usePlensFile((s) => s.file)
  if (file)
    return (
      <>
        <h2 className="font-semibold">Your file</h2>
        <p className="text-sm">
          Setting up <strong>{file.name}</strong>.
        </p>
        <div>
          <Button size="sm" onClick={onDone}>
            Next
          </Button>
        </div>
      </>
    )
  return (
    <>
      <h2 className="font-semibold">Create your file</h2>
      <p className="text-muted-foreground text-sm">
        Everything is kept in one file on this computer, protected by a password you choose. Nothing is sent anywhere.
      </p>
      <div>
        <Button
          size="sm"
          onClick={async () => {
            await newPlens()
            if (usePlensFile.getState().file) onDone()
          }}
        >
          Create the file…
        </Button>
      </div>
    </>
  )
}

function HouseholdStep({ onDone }: { onDone: () => void }) {
  const answers = useOnboarding((s) => s.answers)
  const set = useOnboarding((s) => s.set)
  const file = usePlensFile((s) => s.file)
  const a = answers
  const setAdult = (i: number, patch: Partial<AdultAnswer>) =>
    set({ answers: { ...a, adults: a.adults.map((x, k) => (k === i ? { ...x, ...patch } : x)) } })
  const save = async () => {
    if (!file) return onDone()
    const stored = await getStoreClient().request('planGet', {})
    const plan = planFromAnswers(a, (stored?.doc as PlanDocument | undefined) ?? null)
    await getStoreClient().request('planPut', { doc: plan })
    await loadFilePlan()
    onDone()
  }
  return (
    <>
      <h2 className="font-semibold">Your household</h2>
      <p className="text-muted-foreground text-sm">
        Who is in it, where you live, and whether you work. Ages set what the plan models.
      </p>
      <FieldRow>
        <SelectField
          label="Adults"
          tip="One adult, or a married couple planning together."
          value={a.adults.length}
          options={[
            { value: 1, label: 'One' },
            { value: 2, label: 'Two (married)' },
          ]}
          onChange={(v) =>
            set({
              answers: {
                ...a,
                adults: v === 1 ? [a.adults[0]!] : [a.adults[0]!, a.adults[1] ?? defaultAdult('Person 2', 35)],
              },
            })
          }
        />
        <SelectField
          label="State"
          tip="Where you live; it sets the state income tax."
          value={a.state}
          options={supportedStates.map((s) => ({ value: s.code, label: s.name }))}
          onChange={(v) => set({ answers: { ...a, state: v } })}
        />
        <SwitchField
          label="We own our home"
          tip="Owners plan the mortgage and home costs; renters may want a house goal."
          checked={a.homeowner}
          onChange={(v) => set({ answers: { ...a, homeowner: v } })}
        />
      </FieldRow>
      {a.adults.map((x, i) => (
        <fieldset
          key={i === 0 ? 'person1' : 'person2'}
          className="grid gap-1 rounded border p-2"
          aria-label={`Adult ${i + 1}`}
        >
          <legend className="px-1 text-xs">Adult {i + 1}</legend>
          <FieldRow>
            <Field
              label="Name"
              tip="Used on every page instead of Person 1 or Person 2."
              type="text"
              value={x.name}
              onCommit={(v) => setAdult(i, { name: String(v) })}
            />
            <Field
              label="Birth year"
              tip="The year they were born; it sets ages for Social Security, Medicare and RMDs."
              type="integer"
              value={x.birthYear}
              min={1920}
              max={new Date().getFullYear() - 16}
              onCommit={(v) => setAdult(i, { birthYear: Number(v) })}
            />
            <SelectField
              label="Sex"
              tip="Only for life-expectancy tables."
              value={x.sex}
              options={[
                { value: 'female', label: 'Female' },
                { value: 'male', label: 'Male' },
              ]}
              onChange={(v) => setAdult(i, { sex: v })}
            />
            <SwitchField
              label="Working"
              tip="Earning pay or running a business now."
              checked={x.working}
              onChange={(v) => setAdult(i, { working: v })}
            />
            {x.working ? (
              <>
                <Field
                  label="Yearly pay"
                  tip="Gross pay (or a business’s net profit) per year, before taxes."
                  type="currency"
                  value={x.salary}
                  min={0}
                  onCommit={(v) => setAdult(i, { salary: Number(v) })}
                />
                <Field
                  label="Retire at age"
                  tip="The age they plan to stop working."
                  type="integer"
                  value={x.retireAge}
                  min={40}
                  max={80}
                  onCommit={(v) => setAdult(i, { retireAge: Number(v) })}
                />
                <SwitchField
                  label="Self-employed"
                  tip="Their pay is a business’s profit: self-employment tax and a SEP IRA or solo 401(k)."
                  checked={x.selfEmployed}
                  onChange={(v) => setAdult(i, { selfEmployed: v })}
                />
              </>
            ) : (
              <Field
                label="Social Security per month"
                tip="Their benefit now, if they’re already claiming; 0 if not yet."
                type="currency"
                value={x.socialSecurity}
                min={0}
                onCommit={(v) => setAdult(i, { socialSecurity: Number(v) })}
              />
            )}
          </FieldRow>
        </fieldset>
      ))}
      <div className="grid gap-1">
        <h3 className="font-medium text-sm">Children and other dependents</h3>
        {a.dependents.map((d, i) => (
          <FieldRow key={d.id}>
            <Field
              label={`Dependent ${i + 1}`}
              tip="Their name, used by goals such as college."
              type="text"
              value={d.name}
              onCommit={(v) =>
                set({
                  answers: { ...a, dependents: a.dependents.map((x, k) => (k === i ? { ...x, name: String(v) } : x)) },
                })
              }
            />
            <Field
              label="Birth year"
              tip="The year they were born (a future year for a planned child)."
              type="integer"
              value={d.birthYear}
              min={1950}
              max={2100}
              onCommit={(v) =>
                set({
                  answers: {
                    ...a,
                    dependents: a.dependents.map((x, k) => (k === i ? { ...x, birthYear: Number(v) } : x)),
                  },
                })
              }
            />
          </FieldRow>
        ))}
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              set({
                answers: {
                  ...a,
                  dependents: [
                    ...a.dependents,
                    {
                      id: crypto.randomUUID(),
                      name: `Child ${a.dependents.length + 1}`,
                      birthYear: new Date().getFullYear() - 5,
                    },
                  ],
                },
              })
            }
          >
            Add a dependent
          </Button>
        </div>
      </div>
      <div>
        <Button size="sm" onClick={() => void save()}>
          Save and continue
        </Button>
      </div>
    </>
  )
}

function AccountsStep({ onDone }: { onDone: () => void }) {
  const answers = useOnboarding((s) => s.answers)
  const file = usePlensFile((s) => s.file)
  const accounts = useAccounts()
  const [chart, setChart] = useState<ChartId>(suggestedChart(answers))
  const people = usePersonLabels()
  if (!file) return <NeedsFile />
  const existing = accounts.filter((a) => a.id !== NET_WORTH).length
  const create = async () => {
    const commands = chartCommands(withPeopleNames(chartById(chart), people)).map((c) => ({
      entity: c.method === 'createAccount' ? ('accounts' as const) : ('accountCategories' as const),
      method: c.method,
      input: c.input,
    }))
    await getStoreClient().request('commandBatch', { commands: commands as never })
    toast.success(`Created ${chartById(chart).label.toLowerCase()} accounts`)
    onDone()
  }
  return (
    <>
      <h2 className="font-semibold">Your accounts</h2>
      <p className="text-muted-foreground text-sm">
        A starting set of accounts and categories, each with its role set. Rename, delete or add accounts later in Setup
        › Accounts and categories.
      </p>
      {existing > 0 && <p className="text-sm">This file already has {existing} accounts. You can skip this step.</p>}
      <div role="radiogroup" aria-label="Chart of accounts" className="grid gap-2">
        {charts.map((c) => (
          <label key={c.id} className="flex cursor-pointer items-start gap-2 rounded border p-2 text-sm">
            <input
              type="radio"
              name="chart"
              checked={chart === c.id}
              onChange={() => setChart(c.id)}
              aria-label={c.label}
            />
            <span>
              <strong>{c.label}</strong>
              {c.id === suggestedChart(answers) ? ' (suggested)' : ''}
              <br />
              <span className="text-muted-foreground text-xs">{c.description}</span>
            </span>
          </label>
        ))}
      </div>
      <div>
        <Button size="sm" onClick={() => void create()}>
          Create these accounts
        </Button>
      </div>
    </>
  )
}

function BalancesStep({ onDone }: { onDone: () => void }) {
  const file = usePlensFile((s) => s.file)
  const accounts = useAccounts().filter(
    (a) => (a.acctType === 'ASSET' || a.acctType === 'LIABILITY') && a.id !== NET_WORTH,
  )
  const [amounts, setAmounts] = useState<Record<string, number>>({})
  if (!file) return <NeedsFile />
  const save = async () => {
    const today = todayIso()
    const commands = Object.entries(amounts)
      .filter(([, v]) => v > 0)
      .map(([acctId, v]) => {
        const cents = Math.round(v * 100)
        const liability = accounts.find((a) => a.id === acctId)?.acctType === 'LIABILITY'
        return {
          entity: 'transactions' as const,
          method: 'createTransaction',
          input: {
            id: `trxn${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`,
            date: today,
            description: 'Opening balance',
            entries: liability
              ? [
                  { acctId: NET_WORTH, debit: cents, credit: 0 },
                  { acctId, debit: 0, credit: cents },
                ]
              : [
                  { acctId, debit: cents, credit: 0 },
                  { acctId: NET_WORTH, debit: 0, credit: cents },
                ],
          },
        }
      })
    if (commands.length) await getStoreClient().request('commandBatch', { commands: commands as never })
    onDone()
  }
  return (
    <>
      <h2 className="font-semibold">Starting balances</h2>
      <p className="text-muted-foreground text-sm">
        What each account holds (or owes) today, from your latest statements. Or{' '}
        <Link to="/past/import" className="text-brand hover:underline">
          import statements
        </Link>{' '}
        instead.
      </p>
      {accounts.length === 0 ? (
        <p className="text-sm">There are no accounts yet: create them in the step before.</p>
      ) : (
        <FieldRow>
          {accounts.map((a) => (
            <Field
              key={a.id}
              label={a.name as string}
              tip={a.acctType === 'LIABILITY' ? 'What’s owed today.' : 'The balance today.'}
              type="currency"
              value={amounts[a.id] ?? 0}
              min={0}
              onCommit={(v) => setAmounts({ ...amounts, [a.id]: Number(v) })}
            />
          ))}
        </FieldRow>
      )}
      <div>
        <Button size="sm" onClick={() => void save()}>
          Save balances
        </Button>
      </div>
    </>
  )
}

function BudgetStep({ onDone }: { onDone: () => void }) {
  const answers = useOnboarding((s) => s.answers)
  const file = usePlensFile((s) => s.file)
  const accounts = useAccounts()
  const budgets = useStoreQuery(getStoreClient(), 'budgets', 'findBudgetsAll').data ?? []
  const [templateId, setTemplateId] = useState<string>(suggestedTemplate(answers))
  if (!file) return <NeedsFile />
  // The plan's first year (next year), which the plan takes its spending from.
  const year = Math.max(2027, new Date().getFullYear() + 1)
  const has = budgets.some((b) => b.year === year)
  const start = async () => {
    const { commands, missing } = await startCommands(year, { kind: 'template', templateId }, accounts, todayIso())
    await getStoreClient().request('commandBatch', { commands: commands as never })
    if (missing.length) toast.info(`Some template lines had no account: ${missing.join(', ')}.`)
    onDone()
  }
  return (
    <>
      <h2 className="font-semibold">A first budget</h2>
      <p className="text-muted-foreground text-sm">
        A suggested budget for {year}, the plan’s first year, to adjust in Next Year’s budget editor. Its spending feeds
        the plan.
      </p>
      {has ? (
        <p className="text-sm">There’s already a budget for {year}. You can skip this step.</p>
      ) : (
        <>
          <SelectField
            label="Start from"
            tip="A template that fits your household; every amount can be changed afterwards."
            value={templateId}
            options={budgetTemplates.map((t) => ({ value: t.id, label: t.label }))}
            onChange={setTemplateId}
          />
          <div>
            <Button size="sm" onClick={() => void start()}>
              Start the budget
            </Button>
          </div>
        </>
      )}
    </>
  )
}

function GoalsStep({ onDone }: { onDone: () => void }) {
  const answers = useOnboarding((s) => s.answers)
  const hasPlan = useDocument((s) => s.file !== null)
  const accounts = useAccounts()
  const savings = accounts.find((a) => a.role === 'savings')
  const [suggested] = useState(() => suggestedGoals(answers, savings ? 'savings' : null))
  const [picked, setPicked] = useState<Set<string>>(() => new Set(suggested.map((s) => s.goal.id)))
  if (!hasPlan) return <p className="text-muted-foreground text-sm">Answer the household questions first (step 2).</p>
  const add = () => {
    updateScenario((s) => {
      // The savings account, linked from the ledger by id so goals can name it.
      if (savings && !s.accounts.some((a) => a.id === 'savings'))
        s.accounts.push({
          type: 'cash',
          id: 'savings',
          label: savings.name as string,
          owner: 'joint',
          ledgerAcctId: savings.id as string,
          rate: 0.03,
          targetMonths: 0,
        })
      for (const sg of suggested) if (picked.has(sg.goal.id)) s.goals.push(sg.goal)
    }, 'add suggested goals')
    onDone()
  }
  return (
    <>
      <h2 className="font-semibold">Goals</h2>
      <p className="text-muted-foreground text-sm">
        Goals that usually fit your stage of life. Change or add more on the Goals page.
      </p>
      <ul className="grid gap-1" aria-label="Suggested goals">
        {suggested.map((s) => (
          <li key={s.goal.id}>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={picked.has(s.goal.id)}
                onChange={(e) => {
                  const p = new Set(picked)
                  if (e.target.checked) p.add(s.goal.id)
                  else p.delete(s.goal.id)
                  setPicked(p)
                }}
              />
              <span>
                <strong>{s.goal.name}</strong>: <span className="text-muted-foreground">{s.why}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div>
        <Button size="sm" onClick={add}>
          Add these goals
        </Button>
      </div>
    </>
  )
}

/** Retirement comes last: what the plan still needs, and where each is entered. */
function RetirementStep() {
  return (
    <>
      <h2 className="font-semibold">Retirement</h2>
      <p className="text-muted-foreground text-sm">
        With the ledger, a budget and goals in place, the retirement plan needs three more things. Each has its page in
        Setup, and the Dashboard checklist keeps track of them.
      </p>
      <ul className="grid list-disc gap-1 pl-5 text-sm" aria-label="For retirement">
        <li>
          Each adult’s Social Security earnings record, from the SSA statement:{' '}
          <Link to="/setup/earnings-history" className="text-brand underline underline-offset-2">
            Earnings history
          </Link>
          .
        </li>
        <li>
          When each adult plans to stop working:{' '}
          <Link to="/setup/work" className="text-brand underline underline-offset-2">
            Work and pay
          </Link>
          .
        </li>
        <li>
          How the accounts grow, and accounts you plan to open:{' '}
          <Link to="/setup/investment-accounts" className="text-brand underline underline-offset-2">
            Accounts in the plan
          </Link>
          .
        </li>
      </ul>
    </>
  )
}
