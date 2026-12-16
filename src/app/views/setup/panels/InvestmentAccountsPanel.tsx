import { Link } from '@tanstack/react-router'
import { FieldRow, Panel } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { LedgerValue } from '@/app/components/LedgerValue.tsx'
import { TIPS } from '@/app/tips.ts'
import { nameColumns, usePersonLabels } from '@/app/views/setup/people.ts'
import { Button } from '@/components/ui/button'
import type { PlanAccountRow } from '@/engine/model/fromLedger.ts'
import { Account, type AccountOverrideT, type AccountT, type PlanAccountT, type PlanScenarioT } from '@/schema/model.ts'
import { updateScenario, useActiveScenario, usePlanAccountRows, usePlanIncomeRows } from '@/state/scenario.ts'

type Regular = Exclude<AccountT, { type: 'inherited_ira' }>
type Inherited = Extract<AccountT, { type: 'inherited_ira' }>

const typeOptions = [
  { value: 'traditional_ira', label: 'Traditional IRA' },
  { value: 'traditional_401k', label: 'Traditional 401(k)' },
  { value: 'roth_ira', label: 'Roth IRA' },
  { value: 'roth_401k', label: 'Roth 401(k)' },
  { value: 'hsa', label: 'HSA' },
  { value: 'taxable', label: 'Taxable brokerage' },
  { value: 'cash', label: 'Cash reserve' },
  { value: 'education_529', label: '529 plan' },
  { value: 'deferred_annuity', label: 'Deferred annuity' },
]
const ownerOptions = [
  { value: 'person1', label: 'Person 1' },
  { value: 'person2', label: 'Person 2' },
  { value: 'joint', label: 'Joint' },
]
const presetOptions = [
  { value: 'conservative', label: 'Conservative' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'aggressive', label: 'Aggressive' },
  { value: 'cash', label: 'Cash' },
]

const has = <K extends string>(r: object, k: K): r is Record<K, unknown> => k in r

/** Rebuild an account as a new type, keeping the fields they share. */
function retype(r: Regular, type: string): Regular {
  const jointOk = type === 'taxable' || type === 'cash' || type === 'education_529'
  const owner = r.owner === 'joint' && !jointOk ? 'person1' : r.owner
  const base: Record<string, unknown> = { type, owner, balance: r.balance, label: r.label }
  if (type !== 'cash' && has(r, 'return')) base.return = r.return
  return Account.parse(base) as Regular
}

function setField<T extends object>(r: T, key: string, value: unknown, applies: boolean): T {
  if (!applies) return r
  return { ...r, [key]: value }
}

const ret = (r: Regular) => (r.type === 'cash' ? undefined : r.return)

