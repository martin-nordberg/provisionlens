import { Link } from '@tanstack/react-router'
import { Field, FieldRow, Panel } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { LedgerValue } from '@/app/components/LedgerValue.tsx'
import { TIPS } from '@/app/tips.ts'
import { groupLabel } from '@/engine/budget/toPlan.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import {
  SpendingChange,
  type SpendingChangeT,
  SpendingGroup,
  type SpendingGroupT,
  SpendingOverrideGroup,
  type SpendingOverrideGroupT,
} from '@/schema/model.ts'
import { useLedgerFacts } from '@/state/ledgerFacts.ts'
import { updateScenario, useActiveScenario, useBudgetPlanFor, useFile } from '@/state/scenario.ts'
import { includedColumn, isExcluded } from './includedColumn.ts'

// Spending [P15.10, U5, Q11, Q19, Q20, FR-BUD-23, FR-UI-19]: the budget's planning groups for years 1 and 2, carried
// forward by each group's indexing, with the scenario's own amount for a group where it sets one (an override, shown
// like every value the ledger holds) and its dated spending changes on a timeline. The groups the plan models itself
// are listed with why. Without a budget, it points to Next Year's budget.

const groupHelp: Record<SpendingOverrideGroupT, string> = {
  essential:
    'Living costs you would pay in any case. Scaled by the Spending on needs lever and, after the first death, the survivor fraction.',
  discretionary:
    'Spending you could trim: travel, gifts, hobbies. Scaled by the Spending on wants lever and the survivor fraction.',
  housing:
    'Rent and the housing costs the home model doesn’t carry. Scaled by the needs lever, not the survivor fraction.',
  giving: 'Gifts and charity; charitable giving counts if itemizing beats the standard deduction.',
  other: 'Spending on accounts without a planning group of their own. Scaled by the needs lever.',
  'debt-interest': 'Interest the plan’s debts don’t carry: a mortgage’s while the scenario has no home.',
}

const indexingOptions = [
  { value: 'default', label: 'Its target’s' },
  { value: 'inflation', label: 'Inflation' },
  { value: 'none', label: 'None (nominal)' },
  { value: 'medical', label: 'Medical inflation' },
  { value: 'fixed', label: 'Fixed rate' },
]

const targetOf = (c: SpendingChangeT) => (c.ledgerAcctId ? `a:${c.ledgerAcctId}` : `g:${c.group}`)

/** A change without the settings only an amount has, once it's a percent. */
function asPercent(c: SpendingChangeT, percent: number): SpendingChangeT {
  const { annual: _, indexing: _i, perPerson: _p, deductible: _d, ...rest } = c
  return { ...rest, percent }
}

function asAmount(c: SpendingChangeT, annual: number): SpendingChangeT {
  const { percent: _, ...rest } = c
  return { ...rest, annual }
}

