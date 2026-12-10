import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { PanelHeader } from '@/app/components/fields.tsx'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { runCommand, useAccounts, useEditable } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { Cents } from '@/ledger/core/money.ts'
import {
  netPay,
  PAY_FREQUENCY_LABELS,
  type Paycheck,
  PayFrequency,
  paycheckEntries,
  paycheckProblems,
  paycheckSummary,
} from '@/ledger/paychecks/paycheck.ts'
import { roleCatalog } from '@/ledger/roles/catalog.ts'
import { genTxnId } from '@/ledger/transactions/TxnId.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { AmountField, DateField } from '../../past/register/registerFields.tsx'

// Setup › Paychecks [FR-LED-10, D: OQ-LED-6, D: OQ-ROLE-6]: a template per wages account (gross pay, what's
// withheld, where net pay goes, and employer contributions), and one-click entry of a paycheck from it. The
// template is a role attribute of the wages account, so it's saved, undone and backed up with the account.

export function PaychecksPage() {
  return (
    <div className="flex h-full flex-col gap-3">
      <PanelHeader title="Paychecks" description="Paycheck templates, and entering a paycheck in one click." />
      <Paychecks />
    </div>
  )
}

function Paychecks() {
  const accounts = useAccounts()
  const wages = accounts.filter((a) => a.role === 'wages')
  if (wages.length === 0) {
    return (
      <p className="max-w-xl text-muted-foreground text-sm">
        No account has the Wages and salary role yet. Give a job’s income account that role in Setup › Accounts and
        categories or the Role map, then set up its paycheck here.
      </p>
    )
  }
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      {wages.map((w) => (
        <PaycheckCard key={w.id} wages={w} accounts={accounts} />
      ))}
    </div>
  )
}

const selectClass = 'h-8 min-w-0 rounded-md border bg-background px-2 text-sm'

const emptyTemplate = (accounts: Account[]): Paycheck => ({
  gross: 0,
  deposit: accounts.find((a) => a.role === 'checking')?.id ?? '',
  deductions: [],
  employer: [],
})

