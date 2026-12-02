import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import { CircleHelp } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { HelpPanel, togglePageHelp } from '@/app/components/help/HelpPanel.tsx'
import { PlanImportDialog } from '@/app/files/importYaml.tsx'
import { PlensDialogs } from '@/app/files/PlensDialogs.tsx'
import { usePlanSync } from '@/app/files/planSync.ts'
import { flushPlens, hasUnsavedPlens, openPlensHandle, savePlensCopy, usePlensFile } from '@/app/files/plensFile.ts'
import { useFileCommands } from '@/app/files/useFileCommands.ts'
import { useLaunchQueue } from '@/app/pwa/useLaunchQueue.ts'
import { usePwa } from '@/app/pwa/usePwa.ts'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useDocument } from '@/state/documentStore.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { useUi } from '@/state/uiStore.ts'
import { CommandPalette } from './CommandPalette.tsx'
import { FileMenu } from './FileMenu.tsx'
import { FirstRun } from './FirstRun.tsx'
import { NewHouseholdDialog } from './NewHouseholdDialog.tsx'
import { SectionTabs } from './SectionTabs.tsx'
import { SettingsMenu } from './SettingsMenu.tsx'
import { StatusBar } from './StatusBar.tsx'
import { useDisplaySettings } from './useDisplaySettings.ts'
import { useShortcuts } from './useShortcuts.ts'

// The app shell [FR-UI-20]: a toolbar (file commands, section tabs, the command palette, settings and help), the
// page, and the status bar.

export function AppShell() {
  usePlanSync()
  useShortcuts()
  useWhatsNew()
  usePwa()
  const { openHandle } = useFileCommands()
  useLaunchQueue(openHandle, openPlensHandle)
  useDisplaySettings()
  useSettings((s) => s.numberFormat)
  useYamlNavigation()
  const name = useDocument((s) => s.name)
  const dirty = useDocument((s) => s.dirty)
  const hasFile = useDocument((s) => s.file !== null)
  const plens = usePlensFile((s) => s.file)

  useEffect(() => {
    const parts = [plens?.name, hasFile ? `${dirty ? '• ' : ''}${name}` : null].filter(Boolean)
    document.title = parts.length > 0 ? `${parts.join(' · ')} — ProvisionLens` : 'ProvisionLens'
  }, [name, dirty, hasFile, plens])

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useDocument.getState().dirty) e.preventDefault()
      if (hasUnsavedPlens()) {
        void flushPlens()
        e.preventDefault()
      }
    }
    // Save the .plens file when the app is hidden (switching apps, closing the laptop) [FR-STO-3].
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void flushPlens()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <div className="flex h-screen flex-col bg-background text-foreground text-sm">
      <header className="no-print flex h-10 items-center gap-2 border-b px-2">
        <FileMenu />
        <SectionTabs />
        <SampleBanner />
        <a
          href="#/"
          className="ml-auto flex items-center gap-1.5 font-semibold text-sm"
          aria-label="ProvisionLens home"
        >
          <img src="/icons/icon.svg" alt="ProvisionLens" className="size-5" />
          <span>
            Provision<span className="text-brand">Lens</span>
          </span>
        </a>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => useUi.getState().setPaletteOpen(true)}
        >
          Commands <kbd className="font-mono text-[10px]">Ctrl+K</kbd>
        </Button>
        <SettingsMenu />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Help for this page"
          title="Help for this page (F1)"
          onClick={() => togglePageHelp(window.location.hash.slice(1).split('?')[0] || '/')}
        >
          <CircleHelp className="size-4" />
        </Button>
      </header>
      <LoadErrors />
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          <Outlet />
        </div>
        <HelpPanel />
      </div>
      <StatusBar />
      <NewHouseholdDialog />
      <PlensDialogs />
      <PlanImportDialog />
      <CommandPalette />
      <FirstRun />
    </div>
  )
}

/** Opening or creating a household YAML file goes to Retiring Years › Setup, where it is edited. */
function useYamlNavigation() {
  // Only a household YAML file: a .plens file's plan loads behind whatever page is open.
  const hasFile = useDocument((s) => s.file !== null && s.source === 'yaml')
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const had = useRef(hasFile)
  useEffect(() => {
    // The onboarding wizard writes the plan itself and stays where it is.
    const stay = pathname.startsWith('/retiring') || pathname.startsWith('/onboarding')
    if (hasFile && !had.current && !stay) void navigate({ to: '/retiring/setup' })
    had.current = hasFile
  }, [hasFile, pathname, navigate])
}

function LoadErrors() {
  const errors = useDocument((s) => s.loadErrors)
  const clear = useDocument((s) => s.clearLoadErrors)
  if (!errors) return null
  return (
    <Alert variant="destructive" className="m-2 w-auto">
      <AlertTitle>The file could not be opened</AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-4">
          {errors.slice(0, 20).map((e) => (
            <li key={`${e.path}-${e.line}-${e.message}`}>
              {e.line !== undefined && `line ${e.line}: `}
              {e.path && <code>{e.path}</code>} {e.message}
            </li>
          ))}
        </ul>
        <Button variant="outline" size="sm" className="mt-2" onClick={clear}>
          Dismiss
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** A sample open to try [FR-HLP-2]: its changes aren't saved until "Save a copy…" makes it a real file. */
/** After an update, say what's new [FR-PRD-2]: once per version, with a link to the release notes. */
function useWhatsNew() {
  useEffect(() => {
    let last: string | null = null
    try {
      last = localStorage.getItem('plens-last-version')
      localStorage.setItem('plens-last-version', __APP_VERSION__)
    } catch {
      return
    }
    if (last && last !== __APP_VERSION__)
      toast.info(`ProvisionLens was updated to ${__APP_VERSION__}.`, {
        action: { label: 'What’s new', onClick: () => window.location.assign('#/help/release-notes') },
        duration: 15_000,
      })
  }, [])
}

function SampleBanner() {
  const sample = usePlensFile((s) => s.file?.sample)
  if (!sample) return null
  return (
    <div
      role="status"
      data-testid="sample-banner"
      className="flex items-center gap-3 border-b bg-amber-50 px-3 py-1 text-amber-900 text-xs dark:bg-amber-950 dark:text-amber-100"
    >
      <span>Sample: changes aren’t saved.</span>
      <Button size="sm" variant="outline" className="h-6" onClick={() => void savePlensCopy()}>
        Save a copy…
      </Button>
    </div>
  )
}
