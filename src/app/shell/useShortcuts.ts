import { useEffect } from 'react'
import { useFileCommands } from '@/app/files/useFileCommands.ts'
import { router } from '@/app/routes.tsx'
import { useDocument } from '@/state/documentStore.ts'
import { redoLedger, undoLedger } from '@/state/ledgerUndo.ts'
import { useUi } from '@/state/uiStore.ts'

function inTextField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/** Pages whose Ctrl+Z undoes ledger changes. */
export function isLedgerPage(pathname: string): boolean {
  return pathname.startsWith('/past') || pathname.startsWith('/setup/accounts') || pathname.startsWith('/setup/vendors')
}

/** Global keyboard shortcuts [FR-FILE-1, FR-UI-12, FR-UI-13]. Browsers reserve Ctrl+N, so New is Ctrl+Alt+N. */
export function useShortcuts() {
  const cmd = useFileCommands()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const key = e.key.toLowerCase()
      if (key === 'k') {
        e.preventDefault()
        const ui = useUi.getState()
        ui.setPaletteOpen(!ui.paletteOpen)
      } else if (key === 's') {
        e.preventDefault()
        void (e.shiftKey ? cmd.saveAs() : cmd.save())
      } else if (key === 'o') {
        e.preventDefault()
        void cmd.open()
      } else if (key === 'n' && e.altKey) {
        e.preventDefault()
        cmd.newHousehold()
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
  }, [cmd])
}
