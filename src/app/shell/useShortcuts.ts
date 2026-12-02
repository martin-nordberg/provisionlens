import { useEffect } from 'react'
import { togglePageHelp } from '@/app/components/help/HelpPanel.tsx'
import { flushPlens, newPlens, openPlens, savePlensCopy } from '@/app/files/plensFile.ts'
import { router } from '@/app/routes.tsx'
import { useDocument } from '@/state/documentStore.ts'
import { redoLedger, undoLedger } from '@/state/ledgerUndo.ts'
import { useUi } from '@/state/uiStore.ts'

function inTextField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/** Setup items that edit the ledger rather than the plan. */
const LEDGER_SETUP = ['/setup/accounts', '/setup/roles', '/setup/vendors', '/setup/paychecks']

/** Pages whose Ctrl+Z undoes ledger changes. */
export function isLedgerPage(pathname: string): boolean {
  return pathname.startsWith('/past') || LEDGER_SETUP.some((p) => pathname.startsWith(p))
}

/**
 * Global keyboard shortcuts [FR-UI-12, FR-UI-13]. Browsers reserve Ctrl+N, so New is Ctrl+Alt+N. The file saves
 * itself; Ctrl+S saves it now.
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // F1: this page's help in the side panel [FR-HLP-8].
      if (e.key === 'F1') {
        e.preventDefault()
        togglePageHelp(router.state.location.pathname)
        return
      }
      if (!(e.ctrlKey || e.metaKey)) return
      const key = e.key.toLowerCase()
      if (key === 'k') {
        e.preventDefault()
        const ui = useUi.getState()
        ui.setPaletteOpen(!ui.paletteOpen)
      } else if (key === 's') {
        e.preventDefault()
        void (e.shiftKey ? savePlensCopy() : flushPlens())
      } else if (key === 'o') {
        e.preventDefault()
        void openPlens()
      } else if (key === 'n' && e.altKey) {
        e.preventDefault()
        void newPlens()
      } else if ((key === 'z' || key === 'y') && !inTextField(e.target)) {
        e.preventDefault()
        const redo = key === 'y' || e.shiftKey
        // Ledger pages undo ledger changes [FR-LED-11]; the retirement model's pages undo household edits.
        if (isLedgerPage(router.state.location.pathname)) void (redo ? redoLedger() : undoLedger())
        else {
          const doc = useDocument.getState()
          if (redo) doc.redo()
          else doc.undo()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
