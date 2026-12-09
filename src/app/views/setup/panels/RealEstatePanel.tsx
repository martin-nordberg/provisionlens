import { Link } from '@tanstack/react-router'
import { Field, FieldRow, Panel, SelectField, SwitchField } from '@/app/components/fields.tsx'
import { LedgerValue } from '@/app/components/LedgerValue.tsx'
import { runCommand, useAccounts } from '@/app/ledger/ledgerData.ts'
import { TIPS } from '@/app/tips.ts'
import type { PlanRealEstateRow } from '@/engine/model/realEstateFromLedger.ts'
import { dollarsToCents } from '@/engine/money/index.ts'
import { PlanRealEstate, type PlanRealEstateT, type RealEstateOverrideT } from '@/schema/model.ts'
import {
  updatePlanRealEstate,
  updateScenario,
  useActiveScenario,
  usePlanAccountRows,
  usePlanRealEstateRows,
} from '@/state/scenario.ts'

// Setup › Home › Other real estate [P15.5, U2, Q4, Q21, FR-ROLE-5]: each `other-real-estate` account with its value and
// basis from the account and its costs and rent from the budget lines linked to it, each overridable in this scenario;
// the scenario's appreciation, sale plan and where the proceeds go; and planned properties.

type Key = keyof RealEstateOverrideT
const FLOWS: { key: Exclude<Key, 'value' | 'basis'>; label: string; tip: string }[] = [
  {
    key: 'propertyTax',
    label: 'Property tax a year',
    tip: 'From the budget’s property tax lines linked to this property. Itemized when it isn’t rented; a rental’s is a rental expense.',
  },
  {
    key: 'otherCosts',
    label: 'Other costs a year',
    tip: 'Insurance, HOA dues and upkeep: the budget’s lines linked to this property. They rise with inflation and end with a sale.',
  },
  {
    key: 'rent',
    label: 'Rent a year',
    tip: 'From the budget’s rental income lines linked to this property. Taxed as ordinary income less the property’s costs; depreciation isn’t modeled.',
  },
]

/** The scenario's choices about a property: appreciation, sale and proceeds. */
function Choices({
  entry,
  edit,
  name,
}: {
  entry: PlanRealEstateT
  edit: (recipe: (e: PlanRealEstateT) => void, label: string) => void
  name: string
}) {
  const accounts = usePlanAccountRows() ?? []
  const destinations = accounts
    .filter((r) => r.account.type === 'taxable' || r.account.type === 'cash')
    .map((r) => ({
      value: r.ledger?.acctId ?? r.account.id ?? r.account.label ?? '',
      label: r.ledger?.name ?? r.account.label ?? r.account.type,
    }))
    .filter((o) => o.value)
  return (
    <FieldRow>
      <Field
        label={`${name}: appreciation (mean)`}
        tip={TIPS['home.appreciation.mean']}
        type="percent"
        min={-0.1}
        max={0.2}
        value={entry.appreciation.mean}
        onCommit={(v) =>
          edit((e) => {
            e.appreciation.mean = v as number
          }, 'property appreciation')
        }
      />
      <Field
        label={`${name}: appreciation (volatility)`}
        tip={TIPS['home.appreciation.sd']}
        type="percent"
        min={0}
        max={0.5}
        value={entry.appreciation.sd}
        onCommit={(v) =>
          edit((e) => {
            e.appreciation.sd = v as number
          }, 'property volatility')
        }
      />
      <SelectField
        label={`${name}: sale`}
        tip="Keep it, sell it on a date, or sell it only if savings fall below a floor. The gain over its basis is taxed as a capital gain."
        value={entry.sale.mode}
        options={[
          { value: 'none' as const, label: 'Keep' },
          { value: 'planned' as const, label: 'Planned date' },
          { value: 'backstop' as const, label: 'Backstop (low savings)' },
        ]}
        onChange={(v) =>
          edit((e) => {
            e.sale.mode = v
          }, 'property sale')
        }
      />
      {entry.sale.mode === 'planned' && (
        <Field
          label={`${name}: sale date`}
          tip="The month it’s sold; the proceeds arrive that year."
          type="yearMonth"
          value={entry.sale.date}
          onCommit={(v) =>
            edit((e) => {
              e.sale.date = v as string | undefined
            }, 'property sale date')
          }
        />
      )}
      {entry.sale.mode === 'backstop' && (
        <Field
          label={`${name}: sell below`}
          tip="It’s sold the first year liquid savings start below this (today’s dollars)."
          type="currency"
          min={0}
          value={entry.sale.liquidFloor}
          onCommit={(v) =>
            edit((e) => {
              e.sale.liquidFloor = v as number
            }, 'property sale floor')
          }
        />
      )}
      {entry.sale.mode !== 'none' && (
        <>
          <Field
            label={`${name}: selling costs`}
            tip="Commission and closing costs, as a share of the price."
            type="percent"
            min={0}
            max={0.2}
            value={entry.sale.sellingCostPct}
            onCommit={(v) =>
              edit((e) => {
                e.sale.sellingCostPct = v as number
              }, 'property selling costs')
            }
          />
          <SelectField
            label={`${name}: proceeds to`}
            tip="The account the sale’s proceeds go to: a brokerage or cash account. Without one, the first brokerage account."
            value={entry.proceedsTo ?? ''}
            options={[{ value: '', label: 'The brokerage account' }, ...destinations]}
            onChange={(v) =>
              edit((e) => {
                e.proceedsTo = v || undefined
              }, 'sale proceeds account')
            }
          />
        </>
      )}
    </FieldRow>
  )
}

