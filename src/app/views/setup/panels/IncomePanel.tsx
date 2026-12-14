import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Field, FieldRow, Panel, SelectField, SwitchField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { LedgerValue } from '@/app/components/LedgerValue.tsx'
import { runCommand, useAccounts } from '@/app/ledger/ledgerData.ts'
import { TIPS } from '@/app/tips.ts'
import { nameColumns, nameOptions, usePersonLabels } from '@/app/views/setup/people.ts'
import { Button } from '@/components/ui/button'
import {
  annuityAttrs,
  annuityExpected,
  type PlanAnnuityRow,
  type PlanStreamRow,
  streamAttrs,
} from '@/engine/model/incomeFromLedger.ts'
import { dollarsToCents } from '@/engine/money/index.ts'
import type {
  AnnuityOverrideT,
  AnnuityT,
  IncomeStreamT,
  PlanAnnuityT,
  PlanStreamT,
  StreamOverrideT,
} from '@/schema/model.ts'
import {
  updatePlanAnnuity,
  updatePlanStream,
  updateScenario,
  useActiveScenario,
  useFile,
  usePlanAccountRows,
  usePlanIncomeRows,
} from '@/state/scenario.ts'
import { includedColumn, isExcluded } from './includedColumn.ts'
import { PensionChoiceEditor } from './PensionChoiceEditor.tsx'

// Setup › Other income [P15.6, U4, Q8, FR-RET-7, FR-ROLE-5, FR-ROLE-11]: each pension or annuity income account, with
// its payout facts from the account's attributes, and each other-income account with a yearly amount; any fact
// overridable in this scenario, and Save to the account writes the scenario's figures to the account. Once payments
// start, the ledger's last twelve months show what was received. Below, planned income with no account.

const people = [
  { value: 'person1', label: 'Person 1' },
  { value: 'person2', label: 'Person 2' },
]

const annuityColumns: GridColumn<AnnuityT>[] = [
  {
    id: 'label',
    header: 'Label',
    tip: TIPS['annuities.label'],
    type: 'text',
    width: 120,
    get: (r) => r.label,
    set: (r, v) => ({ ...r, label: v as string }),
  },
  {
    id: 'owner',
    header: 'Owner',
    tip: TIPS['annuities.owner'],
    type: 'select',
    width: 80,
    options: people,
    get: (r) => r.owner,
    set: (r, v) => ({ ...r, owner: v as AnnuityT['owner'] }),
  },
  {
    id: 'monthly',
    header: 'Monthly payment',
    tip: TIPS['annuities.monthly'],
    type: 'currency',
    width: 110,
    min: 0,
    get: (r) => r.monthly,
    set: (r, v) => ({ ...r, monthly: v as number }),
  },
  {
    id: 'start',
    header: 'Start',
    tip: TIPS['annuities.start'],
    type: 'yearMonth',
    width: 90,
    get: (r) => r.start,
    set: (r, v) => ({ ...r, start: v as string }),
  },
  {
    id: 'cola',
    header: 'COLA',
    tip: TIPS['annuities.cola'],
    type: 'percent',
    width: 70,
    min: 0,
    max: 0.2,
    get: (r) => r.colaPercent,
    set: (r, v) => ({ ...r, colaPercent: v as number }),
  },
  {
    id: 'surv',
    header: 'Survivor %',
    tip: TIPS['annuities.surv'],
    type: 'percent',
    width: 80,
    min: 0,
    max: 1,
    get: (r) => r.survivorPercent,
    set: (r, v) => ({ ...r, survivorPercent: v as number }),
  },
  {
    id: 'qual',
    header: 'Qualified (IRA money)',
    tip: TIPS['annuities.qual'],
    type: 'boolean',
    width: 120,
    get: (r) => r.qualified,
    set: (r, v) => ({ ...r, qualified: v as boolean }),
  },
  {
    id: 'excl',
    header: 'Exclusion ratio',
    tip: TIPS['annuities.excl'],
    type: 'percent',
    width: 100,
    min: 0,
    max: 1,
    get: (r) => (r.qualified ? undefined : r.exclusionRatio),
    set: (r, v) => (r.qualified ? r : { ...r, exclusionRatio: v as number }),
  },
  {
    id: 'basis',
    header: 'Investment (basis)',
    tip: TIPS['annuities.basis'],
    type: 'currency',
    width: 110,
    optional: true,
    get: (r) => (r.qualified ? undefined : r.basis),
    set: (r, v) => (r.qualified ? r : { ...r, basis: v as number | undefined }),
  },
  includedColumn(TIPS['annuities.included']),
]