const regularColumns: GridColumn<Regular>[] = [
  {
    id: 'type',
    header: 'Type',
    tip: TIPS['accounts.type'],
    type: 'select',
    width: 140,
    options: typeOptions,
    get: (r) => r.type,
    set: (r, v) => retype(r, v as string),
  },
  {
    id: 'label',
    header: 'Label',
    tip: TIPS['accounts.label'],
    type: 'text',
    optional: true,
    width: 120,
    get: (r) => r.label,
    set: (r, v) => ({ ...r, label: v as string | undefined }),
  },
  {
    id: 'owner',
    header: 'Owner',
    tip: TIPS['accounts.owner'],
    type: 'select',
    width: 80,
    options: ownerOptions,
    get: (r) => r.owner,
    set: (r, v) =>
      v === 'joint' && r.type !== 'taxable' && r.type !== 'cash' && r.type !== 'education_529'
        ? r
        : ({ ...r, owner: v } as Regular),
  },
  {
    id: 'balance',
    header: 'Balance',
    tip: TIPS['accounts.balance'],
    type: 'currency',
    width: 110,
    min: 0,
    get: (r) => r.balance,
    set: (r, v) => ({ ...r, balance: v as number }),
  },
  {
    id: 'preset',
    header: 'Return preset',
    tip: TIPS['accounts.preset'],
    type: 'select',
    width: 110,
    options: presetOptions,
    get: (r) => (r.type === 'cash' ? undefined : (ret(r)?.preset ?? 'moderate')),
    set: (r, v) => (r.type === 'cash' ? r : ({ ...r, return: { ...r.return, preset: v as 'moderate' } } as Regular)),
  },
  {
    id: 'mean',
    header: 'Mean',
    tip: TIPS['accounts.mean'],
    type: 'percent',
    optional: true,
    width: 100,
    get: (r) => ret(r)?.mean,
    set: (r, v) =>
      r.type === 'cash' ? r : ({ ...r, return: { ...r.return, mean: v as number | undefined } } as Regular),
  },
  {
    id: 'sd',
    header: 'Volatility',
    tip: TIPS['accounts.sd'],
    type: 'percent',
    optional: true,
    width: 110,
    get: (r) => ret(r)?.sd,
    set: (r, v) =>
      r.type === 'cash' ? r : ({ ...r, return: { ...r.return, sd: v as number | undefined } } as Regular),
  },
  {
    id: 'fee',
    header: 'Fee',
    tip: TIPS['accounts.fee'],
    type: 'percent',
    width: 70,
    min: 0,
    max: 0.05,
    get: (r) => (r.type === 'cash' ? undefined : r.fee),
    set: (r, v) => setField(r, 'fee', v, r.type !== 'cash'),
  },
  {
    id: 'basis',
    header: 'Cost basis',
    tip: TIPS['accounts.basis'],
    type: 'currency',
    optional: true,
    width: 100,
    // A Roth's basis is its contributions and conversions [FR-TAX-15].
    get: (r) =>
      r.type === 'taxable'
        ? r.costBasis
        : r.type === 'deferred_annuity' || r.type === 'roth_ira' || r.type === 'roth_401k'
          ? r.basis
          : undefined,
    set: (r, v) =>
      r.type === 'deferred_annuity' || r.type === 'roth_ira' || r.type === 'roth_401k'
        ? { ...r, basis: v as number | undefined }
        : setField(r, 'costBasis', v, r.type === 'taxable'),
  },
  {
    id: 'yield',
    header: 'Dividend yield',
    tip: TIPS['accounts.yield'],
    type: 'percent',
    width: 90,
    get: (r) => (r.type === 'taxable' ? r.dividendYield : undefined),
    set: (r, v) => setField(r, 'dividendYield', v, r.type === 'taxable'),
  },
  {
    id: 'rate',
    header: 'Cash rate',
    tip: TIPS['accounts.rate'],
    type: 'percent',
    width: 80,
    get: (r) => (r.type === 'cash' ? r.rate : undefined),
    set: (r, v) => setField(r, 'rate', v, r.type === 'cash'),
  },
  {
    id: 'target',
    header: 'Reserve (months)',
    tip: TIPS['accounts.target'],
    type: 'number',
    width: 100,
    min: 0,
    max: 60,
    get: (r) => (r.type === 'cash' ? r.targetMonths : undefined),
    set: (r, v) => setField(r, 'targetMonths', v, r.type === 'cash'),
  },
  {
    id: 'employer',
    header: 'Current employer',
    tip: TIPS['accounts.employer'],
    type: 'boolean',
    width: 100,
    get: (r) => (r.type === 'traditional_401k' ? r.currentEmployer : undefined),
    set: (r, v) => setField(r, 'currentEmployer', v, r.type === 'traditional_401k'),
  },
  {
    id: 'hsaFirst',
    header: 'HSA pays medical',
    tip: TIPS['accounts.hsaFirst'],
    type: 'boolean',
    width: 100,
    get: (r) => (r.type === 'hsa' ? r.payMedicalFirst : undefined),
    set: (r, v) => setField(r, 'payMedicalFirst', v, r.type === 'hsa'),
  },
  {
    id: 'hsaContrib',
    header: 'HSA contribution/yr',
    tip: TIPS['accounts.hsaContrib'],
    type: 'currency',
    width: 110,
    get: (r) => (r.type === 'hsa' ? r.annualContribution : undefined),
    set: (r, v) => setField(r, 'annualContribution', v, r.type === 'hsa'),
  },
]