type Linked = PlanRealEstateRow & { ledger: NonNullable<PlanRealEstateRow['ledger']> }

function LinkedProperty({ r }: { r: Linked }) {
  const accounts = useAccounts()
  const entry = r.entry ?? PlanRealEstate.parse({ ledgerAcctId: r.ledger.acctId })
  const name = r.ledger.name
  const edit = (recipe: (e: PlanRealEstateT) => void, label: string) => updatePlanRealEstate(r, recipe, label)
  const override = (key: Key, v: number | undefined) =>
    edit(
      (e) => {
        const o: RealEstateOverrideT = { ...e.override, [key]: v }
        if (v === undefined) delete o[key]
        e.override = Object.keys(o).length > 0 ? o : undefined
      },
      v === undefined ? 'use the ledger’s value' : 'override a property fact',
    )
  const source = (
    <Link
      to="/setup/accounts"
      search={{ type: 'ASSET', select: r.ledger.acctId }}
      className="text-brand underline underline-offset-2"
    >
      {name}
    </Link>
  )
  const budget = (
    <Link to="/next-year" className="text-brand underline underline-offset-2">
      the budget
    </Link>
  )
  const saveBasis = (v: number) => {
    const acct = accounts.find((a) => a.id === r.ledger.acctId)
    if (!acct) return
    void runCommand('accounts', 'patchAccount', {
      id: acct.id,
      roleAttrs: { ...(acct.roleAttrs ?? {}), costBasis: dollarsToCents(v) } as never,
    }).then((ok) => ok && override('basis', undefined))
  }
  const o = entry.override ?? {}
  return (
    <section aria-label={name} className="grid gap-2 rounded-md border p-2" data-testid="real-estate">
      <SwitchField
        label={`${name}: in this scenario`}
        tip="Whether this scenario includes the property. Left out, its linked costs count as spending and its rent isn’t counted."
        checked={entry.included !== false}
        onChange={(v) =>
          edit(
            (e) => {
              e.included = v ? undefined : false
            },
            v ? 'include a property' : 'leave a property out',
          )
        }
      />
      {entry.included !== false && (
        <>
          <FieldRow>
            <LedgerValue
              label={`${name}: value`}
              tip="What it would sell for today, from the account. Record a new value there with Revalue."
              type="currency"
              min={0}
              ledgerValue={r.ledger.value}
              asOf={r.ledger.asOfDate}
              source={source}
              override={o.value}
              onOverride={(v) => override('value', v)}
            />
            <LedgerValue
              label={`${name}: cost basis`}
              tip="What was paid for it plus improvements, from the account. A sale is taxed on the gain over it."
              type="currency"
              min={0}
              ledgerValue={r.ledger.basis}
              source={source}
              override={o.basis}
              onOverride={(v) => override('basis', v)}
              onSaveToAccount={saveBasis}
            />
            {FLOWS.map((f) => (
              <LedgerValue
                key={f.key}
                label={`${name}: ${f.label.toLowerCase()}`}
                tip={f.tip}
                type="currency"
                min={0}
                ledgerValue={r.budget?.[f.key]}
                source={budget}
                override={o[f.key]}
                onOverride={(v) => override(f.key, v)}
              />
            ))}
          </FieldRow>
          <Choices entry={entry} edit={edit} name={name} />
        </>
      )}
    </section>
  )
}

