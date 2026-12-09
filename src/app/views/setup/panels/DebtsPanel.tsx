import { Link } from '@tanstack/react-router'
import { Field, FieldRow, Panel, SelectField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { LedgerValue } from '@/app/components/LedgerValue.tsx'
import { runCommand, useAccounts } from '@/app/ledger/ledgerData.ts'
import type { PlanDebtRow } from '@/engine/model/debtsFromLedger.ts'
import { dollarsToCents } from '@/engine/money/index.ts'
import type { DebtOverrideT, PlanDebtKindT, PlanDebtT, PlanScenarioT } from '@/schema/model.ts'
import { updatePlanDebt, updateScenario, useActiveScenario, useFile, usePlanDebtRows } from '@/state/scenario.ts'

// Setup › Debts [FR-GOAL-5, FR-GOAL-7, FR-ROLE-5, FR-ROLE-11, P15.3, D: OQ-BLD-7, D: OQ-ROLE-11]: every loan account,
// the mortgage among them, with its balance from the ledger and its rate and payment from its role, each overridable
// in this scenario; the scenario's own choices about each (forgiveness, the mortgage's extra principal); planned debts
// that don't exist yet; and how extra money pays them down.

const kinds: { value: PlanDebtKindT; label: string }[] = [
  { value: 'mortgage', label: 'Mortgage (the home’s)' },
  { value: 'federal-student', label: 'Federal student loan' },
  { value: 'private-student', label: 'Private student loan' },
  { value: 'auto', label: 'Auto loan' },
  { value: 'credit-card', label: 'Credit card' },
  { value: 'heloc', label: 'Home equity' },
  { value: 'personal', label: 'Personal loan' },
  { value: 'other', label: 'Other' },
]

const forgiveness: GridColumn<PlanDebtT>['get'] = (r) => r.forgiveness?.date
const setForgiveness = <R extends { forgiveness?: PlanDebtT['forgiveness'] }>(r: R, v: unknown): R => ({
  ...r,
  forgiveness: v === undefined ? undefined : { ...r.forgiveness, date: v as string },
})

/** A planned debt: one that has no loan account yet, holding its own facts. */
const plannedColumns: GridColumn<PlanDebtT>[] = [
  {
    id: 'label',
    header: 'Debt',
    tip: 'A name for the loan or card.',
    type: 'text',
    width: 140,
    get: (r) => r.label,
    set: (r, v) => ({ ...r, label: v as string }),
  },
  {
    id: 'kind',
    header: 'Kind',
    tip: 'Student loan interest is deductible; the rest isn’t. A mortgage is the home’s (Setup › Home).',
    type: 'select',
    width: 150,
    options: kinds,
    get: (r) => r.kind ?? 'other',
    set: (r, v) => ({ ...r, kind: v as PlanDebtKindT }),
  },
  {
    id: 'balance',
    header: 'Balance',
    tip: 'What’s owed on the statement.',
    type: 'currency',
    width: 100,
    min: 0,
    get: (r) => r.balance,
    set: (r, v) => ({ ...r, balance: v as number }),
  },
  {
    id: 'asOf',
    header: 'As of',
    tip: 'The statement month of that balance.',
    type: 'yearMonth',
    width: 90,
    get: (r) => r.asOf,
    set: (r, v) => ({ ...r, asOf: v as string }),
  },
  {
    id: 'rate',
    header: 'Rate',
    tip: 'The annual interest rate.',
    type: 'percent',
    width: 70,
    min: 0,
    max: 0.5,
    get: (r) => r.rate,
    set: (r, v) => ({ ...r, rate: v as number }),
  },
  {
    id: 'payment',
    header: 'Monthly payment',
    tip: 'The required monthly payment: principal and interest.',
    type: 'currency',
    width: 110,
    min: 0,
    get: (r) => r.payment,
    set: (r, v) => ({ ...r, payment: v as number }),
  },
  {
    id: 'forgive',
    header: 'Forgiven',
    tip: 'For a loan with forgiveness (such as Public Service Loan Forgiveness), the month the rest is forgiven.',
    type: 'yearMonth',
    width: 90,
    optional: true,
    get: forgiveness,
    set: setForgiveness,
  },
]

type Linked = PlanDebtRow & { ledger: NonNullable<PlanDebtRow['ledger']> }

const kindLabel = (k: PlanDebtKindT) => kinds.find((x) => x.value === k)?.label ?? k

/** What the plan does with a loan account. */
function status(r: Linked): string {
  if (!r.included) return r.kind === 'credit-card' && r.entry?.included !== false ? 'Paid in full' : 'Left out'
  if (r.missing.length > 0) return `Needs its ${r.missing.join(' and ')}`
  return 'In the plan'
}

const linkedColumns: GridColumn<Linked>[] = [
  {
    id: 'account',
    header: 'Loan',
    tip: 'The loan account. Its name, role and facts are edited in Accounts and categories.',
    type: 'text',
    width: 150,
    readOnly: true,
    get: (r) => r.ledger.name,
    set: (r) => r,
  },
  {
    id: 'kind',
    header: 'Kind',
    tip: 'From the account’s role. A mortgage secured by the home is the home’s mortgage.',
    type: 'text',
    width: 150,
    readOnly: true,
    get: (r) => kindLabel(r.kind),
    set: (r) => r,
  },
  {
    id: 'included',
    header: 'In this scenario',
    tip: 'Whether this scenario pays down this loan. Turn it off to leave the loan out of this scenario only.',
    type: 'boolean',
    width: 110,
    get: (r) => r.entry?.included !== false,
    set: (r, v) => ({ ...r, entry: { refinances: [], ...r.entry, included: v ? undefined : false } }),
  },
  {
    id: 'status',
    header: 'Status',
    tip: 'Whether the plan models the loan. A loan without a rate or payment is left out until they’re entered; a card paid in full each month is spending, not a debt.',
    type: 'text',
    width: 140,
    readOnly: true,
    get: status,
    set: (r) => r,
  },
  {
    id: 'forgive',
    header: 'Forgiven',
    tip: 'For a loan with forgiveness (such as Public Service Loan Forgiveness), the month this scenario expects the rest to be forgiven.',
    type: 'yearMonth',
    width: 90,
    optional: true,
    get: (r) => r.entry?.forgiveness?.date,
    set: (r, v) => ({ ...r, entry: setForgiveness({ refinances: [], ...r.entry }, v) }),
  },
]

/** The scenario's entry for a loan account with one override set or cleared. */
function withOverride<K extends keyof DebtOverrideT>(e: PlanDebtT, key: K, value: DebtOverrideT[K] | undefined) {
  const o = { ...e.override, [key]: value }
  if (value === undefined) delete o[key]
  // A balance is overridden with its month: the ledger's balance is the day before the base date.
  if (key === 'balance' && value === undefined) delete o.asOf
  e.override = Object.keys(o).length > 0 ? o : undefined
}

function LoanFacts({ r }: { r: Linked }) {
  const accounts = useAccounts()
  const source = (
    <Link
      to="/setup/accounts"
      search={{ type: 'LIABILITY', select: r.ledger.acctId }}
      className="text-brand underline underline-offset-2"
    >
      {r.ledger.name}
    </Link>
  )
  const o = r.entry?.override ?? {}
  const set = <K extends keyof DebtOverrideT>(key: K, value: DebtOverrideT[K] | undefined, label: string) =>
    updatePlanDebt(
      r,
      (e) => {
        withOverride(e, key, value)
        if (key === 'balance') withOverride(e, 'asOf', value === undefined ? undefined : r.ledger.asOf)
      },
      label,
    )
  /** Writes a role attribute through the ledger's command (undoable there), then clears the override. */
  const save = (key: 'rate' | 'payment', value: number) => {
    const acct = accounts.find((a) => a.id === r.ledger.acctId)
    if (!acct) return
    const attr = key === 'payment' ? dollarsToCents(value) : value
    void runCommand('accounts', 'patchAccount', {
      id: acct.id,
      roleAttrs: { ...(acct.roleAttrs ?? {}), [key]: attr } as never,
    }).then((ok) => ok && set(key, undefined, `save the ${key} to the account`))
  }
  const label = (what: string) => `${r.ledger.name}: ${what}`
  return (
    <div className="grid gap-1" data-testid="loan-facts">
      <FieldRow>
        <LedgerValue
          label={label('balance')}
          tip="What’s owed the day before the plan starts, from the account’s transactions."
          type="currency"
          min={0}
          ledgerValue={r.ledger.balance}
          asOf={r.ledger.asOfDate}
          source={source}
          override={o.balance}
          onOverride={(v) => set('balance', v, v === undefined ? 'use the ledger’s balance' : 'override a balance')}
        />
        <LedgerValue
          label={label('rate')}
          tip="The annual interest rate, from the account’s role. A variable rate is today’s rate; dated changes are refinances."
          type="percent"
          min={0}
          max={0.5}
          ledgerValue={r.ledger.rate}
          source={source}
          override={o.rate}
          onOverride={(v) => set('rate', v, v === undefined ? 'use the account’s rate' : 'override a rate')}
          onSaveToAccount={(v) => save('rate', v)}
        />
        <LedgerValue
          label={label('payment')}
          tip="The scheduled monthly payment, principal and interest, from the account’s role."
          type="currency"
          min={0}
          ledgerValue={r.ledger.payment}
          source={source}
          override={o.payment}
          onOverride={(v) => set('payment', v, v === undefined ? 'use the account’s payment' : 'override a payment')}
          onSaveToAccount={(v) => save('payment', v)}
        />
        {r.kind === 'mortgage' && r.debt && (
          <Field
            label={label('extra principal a month')}
            tip="Paid with each mortgage payment, all toward principal, in this scenario. It’s part of the plan’s spending."
            type="currency"
            min={0}
            value={r.entry?.extraMonthly ?? 0}
            onCommit={(v) =>
              updatePlanDebt(
                r,
                (e) => {
                  e.extraMonthly = (v as number) > 0 ? (v as number) : undefined
                },
                'mortgage extra principal',
              )
            }
          />
        )}
      </FieldRow>
      {r.included && r.missing.length > 0 && (
        <p className="text-destructive text-xs" role="alert">
          {r.ledger.name} is left out of the plan until its {r.missing.join(' and ')}{' '}
          {r.missing.length > 1 ? 'are' : 'is'} entered: on the account ({source}), or for this scenario above.
        </p>
      )}
    </div>
  )
}

export function DebtsPanel() {
  const s = useActiveScenario()
  const file = useFile()
  const rows = usePlanDebtRows()
  if (!s || !file) return null
  const st = s.debtStrategy
  const set = (recipe: (d: PlanScenarioT) => void) => updateScenario(recipe)
  const linked = (rows ?? []).filter((r): r is Linked => r.ledger !== undefined)
  const planned = s.debts.filter((d) => !d.ledgerAcctId)
  const modeled = (rows ?? []).filter((r) => r.debt !== null && r.kind !== 'mortgage').map((r) => r.debt!)
  const homeless = !s.home && linked.some((r) => r.kind === 'mortgage' && r.included)
  const savePlanned = (next: PlanDebtT[]) =>
    set((d) => {
      d.debts = [...d.debts.filter((x) => x.ledgerAcctId), ...next]
    })
  const saveLinked = (next: Linked[]) =>
    updateScenario((d) => {
      next.forEach((r, i) => {
        const before = linked[i]!
        if (r.entry === before.entry || !r.entry) return
        if (before.storedIndex === null) d.debts.push({ ...r.entry, ledgerAcctId: before.ledger.acctId })
        else d.debts[before.storedIndex] = { ...r.entry, ledgerAcctId: before.ledger.acctId }
      })
    })
  return (
    <Panel
      title="Debts"
      description="The ledger’s loans, the mortgage among them, with this scenario’s choices about them, and planned debts that don’t exist yet. Payments are spending; extra money pays them down by the strategy, and the Saving list can add more for high-rate debt."
    >
      <h3 className="font-medium text-xs">From the ledger</h3>
      {rows === null ? (
        <p className="text-muted-foreground text-xs">Reading the ledger…</p>
      ) : linked.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No loan account yet. Give your mortgage, student, auto and other loans their roles in{' '}
          <Link to="/setup/roles" className="text-brand underline underline-offset-2">
            Role map
          </Link>
          , with their rate and payment.
        </p>
      ) : (
        <>
          <DataGrid label="Loans from the ledger" rows={linked} columns={linkedColumns} onChange={saveLinked} />
          {homeless && (
            <p className="text-muted-foreground text-xs" role="status">
              The mortgage is modeled once this scenario has a home (Setup › Home).
            </p>
          )}
          <h3 className="font-medium text-xs">Balance, rate and payment</h3>
          {linked
            .filter((r) => r.entry?.included !== false)
            .map((r) => (
              <LoanFacts key={r.ledger.acctId} r={r} />
            ))}
        </>
      )}
      <h3 className="font-medium text-xs">Planned debts</h3>
      <p className="text-muted-foreground text-xs">
        Debts the plan needs that have no account yet, such as a future car loan. Once one is opened, give it its role
        in the ledger and remove it here.
      </p>
      <DataGrid
        label="Planned debts"
        rows={planned}
        columns={plannedColumns}
        newRow={(): PlanDebtT => ({
          label: 'New loan',
          kind: 'other',
          balance: 0,
          asOf: file.household.baseDate,
          rate: 0.06,
          payment: 0,
          refinances: [],
        })}
        onChange={savePlanned}
      />
      <FieldRow>
        <SelectField
          label="Strategy"
          tip="Minimum payments only, or extra toward the highest rate first (avalanche), the smallest balance first (snowball), or one loan."
          value={st.kind}
          options={[
            { value: 'minimum', label: 'Minimum payments' },
            { value: 'avalanche', label: 'Highest rate first' },
            { value: 'snowball', label: 'Smallest balance first' },
            { value: 'targeted', label: 'One loan first' },
          ]}
          onChange={(v) =>
            set((d) => {
              d.debtStrategy.kind = v
            })
          }
        />
        <Field
          label="Extra a month"
          tip="Paid on top of the required payments each month; paid-off loans' payments join it."
          type="currency"
          min={0}
          value={st.extraMonthly}
          onCommit={(v) =>
            set((d) => {
              d.debtStrategy.extraMonthly = v as number
            })
          }
        />
        {st.kind === 'targeted' && modeled.length > 0 && (
          <SelectField
            label="Loan first"
            tip="The loan extra money goes to first."
            value={st.target ?? modeled[0]!.id ?? modeled[0]!.label}
            options={modeled.map((d) => ({ value: d.id ?? d.label, label: d.label }))}
            onChange={(v) =>
              set((d) => {
                d.debtStrategy.target = String(v)
              })
            }
          />
        )}
      </FieldRow>
    </Panel>
  )
}