const inheritedColumns: GridColumn<Inherited>[] = [
  {
    id: 'label',
    header: 'Label',
    tip: TIPS['inheritedIras.label'],
    type: 'text',
    optional: true,
    width: 120,
    get: (r) => r.label,
    set: (r, v) => ({ ...r, label: v as string | undefined }),
  },
  {
    id: 'flavor',
    header: 'Kind',
    tip: TIPS['inheritedIras.flavor'],
    type: 'select',
    width: 100,
    options: [
      { value: 'traditional', label: 'Traditional' },
      { value: 'roth', label: 'Roth' },
    ],
    get: (r) => r.flavor,
    set: (r, v) => ({ ...r, flavor: v as 'traditional' | 'roth' }),
  },
  {
    id: 'beneficiary',
    header: 'Beneficiary',
    tip: TIPS['inheritedIras.beneficiary'],
    type: 'select',
    width: 90,
    options: ownerOptions.slice(0, 2),
    get: (r) => r.beneficiary,
    set: (r, v) => ({ ...r, beneficiary: v as 'person1' | 'person2' }),
  },
  {
    id: 'balance',
    header: 'Balance',
    tip: TIPS['inheritedIras.balance'],
    type: 'currency',
    width: 110,
    min: 0,
    get: (r) => r.balance,
    set: (r, v) => ({ ...r, balance: v as number }),
  },
  {
    id: 'dob',
    header: 'Owner born',
    tip: TIPS['inheritedIras.dob'],
    type: 'date',
    width: 100,
    get: (r) => r.decedentBirthDate,
    set: (r, v) => ({ ...r, decedentBirthDate: v as string }),
  },
  {
    id: 'dod',
    header: 'Owner died',
    tip: TIPS['inheritedIras.dod'],
    type: 'date',
    width: 100,
    get: (r) => r.decedentDeathDate,
    set: (r, v) => ({ ...r, decedentDeathDate: v as string }),
  },
  {
    id: 'class',
    header: 'Beneficiary class',
    tip: TIPS['inheritedIras.class'],
    type: 'select',
    width: 140,
    options: [
      { value: 'designated', label: 'Designated (10-year)' },
      { value: 'eligible_designated', label: 'Eligible (stretch)' },
    ],
    get: (r) => r.beneficiaryClass,
    set: (r, v) => ({ ...r, beneficiaryClass: v as Inherited['beneficiaryClass'] }),
  },
  {
    id: 'schedule',
    header: 'Schedule',
    tip: TIPS['inheritedIras.schedule'],
    type: 'select',
    width: 120,
    options: [
      { value: '', label: 'Strategy default' },
      { value: 'even', label: 'Even' },
      { value: 'back_loaded', label: 'Back-loaded' },
      { value: 'bracket_aware', label: 'Bracket-aware' },
    ],
    get: (r) => r.schedule ?? '',
    set: (r, v) => ({ ...r, schedule: v === '' ? undefined : (v as Inherited['schedule']) }),
  },
  {
    id: 'preset',
    header: 'Return preset',
    tip: TIPS['inheritedIras.preset'],
    type: 'select',
    width: 110,
    options: presetOptions,
    get: (r) => r.return.preset ?? 'moderate',
    set: (r, v) => ({ ...r, return: { ...r.return, preset: v as 'moderate' } }),
  },
  {
    id: 'fee',
    header: 'Fee',
    tip: TIPS['inheritedIras.fee'],
    type: 'percent',
    width: 70,
    min: 0,
    max: 0.05,
    get: (r) => r.fee,
    set: (r, v) => ({ ...r, fee: v as number }),
  },
]