const streamColumns: GridColumn<IncomeStreamT>[] = [
  {
    id: 'label',
    header: 'Label',
    tip: TIPS['streams.label'],
    type: 'text',
    width: 130,
    get: (r) => r.label,
    set: (r, v) => ({ ...r, label: v as string }),
  },
  {
    id: 'owner',
    header: 'Owner',
    tip: TIPS['streams.owner'],
    type: 'select',
    width: 80,
    options: [...people, { value: 'joint', label: 'Joint' }],
    get: (r) => r.owner,
    set: (r, v) => ({ ...r, owner: v as IncomeStreamT['owner'] }),
  },
  {
    id: 'annual',
    header: 'Annual (base-date $)',
    tip: TIPS['streams.annual'],
    type: 'currency',
    width: 130,
    min: 0,
    get: (r) => r.annual,
    set: (r, v) => ({ ...r, annual: v as number }),
  },
  {
    id: 'start',
    header: 'Start',
    tip: TIPS['streams.start'],
    type: 'yearMonth',
    width: 90,
    get: (r) => r.start,
    set: (r, v) => ({ ...r, start: v as string }),
  },
  {
    id: 'end',
    header: 'End',
    tip: TIPS['streams.end'],
    type: 'yearMonth',
    width: 90,
    optional: true,
    get: (r) => r.end,
    set: (r, v) => ({ ...r, end: v as string | undefined }),
  },
  {
    id: 'indexing',
    header: 'Indexing',
    tip: TIPS['streams.indexing'],
    type: 'select',
    width: 110,
    options: [
      { value: 'inflation', label: 'Inflation' },
      { value: 'none', label: 'None' },
    ],
    get: (r) => (typeof r.indexing === 'number' ? 'none' : r.indexing),
    set: (r, v) => ({ ...r, indexing: v as 'inflation' | 'none' }),
  },
  {
    id: 'tax',
    header: 'Tax',
    tip: TIPS['streams.tax'],
    type: 'select',
    width: 90,
    options: [
      { value: 'ordinary', label: 'Taxable' },
      { value: 'tax_free', label: 'Tax-free' },
    ],
    get: (r) => r.tax,
    set: (r, v) => ({ ...r, tax: v as IncomeStreamT['tax'] }),
  },
  includedColumn(TIPS['streams.included']),
]

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
const PEOPLE = people as { value: 'person1' | 'person2'; label: string }[]
const OWNERS = [...PEOPLE, { value: 'joint' as const, label: 'Joint' }]

/** A fact that isn't a number: the account's value, or this scenario's, with a way back to the account's. */
function Fact({
  shown,
  ledger,
  overridden,
  onReset,
  children,
}: {
  shown: string
  ledger: string | undefined
  overridden: boolean
  onReset: () => void
  children: (hint: ReactNode) => ReactNode
}) {
  const hint = overridden ? (
    <>
      This scenario’s; the account has {ledger ?? 'none'}.{' '}
      <button type="button" className="text-brand underline" onClick={onReset}>
        Use the account’s
      </button>
    </>
  ) : ledger === undefined ? (
    'Not in the account yet.'
  ) : (
    `From the account: ${shown}.`
  )
  return <>{children(hint)}</>
}

function source(acctId: string, name: string) {
  return (
    <Link
      to="/setup/accounts"
      search={{ type: 'INCOME', select: acctId }}
      className="text-brand underline underline-offset-2"
    >
      {name}
    </Link>
  )
}

/** Writes role attributes to an income account, then clears the overrides they replace. */
function useSaveToAccount() {
  const accounts = useAccounts()
  return (acctId: string, attrs: Record<string, unknown>, then: () => void) => {
    const acct = accounts.find((a) => a.id === acctId)
    if (!acct) return
    void runCommand('accounts', 'patchAccount', {
      id: acct.id,
      roleAttrs: { ...(acct.roleAttrs ?? {}), ...attrs } as never,
    }).then((ok) => ok && then())
  }
}

