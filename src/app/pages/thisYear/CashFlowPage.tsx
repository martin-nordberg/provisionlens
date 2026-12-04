import { useMemo } from 'react'
import {
  CartesianGrid,
  Dot,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useBalances } from '@/app/budget/budgetData.ts'
import { toCents, toDollars } from '@/app/budget/budgetRows.ts'
import { useBudgetTracking } from '@/app/budget/budgetTracking.ts'
import { AXIS, centsTick, ReportChart, roleColors } from '@/app/components/charts/reportCharts.tsx'
import { Field } from '@/app/components/fields.tsx'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { runCommand, useAccounts, useCategories, useEditable } from '@/app/ledger/ledgerData.ts'
import { Checkbox } from '@/components/ui/checkbox'
import { projectCash } from '@/engine/budget/cashflow.ts'
import { earmarkBalances } from '@/engine/budget/sinking.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import { formatCents } from '@/lib/format.ts'
import { ThisYearFrame } from './ThisYearFrame.tsx'

// This Year › Cash flow [FR-BUD-19, FR-BUD-21, RPT-BUD-3]: the projected month-end balance of the chosen cash accounts,
// from today's ledger balances plus the budget still to come, against a floor; a month below it is flagged here (no
// notifications: there's no server, D: OQ-BUD-15). Earmarks are set-aside money inside the cash, so the balance after
// them is shown too [D: OQ-BUD-9]. The chosen accounts and the floor are kept with the budget.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function ThisYearCashFlowPage() {
  return (
    <ThisYearFrame
      title="Cash flow"
      description="Your cash at each month’s end for the rest of the year, against your floor."
    >
      {(budget, lines) => <CashFlow budget={budget} lines={lines} />}
    </ThisYearFrame>
  )
}

function CashFlow({ budget, lines }: { budget: Budget; lines: readonly BudgetLine[] }) {
  const accounts = useAccounts()
  const categories = useCategories()
  const editable = useEditable() && budget.status !== 'closed'
  const t = useBudgetTracking(budget, lines)
  const balances = useBalances(t.today)
  const cashAccounts = accounts.filter((a) => roleCatalog[a.role as RoleId]?.engine.accountType === 'cash')
  const chosenKey = (
    budget.cashAcctIds ?? cashAccounts.filter((a) => a.role === 'checking').map((a) => a.id as string)
  ).join()
  const chosen = useMemo(() => new Set(chosenKey ? chosenKey.split(',') : []), [chosenKey])
  const floor = budget.cashFloor ?? 0
  const save = (patch: { cashAcctIds?: string[]; cashFloor?: number }) =>
    void runCommand('budgets', 'patchBudget', { id: budget.id, ...patch } as never)

  const { months, start, earmarked } = useMemo(() => {
    const typeOf = new Map<string, AcctTypeStr>([
      ...accounts.map((a) => [a.id as string, a.acctType] as const),
      ...categories.map((c) => [c.id as string, c.acctType] as const),
    ])
    const start = [...chosen].reduce((s, id) => s + (balances.get(id) ?? 0), 0)
    const months = projectCash(start, t.occurrences, (k) => typeOf.get(k), chosen, t.today, floor)
    // Earmarks set aside so far stay set aside: the share keeps coming in as budgeted spending goes out.
    const through = Number(t.today.slice(5, 7))
    const earmarked = t.lines
      .filter((l) => l.earmark && l.pattern.kind === 'irregular')
      .reduce((s, l) => {
        const e = earmarkBalances(t.expanded.byLine.get(l.id) ?? [], t.actuals.byLine.get(l.id) ?? [], through)
        return s + Math.max(0, e.at(-1)?.balance ?? 0)
      }, 0)
    return { months, start, earmarked }
  }, [t, accounts, categories, balances, floor, chosen])

  const data = months.map((m) => ({
    label: MONTHS[m.month - 1]!,
    balance: m.balance,
    free: m.balance - earmarked,
    low: m.low,
  }))
  const low = months.filter((m) => m.low).map((m) => MONTHS[m.month - 1])
  return (
    <ReportTemplate
      label="Cash flow"
      printTitle={`Cash flow ${t.year}`}
      filters={
        <div className="flex flex-wrap items-end gap-4">
          <fieldset className="flex flex-wrap items-center gap-3 text-xs">
            <legend className="sr-only">Cash accounts</legend>
            {cashAccounts.map((a) => (
              <span key={a.id} className="flex items-center gap-1">
                <Checkbox
                  id={`cash-${a.id}`}
                  aria-label={a.name}
                  checked={chosen.has(a.id)}
                  disabled={!editable}
                  onCheckedChange={(on) =>
                    save({
                      cashAcctIds: cashAccounts
                        .filter((x) => (x.id === a.id ? on === true : chosen.has(x.id)))
                        .map((x) => x.id as string),
                    })
                  }
                />
                <TipLabel htmlFor={`cash-${a.id}`} tip="Count this account's balance in the cash projection.">
                  {a.name}
                </TipLabel>
              </span>
            ))}
            {cashAccounts.length === 0 && (
              <span className="text-muted-foreground">
                No account has a cash role (checking, savings, money market) yet.
              </span>
            )}
          </fieldset>
          <Field
            label="Floor"
            tip="The least you want in these accounts at any month's end. A month projected below it is flagged."
            type="currency"
            value={toDollars(floor)}
            min={0}
            onCommit={(v) => editable && save({ cashFloor: toCents(v as number) })}
            className="w-32"
          />
        </div>
      }
      chart={
        <ReportChart
          title="Projected month-end cash"
          legend={[
            { label: 'Cash', color: roleColors.assets },
            ...(earmarked > 0 ? [{ label: 'After earmarks', color: roleColors.net, dashed: true }] : []),
            { label: 'Floor', color: 'var(--destructive)', dashed: true },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} />
              <ReferenceLine y={floor} stroke="var(--destructive)" strokeDasharray="4 3" />
              <Line
                dataKey="balance"
                name="Cash"
                stroke={roleColors.assets}
                strokeWidth={2}
                isAnimationActive={false}
                dot={(p: { cx?: number; cy?: number; payload?: { low: boolean }; index?: number }) => (
                  <Dot
                    key={p.index}
                    cx={p.cx}
                    cy={p.cy}
                    r={p.payload?.low ? 5 : 3}
                    fill={p.payload?.low ? 'var(--destructive)' : roleColors.assets}
                  />
                )}
              />
              {earmarked > 0 && (
                <Line
                  dataKey="free"
                  name="After earmarks"
                  stroke={roleColors.net}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <div className="grid max-w-2xl gap-2">
          <p role="status" className="text-sm">
            Today: {formatCents(start)} in {chosen.size} account{chosen.size === 1 ? '' : 's'}.{' '}
            {low.length > 0 ? (
              <span data-testid="cash-low" className="text-destructive">
                Projected below the floor in {low.join(', ')}.
              </span>
            ) : (
              <span className="text-muted-foreground">Every month stays above the floor.</span>
            )}
          </p>
          <DataTable
            caption={`Projected month-end cash ${t.year}`}
            columns={['Month', 'Cash', ...(earmarked > 0 ? ['After earmarks'] : []), 'Floor']}
            rows={data.map((d) => ({
              key: d.label,
              testId: 'cash-month',
              cells: [
                d.label,
                formatCents(d.balance),
                ...(earmarked > 0 ? [formatCents(d.free)] : []),
                d.low ? (
                  <span key="f" className="text-destructive">
                    Below the floor
                  </span>
                ) : (
                  ''
                ),
              ],
            }))}
          />
        </div>
      }
    />
  )
}