/** Columns that describe the ledger account itself: shown, not edited, since the account's role decides them. */
const ACCOUNT_FACTS = new Set(['type', 'label', 'owner', 'balance'])

type Linked = PlanAccountRow & { ledger: NonNullable<PlanAccountRow['ledger']> }

/** A regular column applied to a ledger account's row; its assumptions stay editable. */
function lift(col: GridColumn<Regular>): GridColumn<Linked> {
  return {
    ...col,
    get: (r) => col.get(r.account as Regular),
    set: (r, v) => ({ ...r, account: col.set(r.account as Regular, v) }),
  }
}

const linkedColumns: GridColumn<Linked>[] = [
  {
    id: 'account',
    header: 'Account',
    tip: 'The ledger account. Its name, role and owner are edited in Accounts and categories.',
    type: 'text',
    width: 150,
    readOnly: true,
    get: (r) => r.ledger.name,
    set: (r) => r,
  },
  {
    id: 'included',
    header: 'In this scenario',
    tip: 'Whether this scenario plans with this account. Turn it off to leave the account out of this scenario only; the ledger keeps it.',
    type: 'boolean',
    width: 110,
    get: (r) => r.included,
    set: (r, v) => ({ ...r, included: v as boolean }),
  },
  {
    id: 'type',
    header: 'Type',
    tip: TIPS['accounts.type'],
    type: 'select',
    width: 140,
    readOnly: true,
    options: [...typeOptions, { value: 'inherited_ira', label: 'Inherited IRA' }],
    get: (r) => r.account.type,
    set: (r) => r,
  },
  {
    id: 'owner',
    header: 'Owner',
    tip: TIPS['accounts.owner'],
    type: 'select',
    width: 80,
    readOnly: true,
    options: ownerOptions,
    get: (r) => ('owner' in r.account ? r.account.owner : r.account.beneficiary),
    set: (r) => r,
  },
  ...regularColumns.filter((c) => !ACCOUNT_FACTS.has(c.id)).map(lift),
]

/**
 * The scenario entry for a ledger account, stored when it changes: its assumptions, and the balance only as an
 * override [P15.2].
 */
function linkedEntry(account: AccountT, acctId: string, override: AccountOverrideT, included: boolean): PlanAccountT {
  const { balance: _b, ...rest } = account
  // A deferred annuity's basis is the ledger's; a different one is the scenario's override [FR-RET-10].
  if (rest.type === 'deferred_annuity') delete (rest as { basis?: number }).basis
  const stored = Object.fromEntries(Object.entries(override).filter(([, v]) => v !== undefined))
  return {
    ...rest,
    ledgerAcctId: acctId,
    ...(included ? {} : { included: false }),
    ...(Object.keys(stored).length === 0 ? {} : { override: stored }),
  }
}

/** The row's overrides: its balance as overridden, and a deferred annuity's basis where it isn't the ledger's. */
function overridesOf(row: Linked, account: AccountT, balance: number | undefined): AccountOverrideT {
  const basis =
    account.type === 'deferred_annuity' && account.basis !== undefined && account.basis !== row.ledger.basis
      ? account.basis
      : undefined
  return { balance, basis }
}

type LinkedChange = { row: Linked; account: AccountT; override: AccountOverrideT; included?: boolean }

function saveLinked(changes: LinkedChange[], label?: string) {
  if (changes.length === 0) return
  updateScenario((d) => {
    for (const { row, account, override, included } of changes) {
      const entry = linkedEntry(account, row.ledger.acctId, override, included ?? row.included)
      if (row.storedIndex !== null) d.accounts[row.storedIndex] = entry
      else d.accounts.push(entry)
    }
  }, label)
}

