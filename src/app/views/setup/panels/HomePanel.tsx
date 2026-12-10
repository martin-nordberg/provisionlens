import { Link } from '@tanstack/react-router'
import { Field, FieldRow, Panel, SelectField, SwitchField } from '@/app/components/fields.tsx'
import { LedgerValue } from '@/app/components/LedgerValue.tsx'
import { runCommand, useAccounts } from '@/app/ledger/ledgerData.ts'
import { TIPS, type TipKey } from '@/app/tips.ts'
import { paymentsToPayoff } from '@/engine/accounts/mortgage.ts'
import { parseYM, ymMonth, ymYear } from '@/engine/core/dates.ts'
import { dollarsToCents } from '@/engine/money/index.ts'
import { type HomeOverrideT, PlanHome, type PlanHomeT } from '@/schema/model.ts'
import {
  updateScenario,
  useActiveScenario,
  useFile,
  useLedgerHome,
  usePlanDebtRows,
  usePlanHomeView,
} from '@/state/scenario.ts'

type CostKey = keyof PlanHomeT['costs']
const COSTS: { key: CostKey; label: string }[] = [
  { key: 'propertyTax', label: 'Property tax' },
  { key: 'insurance', label: 'Homeowners insurance' },
  { key: 'maintenance', label: 'Maintenance' },
]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const money2 = (x: number) => `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * The home's mortgage [FR-ACC-7, P15.3]: its loan account (on Debts), with the payoff it gives. The balance comes from
 * the ledger and the rate and payment from the account's role, overridable per scenario on Debts.
 */
function MortgageSummary() {
  const rows = usePlanDebtRows()
  if (rows === null) return <p className="text-muted-foreground text-xs">Reading the ledger…</p>
  const r = rows.find((x) => x.kind === 'mortgage' && x.included)
  const debts = (
    <Link to="/setup/debts" className="text-brand underline underline-offset-2">
      Debts
    </Link>
  )
  if (!r)
    return (
      <p className="text-muted-foreground text-xs" data-testid="mortgage-note">
        No mortgage. A mortgage is a loan account in the mortgage role, secured by the home; it then appears on {debts}.
      </p>
    )
  if (!r.debt)
    return (
      <p className="text-destructive text-xs" role="alert" data-testid="mortgage-note">
        The mortgage {r.ledger ? `(${r.ledger.name}) ` : ''}is left out of the plan until its {r.missing.join(' and ')}{' '}
        {r.missing.length > 1 ? 'are' : 'is'} entered on {debts}.
      </p>
    )
  const mg = r.debt
  const interest = (mg.balance * mg.rate) / 12
  const nPay = paymentsToPayoff(mg.balance, mg.rate / 12, mg.payment)
  if (!Number.isFinite(nPay))
    return (
      <p className="text-destructive text-xs" role="alert" data-testid="mortgage-note">
        The mortgage’s payment ({money2(mg.payment)}) must be more than its monthly interest ({money2(interest)}), or it
        never pays off. Correct it on {debts}.
      </p>
    )
  const payoff = parseYM(mg.asOf) + nPay
  return (
    <p className="text-muted-foreground text-xs" data-testid="mortgage-note">
      {r.ledger?.name ?? mg.label}: {money2(mg.balance)} owed at {pct(mg.rate)}, {money2(mg.payment)} a month (on{' '}
      {debts}). Paid off in {MONTHS[ymMonth(payoff) - 1]} {ymYear(payoff)} ({nPay} more payments). The payment stops at
      payoff or a sale; the balance is paid from the sale proceeds. Interest is an itemized deduction (on up to $750,000
      of debt).
    </p>
  )
}

const pct = (r: number) => `${Number((r * 100).toFixed(3))}%`

/** Edits the home's override, dropping it when empty. */
function setOverride(recipe: (o: HomeOverrideT) => void, label: string) {
  updateScenario((d) => {
    if (!d.home) return
    // A plain copy: the override is an Immer draft, which structuredClone can't copy.
    const prev = d.home.override
    const o: HomeOverrideT = { ...prev, ...(prev?.costs ? { costs: { ...prev.costs } } : {}) }
    recipe(o)
    if (o.costs && Object.values(o.costs).every((v) => v === undefined)) delete o.costs
    for (const k of Object.keys(o) as (keyof HomeOverrideT)[]) if (o[k] === undefined) delete o[k]
    d.home.override = Object.keys(o).length > 0 ? o : undefined
  }, label)
}

/** The home's value and basis: from its account, or entered for a planned home [P15.4]. */
function ValueAndBasis({ home: h }: { home: PlanHomeT }) {
  const view = usePlanHomeView()
  const accounts = useAccounts()
  if (!h.ledgerAcctId)
    return (
      <>
        <Field
          label="Value today"
          tip={TIPS['home.value']}
          type="currency"
          min={0}
          value={h.value ?? 0}
          onCommit={(v) =>
            updateScenario((d) => {
              d.home!.value = v as number
            })
          }
        />
        <Field
          label="Cost basis"
          tip={TIPS['home.basis']}
          type="currency"
          min={0}
          value={h.basis ?? 0}
          onCommit={(v) =>
            updateScenario((d) => {
              d.home!.basis = v as number
            })
          }
        />
      </>
    )
  const ledger = view?.ledger
  if (!ledger)
    return (
      <p className="text-destructive text-xs" role="alert">
        {view === null
          ? 'Reading the ledger…'
          : 'The home’s account is gone, so the plan leaves the home out. Turn We own a home off and on to link the ledger’s home, if it has one.'}
      </p>
    )
  const source = (
    <Link
      to="/setup/accounts"
      search={{ type: 'ASSET', select: ledger.acctId }}
      className="text-brand underline underline-offset-2"
    >
      {ledger.name}
    </Link>
  )
  const saveBasis = (v: number) => {
    const acct = accounts.find((a) => a.id === ledger.acctId)
    if (!acct) return
    void runCommand('accounts', 'patchAccount', {
      id: acct.id,
      roleAttrs: { ...(acct.roleAttrs ?? {}), costBasis: dollarsToCents(v) } as never,
    }).then(
      (ok) =>
        ok &&
        setOverride((o) => {
          o.basis = undefined
        }, 'save the basis to the account'),
    )
  }
  return (
    <>
      <LedgerValue
        label="Value today"
        tip={`${TIPS['home.value']} From the home’s account; record a new value there with Revalue.`}
        type="currency"
        min={0}
        ledgerValue={ledger.value}
        asOf={ledger.asOfDate}
        source={source}
        override={h.override?.value}
        onOverride={(v) =>
          setOverride(
            (o) => {
              o.value = v
            },
            v === undefined ? 'use the ledger’s home value' : 'override the home value',
          )
        }
      />
      <LedgerValue
        label="Cost basis"
        tip={`${TIPS['home.basis']} From the home account’s cost basis.`}
        type="currency"
        min={0}
        ledgerValue={ledger.basis}
        source={source}
        override={h.override?.basis}
        onOverride={(v) =>
          setOverride(
            (o) => {
              o.basis = v
            },
            v === undefined ? 'use the account’s basis' : 'override the basis',
          )
        }
        onSaveToAccount={saveBasis}
      />
    </>
  )
}

/** The home's annual costs: from the budget's home lines, or entered [P15.4]. */
function HomeCosts({ home: h }: { home: PlanHomeT }) {
  const view = usePlanHomeView()
  const budget = view?.budgetCosts
  const source = (
    <Link to="/next-year" className="text-brand underline underline-offset-2">
      the budget
    </Link>
  )
  if (budget)
    return (
      <>
        <p className="text-muted-foreground text-xs">
          From the ongoing lines in {source} on property tax, insurance, upkeep and HOA dues (dues count as upkeep).
          They rise with inflation and end with a sale; one-time home costs stay in Spending.
        </p>
        <FieldRow>
          {COSTS.map((c) => (
            <LedgerValue
              key={c.key}
              label={c.label}
              tip={TIPS[`home.costs.${c.key}` as TipKey]}
              type="currency"
              min={0}
              ledgerValue={budget[c.key]}
              source={source}
              override={h.override?.costs?.[c.key]}
              onOverride={(v) =>
                setOverride(
                  (o) => {
                    o.costs = { ...o.costs, [c.key]: v }
                  },
                  v === undefined ? 'use the budget’s cost' : 'override a home cost',
                )
              }
            />
          ))}
        </FieldRow>
      </>
    )
  return (
    <FieldRow>
      {COSTS.map((c) => (
        <Field
          key={c.key}
          leverPath={`home.costs.${c.key}`}
          label={c.label}
          tip={TIPS[`home.costs.${c.key}` as TipKey]}
          type="currency"
          min={0}
          value={h.costs[c.key]}
          hint={c.key === 'insurance' ? 'Escrowed or not' : undefined}
          onCommit={(v) =>
            updateScenario((d) => {
              d.home!.costs[c.key] = v as number
            })
          }
        />
      ))}
    </FieldRow>
  )
}

/**
 * Home [FR-ACC-7, P15.4]: value, appreciation, carrying costs, and an optional planned or backstop sale, possibly downsizing
 * to a replacement home with lower costs. The mortgage is a debt (P15.3).
 */
export function HomePanel() {
  const s = useActiveScenario()
  const file = useFile()
  const ledgerHome = useLedgerHome()
  if (!s || !file) return null
  const h = s.home
  return (
    <Panel
      title="Home"
      description="Home equity is not counted as liquid savings. It counts toward terminal wealth net of selling costs and any mortgage balance, and can be sold on a planned date or as a backstop when savings run low. Its value and basis come from the home’s account, and with spending from the budget, its costs from the budget’s home lines; they end with a sale. The mortgage is its loan account, on Debts."
    >
      {!h && !ledgerHome ? (
        // The home is a fact the ledger holds (Q1, P15.11): with none there, the page says where it's entered.
        <p className="text-muted-foreground text-xs" data-testid="no-home">
          The ledger has no home. To plan with one you own, add it as an account with the Primary home role in{' '}
          <Link to="/setup/accounts" search={{ type: 'ASSET' }} className="text-brand underline underline-offset-2">
            Accounts and categories
          </Link>
          , with its value as the balance. A home you plan to buy is a house goal (
          <Link to="/goals" className="text-brand underline underline-offset-2">
            Goals
          </Link>
          ).
        </p>
      ) : (
        <SwitchField
          label="We own a home"
          tip={TIPS['home.owned']}
          checked={!!h}
          onChange={(v) =>
            updateScenario((d) => {
              // The ledger's home when there is one [P15.4]; otherwise a planned home with its own value.
              d.home = v
                ? PlanHome.parse(ledgerHome ? { ledgerAcctId: ledgerHome.acctId } : { value: 400_000 })
                : undefined
            })
          }
        />
      )}
      {h && (
        <>
          <FieldRow>
            <ValueAndBasis home={h} />
            <Field
              label="Appreciation (mean)"
              tip={TIPS['home.appreciation.mean']}
              type="percent"
              min={-0.1}
              max={0.2}
              value={h.appreciation.mean}
              onCommit={(v) =>
                updateScenario((d) => {
                  d.home!.appreciation.mean = v as number
                })
              }
            />
            <Field
              label="Appreciation (volatility)"
              tip={TIPS['home.appreciation.sd']}
              type="percent"
              min={0}
              max={0.5}
              value={h.appreciation.sd}
              onCommit={(v) =>
                updateScenario((d) => {
                  d.home!.appreciation.sd = v as number
                })
              }
            />
          </FieldRow>
          <h3 className="font-medium text-xs">Mortgage</h3>
          <MortgageSummary />
          <h3 className="font-medium text-xs">Annual costs (today’s $, rise with inflation; end when sold)</h3>
          <HomeCosts home={h} />
          <h3 className="font-medium text-xs">Sale</h3>
          <FieldRow>
            <SelectField
              label="Sale"
              tip={TIPS['home.sale.mode']}
              value={h.sale.mode}
              options={[
                { value: 'none' as const, label: 'Keep' },
                { value: 'planned' as const, label: 'Planned date' },
                { value: 'backstop' as const, label: 'Backstop (low savings)' },
              ]}
              onChange={(v) =>
                updateScenario((d) => {
                  d.home!.sale.mode = v
                })
              }
            />
            {h.sale.mode === 'planned' && (
              <Field
                label="Sale month"
                tip={TIPS['home.sale.date']}
                type="yearMonth"
                optional
                value={h.sale.date}
                onCommit={(v) =>
                  updateScenario((d) => {
                    d.home!.sale.date = v as string | undefined
                  })
                }
              />
            )}
            {h.sale.mode === 'backstop' && (
              <Field
                label="Sell when savings fall below (today's $)"
                tip={TIPS['home.sale.liquidFloor']}
                type="currency"
                min={0}
                value={h.sale.liquidFloor}
                onCommit={(v) =>
                  updateScenario((d) => {
                    d.home!.sale.liquidFloor = v as number
                  })
                }
              />
            )}
            <Field
              label="Selling costs"
              tip={TIPS['home.sale.sellingCostPct']}
              type="percent"
              min={0}
              max={0.2}
              value={h.sale.sellingCostPct}
              onCommit={(v) =>
                updateScenario((d) => {
                  d.home!.sale.sellingCostPct = v as number
                })
              }
            />
            <Field
              label="Replacement home cost (downsizing, today's $)"
              tip={TIPS['home.sale.replacementCost']}
              type="currency"
              min={0}
              value={h.sale.replacementCost}
              onCommit={(v) =>
                updateScenario((d) => {
                  d.home!.sale.replacementCost = v as number
                })
              }
            />
          </FieldRow>
          {h.sale.replacementCost > 0 && (
            <>
              <h3 className="font-medium text-xs">Replacement home (bought with cash, no mortgage)</h3>
              <FieldRow>
                {COSTS.map((c) => (
                  <Field
                    key={c.key}
                    label={`${c.label} reduction`}
                    tip={TIPS[`home.replacementCostCuts.${c.key}` as TipKey]}
                    type="percent"
                    min={0}
                    max={1}
                    value={h.replacementCostCuts[c.key]}
                    hint={`${money2(h.costs[c.key] * (1 - h.replacementCostCuts[c.key])).replace(/\.00$/, '')}/yr after the move`}
                    onCommit={(v) =>
                      updateScenario((d) => {
                        d.home!.replacementCostCuts[c.key] = v as number
                      })
                    }
                  />
                ))}
              </FieldRow>
            </>
          )}
        </>
      )}
    </Panel>
  )
}