function PaycheckCard({ wages, accounts }: { wages: Account; accounts: Account[] }) {
  const editable = useEditable()
  const saved = wages.roleAttrs.paycheck as Paycheck | undefined
  const [draft, setDraft] = useState<Paycheck>(saved ?? emptyTemplate(accounts))
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const title = (wages.roleAttrs.employer as string | undefined) ?? wages.name
  const changed = JSON.stringify(draft) !== JSON.stringify(saved ?? emptyTemplate(accounts))
  const problems = draft.gross > 0 ? paycheckProblems(draft, accounts) : ['Enter the gross pay.']
  const summary = paycheckSummary(draft, accounts)
  const key = wages.id.slice(-6)

  const save = async () => {
    if (
      await runCommand('accounts', 'patchAccount', { id: wages.id, roleAttrs: { ...wages.roleAttrs, paycheck: draft } })
    ) {
      toast.success(`Saved the paycheck template for ${title}`)
    }
  }
  const enter = async () => {
    if (!saved) return
    const ok = await runCommand('transactions', 'createTransaction', {
      id: genTxnId(),
      postDate: date,
      description: `Paycheck from ${title}`,
      entries: paycheckEntries(wages.id, saved),
    })
    if (ok) toast.success(`Entered the ${formatDate(date)} paycheck from ${title}`)
  }

  const deductionTargets = accounts.filter(
    (a) => a.acctType === 'EXPENSE' || a.acctType === 'ASSET' || a.acctType === 'LIABILITY',
  )
  const assets = accounts.filter((a) => a.acctType === 'ASSET' && a.role !== 'net-worth')
  const incomes = accounts.filter((a) => a.acctType === 'INCOME' && a.id !== wages.id)
  const option = (a: Account) => (
    <option key={a.id} value={a.id}>
      {a.name}
      {roleCatalog[a.role].generic ? '' : ` (${roleCatalog[a.role].label})`}
    </option>
  )
  const setLine = <K extends 'deductions' | 'employer'>(kind: K, i: number, patch: Partial<Paycheck[K][number]>) =>
    setDraft((d) => ({ ...d, [kind]: d[kind].map((line, j) => (j === i ? { ...line, ...patch } : line)) }))
  const removeLine = (kind: 'deductions' | 'employer', i: number) =>
    setDraft((d) => ({ ...d, [kind]: d[kind].filter((_, j) => j !== i) }))

  return (
    <section aria-label={`Paycheck from ${title}`} className="flex flex-col gap-3 rounded-md border p-3">
      <h3 className="font-medium">
        {title}
        {title !== wages.name && <span className="text-muted-foreground text-sm"> ({wages.name})</span>}
      </h3>
      <form
        className="flex flex-col gap-3"
        aria-label="Paycheck template"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <AmountField
            label="Gross pay"
            tip="Pay before anything is withheld, as shown on the pay stub."
            cents={draft.gross || null}
            onChange={(c) => setDraft((d) => ({ ...d, gross: c ?? 0 }))}
            className="w-36"
          />
          <div className="grid gap-1">
            <TipLabel
              htmlFor={`freq-${key}`}
              tip="How often you're paid. With gross pay, it gives the plan's yearly salary (Work and pay). Not set, the plan reads it from the budget's line for this job."
            >
              Paid
            </TipLabel>
            <select
              id={`freq-${key}`}
              className={selectClass}
              value={draft.frequency ?? ''}
              onChange={(e) => {
                const v = PayFrequency.safeParse(e.target.value)
                setDraft(({ frequency: _, ...d }) => (v.success ? { ...d, frequency: v.data } : d))
              }}
            >
              <option value="">From the budget</option>
              {PayFrequency.options.map((f) => (
                <option key={f} value={f}>
                  {PAY_FREQUENCY_LABELS[f]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <TipLabel htmlFor={`deposit-${key}`} tip="The account net pay is deposited to, usually checking.">
              Net pay to
            </TipLabel>
            <select
              id={`deposit-${key}`}
              className={selectClass}
              value={draft.deposit}
              onChange={(e) => setDraft((d) => ({ ...d, deposit: e.target.value }))}
            >
              <option value="">Choose an account</option>
              {assets.map(option)}
            </select>
          </div>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium text-sm">Withheld from pay</legend>
          {draft.deductions.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines have no identity of their own
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <TipLabel
                  htmlFor={`ded-${key}-${i}`}
                  tip="Where this part of pay goes: a tax account, a 401(k) or HSA, or an insurance premium."
                >
                  Deduction {i + 1}
                </TipLabel>
                <select
                  id={`ded-${key}-${i}`}
                  className={selectClass}
                  value={line.acctId}
                  onChange={(e) => setLine('deductions', i, { acctId: e.target.value })}
                >
                  <option value="">Choose an account</option>
                  {deductionTargets.map(option)}
                </select>
              </div>
              <AmountField
                label={`Deduction ${i + 1} amount`}
                tip="The amount withheld for this line on each paycheck."
                cents={line.amount}
                onChange={(c) => setLine('deductions', i, { amount: c ?? 0 })}
                className="w-32"
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Remove deduction ${i + 1}`}
                onClick={() => removeLine('deductions', i)}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => setDraft((d) => ({ ...d, deductions: [...d.deductions, { acctId: '', amount: 0 }] }))}
          >
            <Plus className="size-4" /> Add a deduction
          </Button>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium text-sm">Employer contributions</legend>
          {draft.employer.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines have no identity of their own
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <TipLabel
                  htmlFor={`emp-in-${key}-${i}`}
                  tip="The income account for the employer’s contribution, usually Employer retirement contributions."
                >
                  Contribution {i + 1} income
                </TipLabel>
                <select
                  id={`emp-in-${key}-${i}`}
                  className={selectClass}
                  value={line.incomeAcctId}
                  onChange={(e) => setLine('employer', i, { incomeAcctId: e.target.value })}
                >
                  <option value="">Choose an account</option>
                  {incomes.map(option)}
                </select>
              </div>
              <div className="grid gap-1">
                <TipLabel
                  htmlFor={`emp-plan-${key}-${i}`}
                  tip="The account the employer pays the contribution into, such as the 401(k)."
                >
                  Paid into
                </TipLabel>
                <select
                  id={`emp-plan-${key}-${i}`}
                  className={selectClass}
                  value={line.planAcctId}
                  onChange={(e) => setLine('employer', i, { planAcctId: e.target.value })}
                >
                  <option value="">Choose an account</option>
                  {assets.map(option)}
                </select>
              </div>
              <AmountField
                label={`Contribution ${i + 1} amount`}
                tip="The employer’s contribution on each paycheck."
                cents={line.amount}
                onChange={(c) => setLine('employer', i, { amount: c ?? 0 })}
                className="w-32"
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Remove contribution ${i + 1}`}
                onClick={() => removeLine('employer', i)}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() =>
              setDraft((d) => ({
                ...d,
                employer: [
                  ...d.employer,
                  {
                    incomeAcctId: accounts.find((a) => a.role === 'employer-contributions')?.id ?? '',
                    planAcctId: '',
                    amount: 0,
                  },
                ],
              }))
            }
          >
            <Plus className="size-4" /> Add an employer contribution
          </Button>
        </fieldset>

        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 self-start text-sm" aria-label="Paycheck summary">
          <dt className="text-muted-foreground">Net pay</dt>
          <dd className="text-right font-medium tabular-nums" data-testid="net-pay">
            {formatCents(netPay(draft))}
          </dd>
          <dt className="text-muted-foreground">Taxes withheld</dt>
          <dd className="text-right tabular-nums">{formatCents(summary.taxes)}</dd>
          <dt className="text-muted-foreground">Your contributions</dt>
          <dd className="text-right tabular-nums">{formatCents(summary.employeeContributions)}</dd>
          <dt className="text-muted-foreground">Employer contributions</dt>
          <dd className="text-right tabular-nums">{formatCents(summary.employerContributions)}</dd>
          <dt className="text-muted-foreground">Gross income</dt>
          <dd className="text-right tabular-nums">{formatCents(summary.grossIncome as Cents)}</dd>
        </dl>
        {changed && problems.length > 0 && (
          <ul className="text-destructive text-sm">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={!editable || !changed || problems.length > 0}>
            Save template
          </Button>
          {changed && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(saved ?? emptyTemplate(accounts))}>
              Discard changes
            </Button>
          )}
        </div>
      </form>

      <div className="flex flex-wrap items-end gap-2 border-t pt-3">
        <DateField label="Pay date" tip="The date the paycheck is deposited." value={date} onChange={setDate} />
        <Button size="sm" disabled={!editable || !saved || changed} onClick={() => void enter()}>
          Enter paycheck
        </Button>
        {!saved && <span className="text-muted-foreground text-xs">Save the template first.</span>}
        {saved && changed && <span className="text-muted-foreground text-xs">Save or discard the changes first.</span>}
      </div>
    </section>
  )
}