export function InvestmentAccountsPanel() {
  const s = useActiveScenario()
  const rows = usePlanAccountRows()
  const labels = usePersonLabels()
  if (!s) return null
  const linked = (rows ?? []).filter((r): r is Linked => r.ledger !== undefined)
  const planned = s.accounts.filter((a) => !a.ledgerAcctId)
  const regular = planned.filter((a): a is Regular => a.type !== 'inherited_ira')
  const inherited = planned.filter((a): a is Inherited => a.type === 'inherited_ira')
  const savePlanned = (r: Regular[], i: Inherited[]) =>
    updateScenario((d) => {
      d.accounts = [...d.accounts.filter((a) => a.ledgerAcctId), ...r, ...i]
    })
  const overrideOf = (r: Linked) => (r.overridden ? r.account.balance : undefined)
  return (
    <Panel
      title="Accounts in the plan"
      description="The ledger’s accounts in roles the plan models, with this scenario’s assumptions about them, and planned accounts that don’t exist yet. Returns are nominal annual means before fees; a mean or volatility entered replaces the preset’s."
    >
      <h3 className="font-medium text-xs">From the ledger</h3>
      {rows === null ? (
        <p className="text-muted-foreground text-xs">Reading the ledger…</p>
      ) : linked.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No ledger account has a role the plan models yet. Give your checking, savings, brokerage and retirement
          accounts their roles in{' '}
          <Link to="/setup/roles" className="text-brand underline underline-offset-2">
            Role map
          </Link>
          .
        </p>
      ) : (
        <>
          <RoleChanges linked={linked} overrideOf={overrideOf} />
          <DataGrid
            label="Accounts from the ledger"
            rows={linked}
            columns={nameColumns(linkedColumns, labels)}
            onChange={(next) =>
              saveLinked(
                next
                  .map((row, i) => ({
                    row: linked[i]!,
                    account: row.account,
                    override: overridesOf(linked[i]!, row.account, overrideOf(linked[i]!)),
                    included: row.included,
                  }))
                  .filter((c, i) => c.account !== linked[i]!.account || c.included !== linked[i]!.included),
                next.some((row, i) => row.included !== linked[i]!.included)
                  ? 'leave an account out or include it'
                  : undefined,
              )
            }
          />
          <h3 className="font-medium text-xs">Starting balances</h3>
          <FieldRow>
            {linked.map((r) => (
              <LedgerValue
                key={r.ledger.acctId}
                label={r.ledger.name}
                tip={TIPS['accounts.balance']}
                type="currency"
                min={0}
                ledgerValue={r.ledger.balance}
                asOf={r.ledger.asOf}
                source={
                  <Link
                    to="/past/register/$acctId"
                    params={{ acctId: r.ledger.acctId }}
                    className="text-brand underline underline-offset-2"
                  >
                    {r.ledger.name}
                  </Link>
                }
                override={overrideOf(r)}
                onOverride={(v) =>
                  saveLinked(
                    [{ row: r, account: r.account, override: overridesOf(r, r.account, v) }],
                    v === undefined ? 'use the ledger’s balance' : 'override a balance',
                  )
                }
              />
            ))}
          </FieldRow>
        </>
      )}
      <h3 className="font-medium text-xs">Planned accounts</h3>
      <p className="text-muted-foreground text-xs">
        Accounts the plan needs that don’t exist yet, such as a future employer’s 401(k). Once one is opened, give it
        its role in the ledger and remove it here.
      </p>
      <DataGrid
        label="Planned accounts"
        rows={regular}
        columns={nameColumns(regularColumns, labels)}
        newRow={() => Account.parse({ type: 'traditional_ira', owner: 'person1' }) as Regular}
        onChange={(r) => savePlanned(r, inherited)}
      />
      <Annuitized linked={linked} />
      <GoalsFunded scenario={s} />
      <h3 className="font-medium text-xs">Planned inherited IRAs</h3>
      <p className="text-muted-foreground text-xs">
        The deadline, whether annual RMDs apply, and the divisor are derived from the original owner's dates. An
        inherited IRA in the ledger takes them from its account.
      </p>
      <DataGrid
        label="Inherited IRAs"
        rows={inherited}
        columns={nameColumns(inheritedColumns, labels)}
        newRow={() =>
          Account.parse({
            type: 'inherited_ira',
            beneficiary: 'person1',
            decedentBirthDate: '1940-01-01',
            decedentDeathDate: '2025-01-01',
          }) as Inherited
        }
        onChange={(i) => savePlanned(regular, i)}
      />
    </Panel>
  )
}

