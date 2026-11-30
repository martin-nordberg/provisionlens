import { useEffect } from 'react'
import { toast } from 'sonner'
import type { HouseholdFile } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'
import { getStoreClient } from '@/state/storeClient.ts'
import { usePlensFile } from './plensFile.ts'

// The plan in the .plens file [FR-STO-8]: when a file with a plan opens, Retiring Years edits that plan; edits are
// written back to the file shortly after they're made (and the file's autosave then saves the file). Closing the
// file closes its plan. A household YAML file opened meanwhile takes over until it's closed.

const SAVE_DELAY_MS = 600

/** Loads the open file's plan into the document store (when the file has one). */
export async function loadFilePlan(): Promise<boolean> {
  const file = usePlensFile.getState().file
  if (!file) return false
  const stored = await getStoreClient().request('planGet', {})
  if (!stored) return false
  useDocument.getState().loadPlan(stored.doc as HouseholdFile, `Plan in ${file.name}`, stored.notes, stored.migrated)
  return true
}

/** Mounted once by the shell: keeps the document store and the open file's plan in step. */
export function usePlanSync() {
  const plensId = usePlensFile((s) => s.file?.fileId ?? null)
  const readOnly = usePlensFile((s) => s.file?.readOnly ?? true)

  // Open: load the plan (unless a YAML household is being edited); close: drop it.
  useEffect(() => {
    const doc = useDocument.getState()
    if (plensId === null) {
      if (doc.source === 'plens') doc.close()
      return
    }
    if (doc.file === null || doc.source === 'plens') void loadFilePlan().catch((e) => toast.error(String(e)))
  }, [plensId])

  // Write changes back after a pause.
  useEffect(() => {
    if (plensId === null || readOnly) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = useDocument.subscribe((s, prev) => {
      if (s.source !== 'plens' || !s.dirty || !s.file || s.file === prev.file) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const { file } = useDocument.getState()
        if (!file) return
        getStoreClient()
          .request('planPut', { doc: file })
          .then(() => {
            if (useDocument.getState().file === file) useDocument.setState({ dirty: false })
          })
          .catch((e: unknown) => toast.error(`The plan wasn't saved: ${e instanceof Error ? e.message : String(e)}`))
      }, SAVE_DELAY_MS)
    })
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [plensId, readOnly])
}