function changeColumns(targets: { value: string; label: string }[]): GridColumn<SpendingChangeT>[] {
  return [
    {
      id: 'label',
      header: 'Change',
      tip: TIPS['spendingChanges.label'],
      type: 'text',
      width: 150,
      get: (r) => r.label,
      set: (r, v) => ({ ...r, label: v as string }),
    },
    {
      id: 'target',
      header: 'Applies to',
      tip: TIPS['spendingChanges.target'],
      type: 'select',
      width: 160,
      options: targets,
      get: targetOf,
      set: (r, v) => {
        const value = String(v)
        const id = value.slice(2)
        const { group: _g, ledgerAcctId: _a, ...rest } = r
        return value.startsWith('a:') ? { ...rest, ledgerAcctId: id } : { ...rest, group: id as SpendingGroupT }
      },
    },
    {
      id: 'kind',
      header: 'Kind',
      tip: TIPS['spendingChanges.kind'],
      type: 'select',
      width: 100,
      options: [
        { value: 'amount', label: 'Amount' },
        { value: 'percent', label: 'Percent' },
      ],
      get: (r) => (r.percent !== undefined ? 'percent' : 'amount'),
      set: (r, v) => (v === 'percent' ? asPercent(r, r.percent ?? -0.1) : asAmount(r, r.annual ?? 0)),
    },
    {
      id: 'annual',
      header: 'A year (base-date $)',
      tip: TIPS['spendingChanges.annual'],
      type: 'currency',
      width: 130,
      optional: true,
      get: (r) => r.annual,
      set: (r, v) => (r.percent !== undefined || typeof v !== 'number' ? r : { ...r, annual: v }),
    },
    {
      id: 'percent',
      header: 'Percent',
      tip: TIPS['spendingChanges.percent'],
      type: 'percent',
      width: 90,
      optional: true,
      min: -1,
      max: 10,
      get: (r) => r.percent,
      set: (r, v) => (r.percent === undefined || typeof v !== 'number' ? r : { ...r, percent: v }),
    },
    {
      id: 'start',
      header: 'Start',
      tip: TIPS['spendingChanges.start'],
      type: 'yearMonth',
      width: 90,
      get: (r) => r.start,
      set: (r, v) => ({ ...r, start: v as string }),
    },
    {
      id: 'end',
      header: 'End',
      tip: TIPS['spendingChanges.end'],
      type: 'yearMonth',
      width: 90,
      optional: true,
      get: (r) => r.end,
      set: (r, v) => {
        const { end: _, ...rest } = r
        return v ? { ...rest, end: v as string } : rest
      },
    },
    {
      id: 'indexing',
      header: 'Indexing',
      tip: TIPS['spendingChanges.indexing'],
      type: 'select',
      width: 130,
      options: indexingOptions,
      get: (r) => (r.indexing === undefined ? 'default' : typeof r.indexing === 'number' ? 'fixed' : r.indexing),
      set: (r, v) => {
        if (r.percent !== undefined) return r
        const { indexing: _, ...rest } = r
        if (v === 'default') return rest
        return {
          ...rest,
          indexing: v === 'fixed' ? (typeof r.indexing === 'number' ? r.indexing : 0.03) : (v as 'inflation'),
        }
      },
    },
    {
      id: 'rate',
      header: 'Fixed rate',
      tip: TIPS['spendingChanges.rate'],
      type: 'percent',
      width: 80,
      optional: true,
      get: (r) => (typeof r.indexing === 'number' ? r.indexing : undefined),
      set: (r, v) => (typeof r.indexing === 'number' && typeof v === 'number' ? { ...r, indexing: v } : r),
    },
    includedColumn(TIPS['spendingChanges.included']),
  ]
}

