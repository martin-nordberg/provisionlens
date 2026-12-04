import { Outlet } from '@tanstack/react-router'
import { useEffect } from 'react'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { NoFilePage } from '@/app/pages/home/NoPlensFile.tsx'
import { NoHousehold } from '@/app/pages/setup/PlanItems.tsx'
import { ScenarioTabs } from '@/app/shell/ScenarioTabs.tsx'
import { CompareView } from '@/app/views/compare/CompareView.tsx'
import { ConsoleView } from '@/app/views/console/ConsoleView.tsx'
import { ResultsView } from '@/app/views/results/ResultsView.tsx'
import { useConsole } from '@/state/consoleStore.ts'
import { useDocument } from '@/state/documentStore.ts'

// Retiring Years [FR-UI-19, FR-UI-21]: ssmodel's Console, Results and Compare (its Setup is in the Setup tab), with the scenario tabs (only
// on scenario pages, FR-UI-25). They edit the open .plens file's plan [FR-STO-8].

export function RetiringLayout() {
  const hasFile = useDocument((s) => s.file !== null)
  const hasPlens = usePlensFile((s) => s.file !== null)
  if (!hasPlens) return <NoFilePage />
  return (
    <div className="flex h-full min-h-0 flex-col">
      {hasFile && <ScenarioTabs />}
      <div className="min-h-0 flex-1 overflow-auto">
        {hasFile ? (
          <Outlet />
        ) : (
          <div className="p-4">
            <NoHousehold />
          </div>
        )}
      </div>
    </div>
  )
}

export function RetiringView({ view }: { view: 'console' | 'results' | 'compare' }) {
  // The shared Console opens on retirement here (on the working years in Building Years) [D: OQ-UI-4].
  const set = useConsole((s) => s.set)
  useEffect(() => {
    if (view === 'console') set({ phase: 'retirement' })
  }, [view, set])
  switch (view) {
    case 'console':
      return <ConsoleView />
    case 'results':
      return <ResultsView phase="retirement" />
    case 'compare':
      return <CompareView />
  }
}