function setOverride<O extends object>(e: { override?: O }, key: keyof O, v: unknown) {
  const o = { ...e.override } as Record<string, unknown>
  if (v === undefined) delete o[key as string]
  else o[key as string] = v
  e.override = Object.keys(o).length > 0 ? (o as O) : undefined
}

function SaveAll({ count, onSave }: { count: number; onSave: () => void }) {
  if (count === 0) return null
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="text-muted-foreground">
        {count === 1 ? 'One figure is' : `${count} figures are`} this scenario’s, not the account’s.
      </span>
      <Button variant="outline" size="sm" className="h-6 px-1.5 text-xs" onClick={onSave}>
        Save to the account
      </Button>
    </div>
  )
}

const monthYear = (d: string) =>
  new Date(`${d.slice(0, 7)}-15T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
/** The ledger's last twelve months before the base date, as "from Jan 2026 to Dec 2026". */
const periodOf = (p: { from: string; to: string }) => `from ${monthYear(p.from)} to ${monthYear(p.to)}`

type LastYear = { from: string; to: string }

/** The plan's accounts that can pay for an annuity [FR-RET-11]: deferred annuities and traditional accounts. */
function useFundingAccounts(): { value: string; label: string }[] {
  const rows = usePlanAccountRows() ?? []
  return rows.flatMap((r) =>
    r.ledger &&
    (r.account.type === 'deferred_annuity' ||
      r.account.type === 'traditional_ira' ||
      r.account.type === 'traditional_401k')
      ? [{ value: r.ledger.acctId, label: r.ledger.name }]
      : [],
  )
}

/** "Paid for by Fidelity annuity (the whole balance)" [FR-RET-11]. */
export function paidForBy(name: string, amountUsed: number | undefined): string {
  return `Paid for by ${name} (${amountUsed === undefined ? 'the whole balance' : `${usd(amountUsed)} of it`})`
}

/**
 * An annuity's funding account, amount used and quote's premium [FR-RET-11], each the account's or this scenario's.
 */
function Funding({
  name,
  l,
  o,
  override,
  clear,
  save,
}: {
  name: string
  l: NonNullable<PlanAnnuityRow['ledger']>
  o: AnnuityOverrideT
  override: (key: keyof AnnuityOverrideT, v: unknown) => void
  clear: (keys: (keyof AnnuityOverrideT)[]) => void
  save: ReturnType<typeof useSaveToAccount>
}) {
  const funders = useFundingAccounts()
  const nameOf = (id: string | undefined) => funders.find((f) => f.value === id)?.label
  const fundedBy = o.fundedBy ?? l.fundedBy
  const money = (key: 'amountUsed' | 'quotePremium', label: string, empty: string) => (
    <Fact
      shown={l[key] === undefined ? empty : usd(l[key])}
      ledger={l[key] === undefined ? undefined : usd(l[key])}
      overridden={o[key] !== undefined}
      onReset={() => override(key, undefined)}
    >
      {(hint) => (
        <Field
          label={`${name}: ${label}`}
          tip={TIPS[`annuities.${key}`]}
          type="currency"
          optional
          min={0}
          value={o[key] ?? l[key]}
          hint={l[key] === undefined && o[key] === undefined ? empty : hint}
          onCommit={(v) => override(key, v === l[key] ? undefined : (v as number | undefined))}
        />
      )}
    </Fact>
  )
  return (
    <>
      <Fact
        shown={nameOf(l.fundedBy) ?? ''}
        ledger={nameOf(l.fundedBy)}
        overridden={o.fundedBy !== undefined}
        onReset={() => override('fundedBy', undefined)}
      >
        {(hint) => (
          <SelectField
            label={`${name}: paid for by`}
            tip={TIPS['annuities.fundedBy']}
            value={fundedBy ?? ''}
            options={[{ value: '', label: 'Nothing (already paid for)' }, ...funders]}
            hint={hint}
            onChange={(v) => override('fundedBy', v === (l.fundedBy ?? '') || v === '' ? undefined : v)}
          />
        )}
      </Fact>
      {fundedBy !== undefined && (
        <>
          {money('amountUsed', 'amount used', 'The whole balance.')}
          {money('quotePremium', 'quote’s premium', 'None: the payment isn’t scaled.')}
          <SaveFunding l={l} o={o} save={save} clear={clear} />
        </>
      )}
    </>
  )
}

/** Save to the account for the funding facts that are this scenario's. */
function SaveFunding({
  l,
  o,
  save,
  clear,
}: {
  l: NonNullable<PlanAnnuityRow['ledger']>
  o: AnnuityOverrideT
  save: ReturnType<typeof useSaveToAccount>
  clear: (keys: (keyof AnnuityOverrideT)[]) => void
}) {
  const keys = (['fundedBy', 'amountUsed', 'quotePremium'] as const).filter((k) => o[k] !== undefined)
  if (keys.length === 0) return null
  const attrs = annuityAttrs(Object.fromEntries(keys.map((k) => [k, o[k]])) as AnnuityOverrideT)
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-6 self-end px-1.5 text-xs"
      onClick={() => save(l.acctId, attrs, () => clear(keys))}
    >
      Save funding to the account
    </Button>
  )
}

function LinkedAnnuity({
  r,
  lastYear,
}: {
  r: PlanAnnuityRow & { ledger: NonNullable<PlanAnnuityRow['ledger']> }
  lastYear: LastYear
}) {
  const save = useSaveToAccount()
  const period = periodOf(lastYear)
  const l = r.ledger
  const name = l.name
  const o = r.entry?.override ?? {}
  const edit = (recipe: (e: PlanAnnuityT) => void, label: string) => updatePlanAnnuity(r, recipe, label)
  const override = (key: keyof AnnuityOverrideT, v: unknown) =>
    edit((e) => setOverride(e, key, v), v === undefined ? 'use the account’s value' : 'override a pension fact')
  const src = source(l.acctId, name)
  const fundedBy = o.fundedBy ?? l.fundedBy
  const funders = useFundingAccounts()
  const funderName = funders.find((f) => f.value === fundedBy)?.label
  // A linked annuity's tax follows the account that pays for it [FR-RET-11].
  const qualified = r.annuity?.fundedBy !== undefined ? r.annuity.qualified : (o.qualified ?? l.qualified ?? true)
  const start = o.start ?? l.start
  const owner = o.owner ?? l.owner ?? 'person1'
  const named = nameOptions(PEOPLE, usePersonLabels())
  const ownerLabel = (v: string | undefined) => named.find((p) => p.value === v)?.label
  // Once payments start, the ledger confirms or corrects the amount.
  const due = r.annuity ? annuityExpected(r.annuity, lastYear.from) : 0
  const expected = due > 0 || l.received > 0 ? due : null
  // A pending choice [P15.12] replaces the payout facts: each option has its own.
  const pending = r.choice !== undefined
  return (
    <section aria-label={name} className="grid gap-2 rounded-md border p-2" data-testid="linked-annuity">
      <SwitchField
        label={`${name}: in this scenario`}
        tip="Whether this scenario includes this pension or annuity. Left out, its payments aren’t counted."
        checked={r.included}
        onChange={(v) =>
          edit(
            (e) => {
              e.included = v ? undefined : false
            },
            v ? 'include a pension' : 'leave a pension out',
          )
        }
      />
      {r.included && (
        <>
          {funderName && (
            <p className="text-muted-foreground text-xs" data-testid="paid-for-by">
              {paidForBy(funderName, o.amountUsed ?? l.amountUsed)}. The plan moves the money out in the month of the
              first payment.
            </p>
          )}
          {(l.role === 'pension' || fundedBy !== undefined) && (
            <PensionChoiceEditor
              acctId={l.acctId}
              name={name}
              baseYear={Number(lastYear.to.slice(0, 4)) + 1}
              annuity={l.role === 'annuity'}
            />
          )}
          {r.missing.length > 0 && (
            <p className="text-warning text-xs">
              The plan leaves it out until its{' '}
              {r.missing.map((m) => (m === 'monthly' ? 'monthly payment' : 'first payment')).join(' and ')}{' '}
              {r.missing.length > 1 ? 'are' : 'is'} entered: in {src}, or here for this scenario.
            </p>
          )}
          <FieldRow>
            {!pending && (
              <LedgerValue
                label={`${name}: monthly payment`}
                tip={TIPS['annuities.monthly']}
                type="currency"
                min={0}
                ledgerValue={l.monthly}
                source={src}
                override={o.monthly}
                onOverride={(v) => override('monthly', v)}
                onSaveToAccount={(v) =>
                  save(l.acctId, { monthly: dollarsToCents(v) }, () => override('monthly', undefined))
                }
              />
            )}
            {!pending && (
              <Fact
                shown={l.start ?? ''}
                ledger={l.start}
                overridden={o.start !== undefined}
                onReset={() => override('start', undefined)}
              >
                {(hint) => (
                  <Field
                    label={`${name}: first payment`}
                    tip={TIPS['annuities.start']}
                    type="yearMonth"
                    value={start}
                    hint={hint}
                    onCommit={(v) => override('start', v === l.start ? undefined : v)}
                  />
                )}
              </Fact>
            )}
            <Fact
              shown={ownerLabel(l.owner) ?? ''}
              ledger={ownerLabel(l.owner)}
              overridden={o.owner !== undefined}
              onReset={() => override('owner', undefined)}
            >
              {(hint) => (
                <SelectField
                  label={`${name}: owner`}
                  tip={TIPS['annuities.owner']}
                  value={owner}
                  options={named}
                  hint={hint}
                  onChange={(v) => override('owner', v === l.owner ? undefined : v)}
                />
              )}
            </Fact>
            <LedgerValue
              label={`${name}: COLA`}
              tip={TIPS['annuities.cola']}
              type="percent"
              min={0}
              max={0.2}
              ledgerValue={l.colaPercent ?? 0}
              source={src}
              override={o.colaPercent}
              onOverride={(v) => override('colaPercent', v)}
              onSaveToAccount={(v) => save(l.acctId, { cola: v }, () => override('colaPercent', undefined))}
            />
            {!pending && (
              <LedgerValue
                label={`${name}: survivor share`}
                tip={TIPS['annuities.surv']}
                type="percent"
                min={0}
                max={1}
                ledgerValue={l.survivorPercent ?? 0}
                source={src}
                override={o.survivorPercent}
                onOverride={(v) => override('survivorPercent', v)}
                onSaveToAccount={(v) =>
                  save(l.acctId, { survivorPercent: v }, () => override('survivorPercent', undefined))
                }
              />
            )}
            {l.role === 'annuity' && (
              <Funding
                name={name}
                l={l}
                o={o}
                override={override}
                clear={(keys) =>
                  edit((e) => {
                    for (const k of keys) setOverride(e, k, undefined)
                  }, 'save an annuity’s funding to its account')
                }
                save={save}
              />
            )}
            {fundedBy === undefined && (
              <Fact
                shown={l.qualified === false ? 'after-tax' : 'pre-tax'}
                ledger={l.qualified === undefined ? undefined : l.qualified ? 'pre-tax' : 'after-tax'}
                overridden={o.qualified !== undefined}
                onReset={() => override('qualified', undefined)}
              >
                {(hint) => (
                  <SelectField
                    label={`${name}: paid for with`}
                    tip={TIPS['annuities.qual']}
                    value={qualified ? 'pre' : 'after'}
                    options={[
                      { value: 'pre' as const, label: 'Pre-tax money (fully taxable)' },
                      { value: 'after' as const, label: 'After-tax money' },
                    ]}
                    hint={hint}
                    onChange={(v) =>
                      override('qualified', (v === 'pre') === (l.qualified ?? true) ? undefined : v === 'pre')
                    }
                  />
                )}
              </Fact>
            )}
            {!qualified && (
              <>
                <LedgerValue
                  label={`${name}: exclusion ratio`}
                  tip={TIPS['annuities.excl']}
                  type="percent"
                  min={0}
                  max={1}
                  ledgerValue={l.exclusionRatio ?? 0}
                  source={src}
                  override={o.exclusionRatio}
                  onOverride={(v) => override('exclusionRatio', v)}
                  onSaveToAccount={(v) =>
                    save(l.acctId, { exclusionRatio: v }, () => override('exclusionRatio', undefined))
                  }
                />
                {fundedBy === undefined && (
                  <LedgerValue
                    label={`${name}: investment (basis)`}
                    tip={TIPS['annuities.basis']}
                    type="currency"
                    min={0}
                    ledgerValue={l.basis}
                    source={src}
                    override={o.basis}
                    onOverride={(v) => override('basis', v)}
                    onSaveToAccount={(v) =>
                      save(l.acctId, { basis: dollarsToCents(v) }, () => override('basis', undefined))
                    }
                  />
                )}
              </>
            )}
          </FieldRow>
          {expected !== null && (
            <p className="text-muted-foreground text-xs" data-testid="received">
              Received {usd(l.received)} {period}; the plan expects {usd(expected)}.
            </p>
          )}
          <SaveAll
            count={r.overridden.length}
            onSave={() =>
              save(l.acctId, annuityAttrs(o), () =>
                edit((e) => {
                  e.override = undefined
                }, 'save a pension’s figures to its account'),
              )
            }
          />
        </>
      )}
    </section>
  )
}

function LinkedStream({
  r,
  lastYear,
}: {
  r: PlanStreamRow & { ledger: NonNullable<PlanStreamRow['ledger']> }
  lastYear: LastYear
}) {
  const save = useSaveToAccount()
  const period = periodOf(lastYear)
  const l = r.ledger
  const name = l.name
  const o = r.entry?.override ?? {}
  const edit = (recipe: (e: PlanStreamT) => void, label: string) => updatePlanStream(r, recipe, label)
  const override = (key: keyof StreamOverrideT, v: unknown) =>
    edit((e) => setOverride(e, key, v), v === undefined ? 'use the account’s value' : 'override an income fact')
  const src = source(l.acctId, name)
  const owners = nameOptions(OWNERS, usePersonLabels())
  const ownerLabel = (v: string | undefined) => owners.find((p) => p.value === v)?.label
  return (
    <section aria-label={name} className="grid gap-2 rounded-md border p-2" data-testid="linked-stream">
      <SwitchField
        label={`${name}: in this scenario`}
        tip="Whether this scenario includes this income. Left out, it isn’t counted."
        checked={r.included}
        onChange={(v) =>
          edit(
            (e) => {
              e.included = v ? undefined : false
            },
            v ? 'include income' : 'leave income out',
          )
        }
      />
      {r.included && (
        <>
          {r.missing.length > 0 && (
            <p className="text-warning text-xs">
              The plan leaves it out until its{' '}
              {r.missing.map((m) => (m === 'annual' ? 'yearly amount' : 'start')).join(' and ')}{' '}
              {r.missing.length > 1 ? 'are' : 'is'} entered: in {src}, or here for this scenario.
            </p>
          )}
          <FieldRow>
            <LedgerValue
              label={`${name}: yearly amount`}
              tip={TIPS['streams.annual']}
              type="currency"
              min={0}
              ledgerValue={l.annual}
              source={src}
              override={o.annual}
              onOverride={(v) => override('annual', v)}
              onSaveToAccount={(v) =>
                save(l.acctId, { annual: dollarsToCents(v) }, () => override('annual', undefined))
              }
            />
            {(['start', 'end'] as const).map((k) => (
              <Fact
                key={k}
                shown={l[k] ?? ''}
                ledger={l[k]}
                overridden={o[k] !== undefined}
                onReset={() => override(k, undefined)}
              >
                {(hint) => (
                  <Field
                    label={`${name}: ${k === 'start' ? 'starts' : 'ends'}`}
                    tip={TIPS[`streams.${k}`]}
                    type="yearMonth"
                    optional={k === 'end'}
                    value={o[k] ?? l[k]}
                    hint={hint}
                    onCommit={(v) => override(k, v === l[k] ? undefined : v)}
                  />
                )}
              </Fact>
            ))}
            <Fact
              shown={ownerLabel(l.owner) ?? ''}
              ledger={ownerLabel(l.owner)}
              overridden={o.owner !== undefined}
              onReset={() => override('owner', undefined)}
            >
              {(hint) => (
                <SelectField
                  label={`${name}: owner`}
                  tip={TIPS['streams.owner']}
                  value={o.owner ?? l.owner ?? 'joint'}
                  options={owners}
                  hint={hint}
                  onChange={(v) => override('owner', v === l.owner ? undefined : v)}
                />
              )}
            </Fact>
          </FieldRow>
          {l.received > 0 && (
            <p className="text-muted-foreground text-xs" data-testid="received">
              Received {usd(l.received)} {period}; the plan expects {usd(r.stream?.annual ?? 0)} a year (today’s
              dollars). {l.tax === 'ordinary' ? 'Taxable' : 'Tax-free'}, from the account’s role.
            </p>
          )}
          <SaveAll
            count={r.overridden.length}
            onSave={() =>
              save(l.acctId, streamAttrs(o), () =>
                edit((e) => {
                  e.override = undefined
                }, 'save income figures to its account'),
              )
            }
          />
        </>
      )}
    </section>
  )
}

const plannedAnnuity = (e: PlanAnnuityT): AnnuityT => ({
  label: e.label ?? 'Annuity',
  owner: e.owner ?? 'person1',
  monthly: e.monthly ?? 0,
  start: e.start ?? '',
  colaPercent: e.colaPercent ?? 0,
  survivorPercent: e.survivorPercent ?? 0,
  qualified: e.qualified ?? true,
  exclusionRatio: e.exclusionRatio ?? 0,
  ...(e.basis !== undefined ? { basis: e.basis } : {}),
  included: e.included !== false,
})

const plannedStream = (e: PlanStreamT): IncomeStreamT => ({
  label: e.label ?? 'Income',
  owner: e.owner ?? 'joint',
  annual: e.annual ?? 0,
  start: e.start ?? '',
  ...(e.end ? { end: e.end } : {}),
  indexing: e.indexing ?? 'inflation',
  tax: e.tax ?? 'ordinary',
  included: e.included !== false,
})

/** Income other than Social Security and earnings [FR-INC-2, FR-INC-3, P15.6]. */
export function IncomePanel() {
  const labels = usePersonLabels()
  const s = useActiveScenario()
  const file = useFile()
  const rows = usePlanIncomeRows()
  if (!s || !file) return null
  const linkedAnnuities = (rows?.annuities ?? []).filter(
    (r): r is PlanAnnuityRow & { ledger: NonNullable<PlanAnnuityRow['ledger']> } => r.ledger !== undefined,
  )
  const linkedStreams = (rows?.streams ?? []).filter(
    (r): r is PlanStreamRow & { ledger: NonNullable<PlanStreamRow['ledger']> } => r.ledger !== undefined,
  )
  const plannedAnnuities = s.income.annuities.filter((e) => !e.ledgerAcctId)
  const plannedStreams = s.income.streams.filter((e) => !e.ledgerAcctId)
  const roleMap = (
    <Link to="/setup/roles" className="text-brand underline underline-offset-2">
      Role map
    </Link>
  )
  return (
    <Panel
      title="Other income"
      description="Income besides pay and Social Security: pensions and annuities from their income accounts, other income with a yearly amount, and income planned with no account yet."
    >
      <h3 className="font-medium text-xs">Pensions and annuities</h3>
      {rows === null ? (
        <p className="text-muted-foreground text-xs">Reading the ledger…</p>
      ) : linkedAnnuities.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No pension or annuity accounts in the ledger. Give an income account the Pension or Annuity role in {roleMap}{' '}
          and enter its payment there, or plan one below.
        </p>
      ) : (
        linkedAnnuities.map((r) => <LinkedAnnuity key={r.ledger.acctId} r={r} lastYear={rows.lastYear} />)
      )}
      <DataGrid
        label="Planned pensions and annuities"
        rows={plannedAnnuities.map(plannedAnnuity)}
        columns={nameColumns(annuityColumns, labels)}
        dimRow={isExcluded}
        newRow={(): AnnuityT => ({
          label: 'Annuity',
          owner: 'person1',
          monthly: 0,
          start: file.household.baseDate,
          colaPercent: 0,
          survivorPercent: 0,
          qualified: true,
          exclusionRatio: 0,
          included: true,
        })}
        onChange={(planned) =>
          updateScenario((d) => {
            d.income.annuities = [...d.income.annuities.filter((e) => e.ledgerAcctId), ...planned]
          })
        }
      />
      <h3 className="font-medium text-xs">Other income</h3>
      {linkedStreams.map((r) => rows && <LinkedStream key={r.ledger.acctId} r={r} lastYear={rows.lastYear} />)}
      <DataGrid
        label="Planned other income"
        rows={plannedStreams.map(plannedStream)}
        columns={nameColumns(streamColumns, labels)}
        dimRow={isExcluded}
        newRow={(): IncomeStreamT => ({
          label: 'Income',
          owner: 'joint',
          annual: 0,
          start: file.household.baseDate,
          indexing: 'inflation',
          tax: 'ordinary',
          included: true,
        })}
        onChange={(planned) =>
          updateScenario((d) => {
            d.income.streams = [...d.income.streams.filter((e) => e.ledgerAcctId), ...planned]
          })
        }
      />
    </Panel>
  )
}