export function ExpensesPanel() {
  const s = useActiveScenario()
  const file = useFile()
  const plan = useBudgetPlanFor(s)
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  if (!s || !file) return null
  const year = Number(file.household.baseDate.slice(0, 4))
  const override = s.expenses.override ?? {}
  const changes = s.spendingChanges ?? []
  const budget = facts?.budget ?? null
  const groups = SpendingOverrideGroup.options.filter(
    (g) =>
      SpendingGroup.options.includes(g as SpendingGroupT) ||
      plan?.baseByGroup[g] !== undefined ||
      override[g] !== undefined,
  )
  // Expense accounts a change can target: those whose spending the plan takes (a changeable group, or none).
  const accounts = (facts?.accounts ?? [])
    .filter((a) => a.acctType === 'EXPENSE')
    .filter((a) => {
      const g = a.role ? roleCatalog[a.role as RoleId]?.planningGroup : undefined
      return g === undefined || SpendingGroup.options.includes(g as SpendingGroupT)
    })
    .map((a) => ({ value: `a:${a.id}`, label: a.name ?? String(a.id) }))
  const targets = [
    ...SpendingGroup.options.map((g) => ({ value: `g:${g}`, label: groupLabel[g] })),
    ...accounts,
    // A change on an account the ledger no longer has keeps its row.
    ...changes
      .filter((c) => c.ledgerAcctId && !accounts.some((a) => a.value === `a:${c.ledgerAcctId}`))
      .map((c) => ({ value: `a:${c.ledgerAcctId}`, label: `${c.ledgerAcctId} (not in the ledger)` })),
  ]
  const labelOf = (c: SpendingChangeT) => targets.find((t) => t.value === targetOf(c))?.label ?? ''
  const ignored = new Map((plan?.ignoredChanges ?? []).map((i) => [i.index, i.reason]))
  // Lines the budget has that the plan models itself, by why (taxes and healthcare are always listed).
  const excludedReasons = [...new Set((plan?.excluded ?? []).map((e) => e.reason))].filter(
    (r) => !/taxes itself|healthcare settings/.test(r),
  )
  const newRow = (): SpendingChangeT =>
    SpendingChange.parse({ label: 'New change', group: 'essential', annual: 0, start: file.household.baseDate })
  return (
    <Panel
      title="Spending"
      description="The plan’s spending is the budget’s, by planning group: next year’s budget is year 1 and the year after’s draft year 2, and later years grow by each group’s indexing. Life changes are dated spending changes below. A one-time cost, like a car or a new roof, is a goal (Goals)."
    >
      <FieldRow>
        <Field
          leverPath="expenses.survivorFraction"
          label="Survivor spending fraction"
          tip={TIPS['expenses.survivorFraction']}
          type="percent"
          min={0}
          max={1}
          value={s.expenses.survivorFraction}
          onCommit={(v) =>
            updateScenario((d) => {
              d.expenses.survivorFraction = v as number
            })
          }
        />
        <Field
          leverPath="expenses.bequestTarget"
          label="Bequest target (real, after tax)"
          tip={TIPS['expenses.bequestTarget']}
          type="currency"
          min={0}
          value={s.expenses.bequestTarget}
          onCommit={(v) =>
            updateScenario((d) => {
              d.expenses.bequestTarget = v as number
            })
          }
        />
      </FieldRow>
      {facts && !budget && (
        <p className="text-destructive text-xs" role="status" data-testid="no-budget">
          There’s no budget for {year}, the plan’s first year, so the plan’s spending is only the amounts and changes
          below.{' '}
          <Link to="/next-year" className="text-brand underline underline-offset-2">
            Start next year’s budget
          </Link>
          .
        </p>
      )}
      <section aria-label="Spending by group" data-testid="spending-groups" className="grid gap-2">
        <h3 className="font-medium text-xs">By planning group, a year in {year}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g} data-group={g}>
              <LedgerValue
                label={groupLabel[g]}
                tip={groupHelp[g]}
                type="currency"
                min={0}
                ledgerValue={budget ? round2(plan?.baseByGroup[g] ?? 0) : undefined}
                source={
                  <Link to="/next-year" className="text-brand underline underline-offset-2">
                    the {year} budget
                  </Link>
                }
                override={override[g]}
                onOverride={(v) =>
                  updateScenario(
                    (d) => {
                      const o = { ...(d.expenses.override ?? {}) }
                      if (v === undefined) delete o[g]
                      else o[g] = v
                      d.expenses.override = Object.keys(o).length > 0 ? o : undefined
                    },
                    v === undefined
                      ? `Use the budget’s ${groupLabel[g].toLowerCase()}`
                      : `Set ${groupLabel[g].toLowerCase()}`,
                  )
                }
              />
            </div>
          ))}
        </div>
      </section>
      <section aria-label="Modeled elsewhere" data-testid="spending-excluded" className="grid gap-1 text-xs">
        <h3 className="font-medium">Modeled elsewhere</h3>
        <ul className="list-disc pl-5 text-muted-foreground">
          <li>Taxes: the plan computes income and payroll taxes itself.</li>
          <li>
            Healthcare: premiums and out-of-pocket costs come from the plan’s settings (
            <Link to="/setup/health-care" className="text-brand underline underline-offset-2">
              Health care
            </Link>
            ).
          </li>
          {excludedReasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </section>
      <section aria-label="Spending changes" className="grid gap-2">
        <h3 className="font-medium text-xs">Spending changes</h3>
        <p className="text-muted-foreground text-xs">
          Dated changes to a group or one budget account, in today’s dollars: “childcare ends in 2031” (−100% on the
          childcare account), “wants −20% at 75”, “needs +$6,000 when we retire”. They apply in order of start; a
          percent scales its target’s spending at that point, earlier changes included.
        </p>
        <DataGrid
          label="Spending changes"
          rows={changes}
          columns={changeColumns(targets)}
          dimRow={(r) => isExcluded(r) || ignored.has(changes.indexOf(r))}
          newRow={newRow}
          validateRow={(r) => {
            const reason = ignored.get(changes.indexOf(r))
            const ok = SpendingChange.safeParse(r)
            return {
              ...(reason ? { target: `Left out: ${reason}` } : {}),
              ...(ok.success ? {} : { label: ok.error.issues[0]?.message ?? 'Not valid.' }),
            }
          }}
          onChange={(rows) =>
            updateScenario((d) => {
              d.spendingChanges = rows.length > 0 ? rows : undefined
            })
          }
        />
        <Timeline changes={changes} ignored={ignored} from={year} labelOf={labelOf} />
      </section>
    </Panel>
  )
}

