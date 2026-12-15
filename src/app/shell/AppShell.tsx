import { Outlet } from '@tanstack/react-router'
import { Calculator, CircleHelp } from 'lucide-react'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { HelpPanel, togglePageHelp } from '@/app/components/help/HelpPanel.tsx'
import { PlensDialogs } from '@/app/files/PlensDialogs.tsx'
import { usePlanSync } from '@/app/files/planSync.ts'
import {
  backUpOnHide,
  flushPlens,
  hasUnsavedPlens,
  openPlensHandle,
  savePlensCopy,
  usePlensFile,
} from '@/app/files/plensFile.ts'
import { ConflictBanner, ShareBanner } from '@/app/files/ShareBanner.tsx'
import { savePendingDrafts } from '@/app/ledger/draft.ts'
import { useLaunchQueue } from '@/app/pwa/useLaunchQueue.ts'
import { usePwa } from '@/app/pwa/usePwa.ts'
import { Button } from '@/components/ui/button'
import { useDocument } from '@/state/documentStore.ts'
import { useLedgerFactsSync } from '@/state/ledgerFacts.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { useUi } from '@/state/uiStore.ts'
import { CalculatorLine } from './CalculatorLine.tsx'
import { CommandPalette } from './CommandPalette.tsx'
import { FileMenu } from './FileMenu.tsx'
import { FirstRun } from './FirstRun.tsx'
import { SectionTabs } from './SectionTabs.tsx'
import { SettingsMenu } from './SettingsMenu.tsx'
import { StatusBar } from './StatusBar.tsx'
import { useDisplaySettings } from './useDisplaySettings.ts'
import { useShortcuts } from './useShortcuts.ts'

// The app shell [FR-UI-20]: a toolbar (file commands, section tabs, the command palette, settings and help), the
// page, and the status bar.

export function AppShell() {
  usePlanSync()
  useLedgerFactsSync()
  useShortcuts()
  useWhatsNew()
  usePwa()
  useLaunchQueue(openPlensHandle)
  useDisplaySettings()
  useSettings((s) => s.numberFormat)
  const fileName = usePlensFile((s) => s.file?.name)

  useEffect(() => {
    document.title = fileName ? `${fileName} — ProvisionLens` : 'ProvisionLens'
  }, [fileName])

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useDocument.getState().dirty) e.preventDefault()
      if (hasUnsavedPlens()) {
        void flushPlens()
        e.preventDefault()
      }
    }
    // Save the .plens file when the app is hidden (switching apps, closing the laptop) [FR-STO-3], then back it up if
    // it changed since its last backup: closing the window or the browser hides the app first [FR-STO-6].
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void flushPlens().then(() => backUpOnHide())
    }
    // Leaving the page saves any detail form's draft, as far as the browser allows.
    const onPageHide = () => void savePendingDrafts()
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('pagehide', onPageHide)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <div className="flex h-screen flex-col bg-background text-foreground text-sm">
      <header className="no-print flex min-h-10 items-center gap-2 border-b px-2 py-0.5">
        <FileMenu />
        <SectionTabs />
        <SampleBanner />
        <a
          href="#/"
          className="ml-auto flex items-center gap-1.5 font-semibold text-sm"
          aria-label="ProvisionLens home"
        >
          <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="ProvisionLens" className="size-5" />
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
        <CalculatorButton />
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
      <ShareBanner />
      <ConflictBanner />
      <CalculatorLine />
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          <Outlet />
        </div>
        <HelpPanel />
      </div>
      <StatusBar />
      <PlensDialogs />
      <CommandPalette />
      <FirstRun />
    </div>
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

/** Opens the calculator line, and closes it when it's open [FR-UI-38]. */
function CalculatorButton() {
  const open = useUi((s) => s.calculatorOpen)
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Calculator"
      aria-pressed={open}
      title={open ? 'Close the calculator' : 'Open the calculator'}
      className={open ? 'bg-accent' : undefined}
      onClick={() => useUi.getState().setCalculatorOpen(!open)}
    >
      <Calculator className="size-4" />
    </Button>
  )
}