const kindLabel = (type: string) =>
  [...typeOptions, { value: 'inherited_ira', label: 'Inherited IRA' }].find((o) => o.value === type)?.label ?? type

/**
 * Accounts whose role changed in the ledger since the scenario stored them [FR-LED-5, P19.1]: they're in the plan as
 * their new kind already; saving stores the scenario's entry that way too.
 */
function RoleChanges({ linked, overrideOf }: { linked: Linked[]; overrideOf: (r: Linked) => number | undefined }) {
  const changed = linked.filter((r) => r.roleChanged)
  if (changed.length === 0) return null
  return (
    <ul aria-label="Accounts whose role changed" className="grid gap-1 text-xs">
      {changed.map((r) => (
        <li key={r.ledger.acctId} className="flex flex-wrap items-center gap-2 rounded border border-amber-300 p-2">
          <span>
            <strong>{r.ledger.name}</strong>: its role changed in the ledger, so the plan now treats it as{' '}
            {kindLabel(r.account.type)}, not {kindLabel(r.roleChanged!.from)}. Its return and fee are kept; this
            scenario’s other settings for it no longer apply.
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-6"
            onClick={() =>
              saveLinked(
                [{ row: r, account: r.account, override: overridesOf(r, r.account, overrideOf(r)) }],
                'save an account in its new kind',
              )
            }
          >
            Save in its new kind
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** Accounts that pay for an annuity, and when their money leaves [FR-RET-11]. */
function Annuitized({ linked }: { linked: Linked[] }) {
  const income = usePlanIncomeRows()
  const notes = (income?.annuities ?? []).flatMap((r) => {
    const a = r.annuity
    const funder = a?.fundedBy ? linked.find((l) => l.ledger.acctId === a.fundedBy) : undefined
    if (!a || !funder) return []
    const how =
      a.amountUsed === undefined ? 'its whole balance' : `$${Math.round(a.amountUsed).toLocaleString('en-US')}`
    return [{ key: a.label, text: `${funder.ledger.name} pays for ${a.label}: ${how} leaves it in ${a.start}.` }]
  })
  if (notes.length === 0) return null
  return (
    <ul className="grid gap-0.5 text-muted-foreground text-xs" aria-label="Accounts that pay for annuities">
      {notes.map((n) => (
        <li key={n.key}>{n.text}</li>
      ))}
    </ul>
  )
}

/** Each account's goals, linked to their pages [FR-UI-24]. */
function GoalsFunded({ scenario }: { scenario: PlanScenarioT }) {
  const rows = scenario.accounts
    .map((a) => ({
      name: a.label ?? a.id ?? a.type,
      goals: scenario.goals.filter((g) => g.funding.some((f) => f === a.id || f === a.label)),
    }))
    .filter((r) => r.goals.length > 0)
  if (rows.length === 0) return null
  return (
    <ul className="grid gap-0.5 text-xs" aria-label="Goals funded by these accounts">
      {rows.map((r) => (
        <li key={r.name}>
          <span className="text-muted-foreground">{r.name} funds </span>
          {r.goals.map((g, i) => (
            <span key={g.id}>
              {i > 0 && ', '}
              <Link to="/goals/$goalId" params={{ goalId: g.id }} className="text-brand underline">
                {g.name}
              </Link>
            </span>
          ))}
        </li>
      ))}
    </ul>
  )
}
