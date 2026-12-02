import { Link, Outlet } from '@tanstack/react-router'
import { useEffect } from 'react'
import { EmptyState } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useFileCommands } from '@/app/files/useFileCommands.ts'
import { ScenarioTabs } from '@/app/shell/ScenarioTabs.tsx'
import { CompareView } from '@/app/views/compare/CompareView.tsx'
import { ConsoleView } from '@/app/views/console/ConsoleView.tsx'
import { ResultsView } from '@/app/views/results/ResultsView.tsx'
import { SetupView } from '@/app/views/setup/SetupView.tsx'
import { Button } from '@/components/ui/button'
import { useConsole } from '@/state/consoleStore.ts'
import { useDocument } from '@/state/documentStore.ts'

// Retiring Years [FR-UI-19, FR-UI-21]: ssmodel's Console, Setup, Results and Compare, with the scenario tabs (only
// on scenario pages, FR-UI-25). They edit the open .plens file's plan [FR-STO-8], or a household YAML file opened
// from the File menu (for fixtures and examples, FR-STO-9).

export function RetiringLayout() {
  const hasFile = useDocument((s) => s.file !== null)
  return (
    <div className="flex h-full min-h-0 flex-col">
      {hasFile && <ScenarioTabs />}
      <div className="min-h-0 flex-1 overflow-auto">{hasFile ? <Outlet /> : <NoHousehold />}</div>
    </div>
  )
}

export function RetiringView({ view }: { view: 'console' | 'setup' | 'results' | 'compare' }) {
  // The shared Console opens on retirement here (on the working years in Building Years) [D: OQ-UI-4].
  const set = useConsole((s) => s.set)
  useEffect(() => {
    if (view === 'console') set({ phase: 'retirement' })
  }, [view, set])
  switch (view) {
    case 'console':
      return <ConsoleView />
    case 'setup':
      return <SetupView />
    case 'results':
      return <ResultsView />
    case 'compare':
      return <CompareView />
  }
}

function NoHousehold() {
  const cmd = useFileCommands()
  const plens = usePlensFile((s) => s.file !== null)
  if (plens)
    return (
      <div className="p-4">
        <EmptyState
          title="No plan yet"
          why="The plan holds your household, work and retirement dates, goals and assumptions. A few questions set it up; your budget supplies the spending."
          actions={
            <Button asChild size="sm">
              <Link to="/onboarding">Set up your household</Link>
            </Button>
          }
        />
      </div>
    )
  return (
    <div className="mx-auto mt-24 flex max-w-md flex-col items-center gap-4 text-center">
      <p className="text-muted-foreground">
        Plan retirement: when to claim Social Security, how to draw on savings, and the taxes and Medicare costs along
        the way. Open your ProvisionLens file, or a household YAML file.
      </p>
      <div className="flex gap-2">
        <Button onClick={cmd.newHousehold}>New household…</Button>
        <Button variant="outline" onClick={() => void cmd.open()}>
          Open…
        </Button>
      </div>
    </div>
  )
}
