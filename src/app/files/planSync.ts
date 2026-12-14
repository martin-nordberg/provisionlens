import { useEffect } from 'react'
import { toast } from 'sonner'
import type { PlanDocument } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'
import { getStoreClient } from '@/state/storeClient.ts'
import { usePlensFile } from './plensFile.ts'

// The plan in the .plens file [FR-STO-8]: when a file with a plan opens, Retiring Years edits that plan; edits are
// written back to the file shortly after they're made (and the file's autosave then saves the file). Closing the
// file closes its plan.

const SAVE_DELAY_MS = 600

/** Loads the open file's plan into the document store (when the file has one). */
export async function loadFilePlan(): Promise<boolean> {
  const file = usePlensFile.getState().file
  if (!file) return false
  const stored = await getStoreClient().request('planGet', {})
  if (!stored) {
    useDocument.getState().close()
    return false
  }
  useDocument.getState().loadPlan(stored.doc as PlanDocument)
  if (stored.upgraded) {
    // Upgraded from an older schema [P19.2]: saved at once (unless another computer or tab is editing), so the
    // accounts it left out are left out of this version of the ledger, not of a later one.
    if (!file.readOnly) await getStoreClient().request('planPut', { doc: stored.doc })
    if (stored.notes && stored.notes.length > 0)
      toast.info('Your plan was upgraded. It now includes every ledger account in a role the plan models.', {
        description: `To keep results unchanged, these accounts are left out of the scenarios that didn’t list them; include them in Accounts in the plan and the other Setup pages. ${stored.notes.join('. ')}.`,
        duration: 60_000,
      })
  }
  return true
}

/** Mounted once by the shell: keeps the document store and the open file's plan in step. */
export function usePlanSync() {
  const plensId = usePlensFile((s) => s.file?.fileId ?? null)
  const readOnly = usePlensFile((s) => s.file?.readOnly ?? true)

  // Open: load the plan; close: drop it.
  useEffect(() => {
    if (plensId === null) {
      useDocument.getState().close()
      return
    }
    void loadFilePlan().catch((e) => toast.error(String(e)))
  }, [plensId])

  // Write changes back after a pause.
  useEffect(() => {
    if (plensId === null || readOnly) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = useDocument.subscribe((s, prev) => {
      if (!s.dirty || !s.file || s.file === prev.file) return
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
