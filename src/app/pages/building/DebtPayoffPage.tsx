import { parseYM } from '@/engine/core/dates.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useEffectiveFile } from '@/state/scenario.ts'
import { PageHeader } from '../PageHeader.tsx'
import { DebtPayoffReport, MortgagePaydownReport } from './DebtReports.tsx'

// Building Years › Debt payoff [FR-UI-19, RPT-BLD-4, RPT-BLD-5]: every debt under the plan's payoff strategy, the
// strategies compared, and the mortgage's amortization with its extra principal.

export function DebtPayoffPage() {
  // The plan as it runs: debts and the mortgage come from loan accounts [P15.3].
  const file = useEffectiveFile()
  const id = useDocument((st) => st.activeScenarioId)
  const s = file?.scenarios.find((x) => x.id === id) ?? file?.scenarios[0]
  if (!s || !file) return null
  const baseYM = parseYM(file.household.baseDate)
  const ret = s.accounts.find((a) => a.type === 'taxable')
  const investReturn = ret && ret.type === 'taxable' ? (ret.return.mean ?? 0.06) : 0.06
  return (
    <div className="grid max-w-5xl gap-4 p-4">
      <PageHeader
        title="Debt payoff"
        description="Debts other than the mortgage under the plan’s payoff strategy (Setup › Debts), and the mortgage’s schedule."
      />
      <section aria-label="Debts" className="grid gap-2 rounded-lg border p-3">
        <h2 className="font-semibold text-sm">Debts</h2>
        <DebtPayoffReport scenario={s} baseYM={baseYM} settings={{ debts: [], includeMortgage: false }} />
      </section>
      <section aria-label="Mortgage" className="grid gap-2 rounded-lg border p-3">
        <h2 className="font-semibold text-sm">Mortgage</h2>
        <MortgagePaydownReport scenario={s} baseYM={baseYM} investReturn={investReturn} />
      </section>
    </div>
  )
}
