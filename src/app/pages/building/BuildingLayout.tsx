import { useEffect } from 'react'
import { ConsoleView } from '@/app/views/console/ConsoleView.tsx'
import { ResultsView } from '@/app/views/results/ResultsView.tsx'
import { SetupView } from '@/app/views/setup/SetupView.tsx'
import { useConsole } from '@/state/consoleStore.ts'
import { useUi } from '@/state/uiStore.ts'
import { RetiringLayout } from '../retiring/RetiringLayout.tsx'

// Building Years [FR-UI-19, FR-UI-21, D: OQ-UI-4]: the working years of the same simulation as Retiring Years. Its
// Console is the shared Console set to the working years; its Setup opens on work and saving; its Results are the
// year-by-year results. Scenario tabs show here too (FR-UI-25).

export const BuildingLayout = RetiringLayout

export function BuildingView({ view }: { view: 'console' | 'setup' | 'results' }) {
  const setPhase = useConsole((s) => s.set)
  const setSection = useUi((s) => s.setSetupSection)
  useEffect(() => {
    if (view === 'console') setPhase({ phase: 'working' })
    if (view === 'setup') setSection('work')
  }, [view, setPhase, setSection])
  switch (view) {
    case 'console':
      return <ConsoleView />
    case 'setup':
      return <SetupView />
    case 'results':
      return <ResultsView />
  }
}