/** The changes on a timeline of years: a bar from each one's start to its end (or the last year shown). */
function Timeline({
  changes,
  ignored,
  from,
  labelOf,
}: {
  changes: readonly SpendingChangeT[]
  ignored: ReadonlyMap<number, string>
  from: number
  labelOf: (c: SpendingChangeT) => string
}) {
  const shown = changes.map((c, i) => ({ c, i })).filter(({ c, i }) => c.included && !ignored.has(i))
  if (shown.length === 0) return null
  const yearOf = (ym: string) => Number(ym.slice(0, 4)) + (Number(ym.slice(5, 7)) - 1) / 12
  const last = Math.max(from + 30, ...shown.map(({ c }) => Math.ceil(yearOf(c.end ?? c.start)) + 5))
  const span = last - from
  const pct = (y: number) => Math.min(100, Math.max(0, ((y - from) / span) * 100))
  const ticks = Array.from({ length: Math.floor(span / 10) + 1 }, (_, k) => from + k * 10)
  return (
    <figure aria-label="Spending changes over time" data-testid="spending-timeline" className="grid gap-1 text-xs">
      <div className="relative h-4 text-muted-foreground">
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: `${pct(t)}%` }}>
            {t}
          </span>
        ))}
      </div>
      {shown.map(({ c, i }) => {
        const start = pct(yearOf(c.start))
        const end = pct(c.end ? yearOf(c.end) + 1 / 12 : last)
        const amount =
          c.percent !== undefined
            ? `${c.percent > 0 ? '+' : ''}${Math.round(c.percent * 100)}%`
            : `${(c.annual ?? 0) >= 0 ? '+' : '−'}$${Math.abs(c.annual ?? 0).toLocaleString('en-US')} a year`
        const up = (c.annual ?? c.percent ?? 0) >= 0
        const text = `${c.label || labelOf(c)} (${labelOf(c)}, ${amount})`
        return (
          <div key={i} className="relative h-5" data-change={i}>
            <div
              className={`absolute top-0.5 h-4 rounded-sm ${up ? 'bg-amber-500/30' : 'bg-emerald-500/30'}`}
              style={{ left: `${start}%`, width: `${Math.max(0.5, end - start)}%` }}
              title={`${text} from ${c.start}${c.end ? ` to ${c.end}` : ''}`}
            />
            <span className="absolute top-0.5 truncate px-1" style={{ left: `${start}%` }}>
              {text}
            </span>
          </div>
        )
      })}
    </figure>
  )
}

const round2 = (n: number) => Math.round(n * 100) / 100