function PlannedProperty({ entry, index }: { entry: PlanRealEstateT; index: number }) {
  const name = entry.label ?? 'Planned property'
  const edit = (recipe: (e: PlanRealEstateT) => void, label: string) =>
    updateScenario((d) => recipe(d.realEstate[index]!), label)
  const money = (key: 'value' | 'basis' | Exclude<Key, 'value' | 'basis'>, label: string, tip: string) => (
    <Field
      label={`${name}: ${label}`}
      tip={tip}
      type="currency"
      min={0}
      value={entry[key] ?? 0}
      onCommit={(v) =>
        edit((e) => {
          e[key] = v as number
        }, `planned property ${label}`)
      }
    />
  )
  return (
    <section aria-label={name} className="grid gap-2 rounded-md border p-2" data-testid="planned-real-estate">
      <FieldRow>
        <Field
          label="Planned property"
          tip="A property with no account yet. Once it’s bought, give its account the Other real estate role and remove this."
          type="text"
          value={entry.label ?? ''}
          onCommit={(v) =>
            edit((e) => {
              e.label = String(v)
            }, 'planned property name')
          }
        />
        {money('value', 'value', 'What it would sell for today.')}
        {money('basis', 'cost basis', 'What was paid for it plus improvements.')}
        {FLOWS.map((f) => money(f.key, f.label.toLowerCase(), f.tip))}
      </FieldRow>
      <Choices entry={entry} edit={edit} name={name} />
      <button
        type="button"
        className="justify-self-start text-destructive text-xs underline"
        onClick={() =>
          updateScenario((d) => {
            d.realEstate.splice(index, 1)
          }, 'remove a planned property')
        }
      >
        Remove {name}
      </button>
    </section>
  )
}

export function RealEstatePanel() {
  const s = useActiveScenario()
  const rows = usePlanRealEstateRows()
  if (!s) return null
  const linked = (rows ?? []).filter((r): r is Linked => r.ledger !== undefined)
  return (
    <Panel
      title="Other real estate"
      description="A cabin, a rental, land: each Other real estate account, with its value and basis from the account and its costs and rent from the budget lines linked to it. It counts toward net worth, not liquid savings."
    >
      {rows === null ? (
        <p className="text-muted-foreground text-xs">Reading the ledger…</p>
      ) : linked.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No other real estate in the ledger. Give a property’s account the Other real estate role in{' '}
          <Link to="/setup/roles" className="text-brand underline underline-offset-2">
            Role map
          </Link>
          , and link its property tax, insurance and rental income accounts to it.
        </p>
      ) : (
        linked.map((r) => <LinkedProperty key={r.ledger.acctId} r={r} />)
      )}
      {s.realEstate.map((e, i) =>
        e.ledgerAcctId ? null : <PlannedProperty key={e.id ?? e.label} entry={e} index={i} />,
      )}
      <button
        type="button"
        className="justify-self-start text-brand text-xs underline"
        onClick={() =>
          updateScenario((d) => {
            d.realEstate.push(PlanRealEstate.parse({ id: crypto.randomUUID(), label: 'Planned property', value: 0 }))
          }, 'add a planned property')
        }
      >
        Add a planned property
      </button>
    </Panel>
  )
}
