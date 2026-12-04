import { useEffect } from 'react'
import { ConsoleView } from '@/app/views/console/ConsoleView.tsx'
import { NoWorkingYears } from '@/app/views/console/NoWorkingYears.tsx'
import { hasWorkingYears } from '@/app/views/console/phase.ts'
import { ResultsView } from '@/app/views/results/ResultsView.tsx'
import { useConsole } from '@/state/consoleStore.ts'
import { useEffectivePrepared } from '@/state/scenario.ts'
import { RetiringLayout } from '../retiring/RetiringLayout.tsx'

// Building Years [FR-UI-19, FR-UI-21, D: OQ-UI-4]: the working years of the same simulation as Retiring Years. Its
// Console is the shared Console set to the working years; its Results are the year-by-year results. Its facts (work,
// saving, debts) are in the Setup tab. Scenario tabs show here too (FR-UI-25).

export const BuildingLayout = RetiringLayout

export function BuildingView({ view }: { view: 'console' | 'results' }) {
  const setPhase = useConsole((s) => s.set)
  const prep = useEffectivePrepared()
  useEffect(() => {
    if (view === 'console') setPhase({ phase: 'working' })
  }, [view, setPhase])
  switch (view) {
    case 'console':
      // Without working years the Console would only repeat Retiring Years' [D: OQ-UI-16].
      return prep && !hasWorkingYears(prep) ? <NoWorkingYears page="Console" /> : <ConsoleView />
    case 'results':
      return <ResultsView phase="working" />
  }
}
