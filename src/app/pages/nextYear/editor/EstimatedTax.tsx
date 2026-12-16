import { useMemo } from 'react'
import type { BudgetView } from '@/app/budget/budgetData.ts'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { useAccounts } from '@/app/ledger/ledgerData.ts'
import { varianceClass } from '@/app/theme/tokens.ts'
import { estimateBudgetTax, type TaxHousehold } from '@/engine/budget/estimatedTax.ts'
import { safeHarbor } from '@/engine/building/selfEmployment.ts'
import { taxBirthYear } from '@/engine/core/dates.ts'
import { centsToDollars, dollarsToCents } from '@/engine/money/index.ts'
import { isSupportedState } from '@/engine/tax/state/index.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import { formatCents } from '@/lib/format.ts'
import { useDocument } from '@/state/documentStore.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'

// The estimated tax for the budget year [FR-BUD-25, FR-TAX-12, D: OQ-BUD-12]: the tax lines in the budget are yours,
// usually from pay stubs; beside them, the tax engine's estimate from the budget's income and deductions, and the
// likely refund or amount owed. The household (filing status, ages, state, children) comes from the file's plan.

export function EstimatedTax({ budget, view }: { budget: Budget; view: BudgetView }) {
  const accounts = useAccounts()
  const plan = useDocument((s) => s.file)
  const est = useMemo(() => {
    const h = plan?.household
    const year = budget.year
    const children = (h?.dependents ?? []).filter(
      (d) => d.qualifying && year - Number(d.birthDate.slice(0, 4)) < 17,
    ).length
    const others = (h?.dependents ?? []).filter((d) => d.qualifying).length - children
    const hh: TaxHousehold = {
      status: h?.people.person2 ? 'mfj' : (h?.dependents.length ?? 0) > 0 ? 'hoh' : 'single',
      birthYears: [h?.people.person1.birthDate, h?.people.person2?.birthDate].flatMap((d) =>
        d ? [taxBirthYear(d)] : [],
      ),
      ...(h && isSupportedState(h.state) ? { state: h.state } : {}),
      ...(children + others > 0 ? { dependents: { children, others } } : {}),
    }
    const byId = new Map(accounts.map((a) => [a.id as string, a]))
    return estimateBudgetTax(
      year,
      view.expanded.occurrences,
      (id) => byId.get(id)?.role,
      (id) => ((byId.get(id)?.roleAttrs as { owner?: string } | undefined)?.owner === 'person2' ? 1 : 0),
      hh,
      plan?.scenarios[0]?.assumptions.inflation.mean ?? 0.025,
    )
  }, [budget.year, view, accounts, plan])

  // The safe harbor needs last year's federal tax: its withholding and estimated payments from the ledger.
  const lastYear = useMemo(
    () => [{ start: `${budget.year - 1}-01-01`, end: `${budget.year - 1}-12-31` }],
    [budget.year],
  )
  const totals = useStoreQuery(getStoreClient(), 'reports', 'rangeTotals', lastYear).data
  const harbor = useMemo(() => {
    const byId = new Map(accounts.map((a) => [a.id as string, a]))
    let prior = 0
    for (const t of totals ?? []) {
      const role = byId.get(t.acctId)?.role as RoleId | undefined
      const meaning = role ? roleCatalog[role]?.tax : undefined
      if (meaning === 'withheld-federal' || meaning === 'estimated-federal') prior += t.debit - t.credit
    }
    if (prior <= 0) return null
    const withheld = view.expanded.occurrences
      .filter((o) => o.acctId && roleCatalog[byId.get(o.acctId)?.role as RoleId]?.tax === 'withheld-federal')
      .reduce((s, o) => s + o.amount, 0)
    // Last year's AGI isn't known here; this year's estimate stands in for the 110% test.
    const r = safeHarbor({
      priorTax: centsToDollars(prior),
      priorAgi: est.agi,
      currentTax: centsToDollars(est.federalIncomeTax),
      withholding: centsToDollars(withheld),
      status: 'single',
    })
    return r.needed
      ? { perQuarter: dollarsToCents(r.perQuarter), prior, share: est.agi > 150_000 ? '110%' : '100%' }
      : null
  }, [totals, accounts, view, est])

  const row = (label: string, paid: number, estimated: number, balance: number, testId: string) => ({
    key: label,
    testId,
    cells: [
      label,
      formatCents(paid),
      formatCents(estimated),
      <span key="b" className={varianceClass(balance === 0 ? null : balance > 0)}>
        {balance >= 0 ? `Refund ${formatCents(balance)}` : `Owe ${formatCents(-balance)}`}
      </span>,
    ],
  })
  if (est.federalIncomeTax === 0 && est.payrollTax === 0 && est.federalPaid === 0) return null
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">
        Estimated tax for {budget.year}:{' '}
        <span
          data-testid="tax-summary"
          className={varianceClass(
            est.federalBalance + est.stateBalance === 0 ? null : est.federalBalance + est.stateBalance > 0,
          )}
        >
          {est.federalBalance + est.stateBalance >= 0
            ? `likely refund of ${formatCents(est.federalBalance + est.stateBalance)}`
            : `likely ${formatCents(-(est.federalBalance + est.stateBalance))} owed`}
        </span>
      </summary>
      <div className="mt-2 grid max-w-2xl gap-1">
        {!plan && (
          <p className="text-muted-foreground">
            Without a plan in this file, the estimate assumes a single filer with no state income tax. Set up the
            household (Setup › Family) for a better one.
          </p>
        )}
        {harbor && (
          <p data-testid="safe-harbor">
            Estimated payments to avoid an underpayment penalty: {formatCents(harbor.perQuarter)} a quarter, the lesser
            of 90% of this year’s estimate and {harbor.share} of last year’s federal tax ({formatCents(harbor.prior)}),
            less withholding.
          </p>
        )}
        <DataTable
          caption={`Estimated tax for ${budget.year}`}
          columns={['Tax', 'In the budget', 'Estimated', 'Likely']}
          rows={[
            row('Federal income tax', est.federalPaid, est.federalIncomeTax, est.federalBalance, 'tax-federal'),
            row('State income tax', est.statePaid, est.stateIncomeTax, est.stateBalance, 'tax-state'),
            row('Social Security and Medicare', est.payrollPaid, est.payrollTax, est.payrollBalance, 'tax-payroll'),
          ]}
        />
      </div>
    </details>
  )
}
