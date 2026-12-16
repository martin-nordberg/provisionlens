// File settings actions [FR-STO-5, FR-STO-6, FR-STO-8]: the recovery key, encryption, the rolling backups and the
// plan's history. Changing the password stays in plensFile, which also asks for it after a recovery-key open.
import { toast } from 'sonner'
import { create } from 'zustand'
import { getStoreClient } from '@/state/storeClient.ts'
import { deleteRollingBackups, listRollingBackups, type RollingBackup, readRollingBackup } from '@/store/file/backup.ts'
import { pickPlensToSave, writeBytes } from '@/store/file/handles.ts'
import { errorText } from './errors.ts'
import { loadFilePlan } from './planSync.ts'
import { ask, type Prompt, saveFileChange, showRecoveryKey, usePlensFile } from './plensFile.ts'

export async function replacePlensRecoveryKey(): Promise<void> {
  const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
    kind: 'confirm',
    title: 'Create a new recovery key?',
    description: 'The current recovery key will stop working. Keep the new one somewhere safe.',
    action: 'Create new key',
  })
  if (!ok) return
  try {
    const { words } = await getStoreClient().request('newRecoveryKey', {})
    await saveFileChange()
    await showRecoveryKey(words)
  } catch (err) {
    toast.error(`Could not create a recovery key: ${errorText(err)}`)
  }
}

export async function setPlensEncryption(on: boolean): Promise<void> {
  const { file } = usePlensFile.getState()
  if (!file) return
  let password: string | undefined
  if (on) {
    const answer = await ask<Extract<Prompt, { kind: 'set-password' }>>({
      kind: 'set-password',
      title: 'Turn on encryption',
      description: 'Choose the password that will be needed to open this file.',
    })
    if (!answer) return
    password = answer
  } else {
    const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
      kind: 'confirm',
      title: 'Turn off encryption?',
      description:
        "Anyone who gets the file, or a backup of it, will be able to read your household's finances. Use this only for test files.",
      action: 'Turn off encryption',
    })
    if (!ok) return
  }
  try {
    const { recoveryWords } = await getStoreClient().request('setEncryption', { password })
    usePlensFile.setState({ file: { ...file, encrypted: on } })
    await saveFileChange()
    if (recoveryWords) await showRecoveryKey(recoveryWords)
    toast.success(on ? 'Encryption turned on' : 'Encryption turned off')
    if (on) await offerToDeletePlainBackups(file.fileId)
  } catch (err) {
    toast.error(`Could not change encryption: ${errorText(err)}`)
  }
}

/** The open file's rolling backups as File settings lists them; refreshRollingBackups reads them again. */
export const useRollingBackups = create<{ list: RollingBackup[] }>()(() => ({ list: [] }))

export async function refreshRollingBackups(fileId: string): Promise<void> {
  useRollingBackups.setState({ list: await listRollingBackups(fileId) })
}

/** Backups made before encryption was turned on are still readable: offers to delete the ones in this browser. */
async function offerToDeletePlainBackups(fileId: string): Promise<void> {
  const backups = await listRollingBackups(fileId)
  if (backups.length === 0) return
  const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
    kind: 'confirm',
    title: 'Delete the unencrypted backups?',
    description: `This browser keeps ${backups.length === 1 ? '1 backup' : `${backups.length} backups`} of this file from before encryption was turned on, and anyone using this computer could read them. Copies in a backup folder, or saved elsewhere, are not changed: delete those yourself.`,
    action: 'Delete them',
  })
  if (!ok) return
  try {
    await deleteRollingBackups(fileId)
    await refreshRollingBackups(fileId)
    toast.success('Unencrypted backups deleted')
  } catch (err) {
    toast.error(`Could not delete the backups: ${errorText(err)}`)
  }
}

/** The open file's kept plan versions as File settings lists them [code review 2026-12-15, D3]. */
export const usePlanHistory = create<{ list: { id: number; savedAt: string }[] }>()(() => ({ list: [] }))

export async function refreshPlanHistory(): Promise<void> {
  usePlanHistory.setState({ list: await getStoreClient().request('planHistory', {}) })
}

/** Restores a kept version of the plan, after asking; the current plan is kept, so this can be undone the same way. */
export async function restorePlanVersion(id: number, savedAt: string): Promise<void> {
  const when = new Date(savedAt).toLocaleString()
  const ok = await ask<Extract<Prompt, { kind: 'confirm' }>>({
    kind: 'confirm',
    title: 'Restore this version of the plan?',
    description: `The plan goes back to how it was on ${when}. The ledger isn’t changed, and the plan as it is now is kept in the history, so you can come back to it.`,
    action: 'Restore',
  })
  if (!ok) return
  try {
    await getStoreClient().request('planRestore', { versionId: id })
    await loadFilePlan()
    await saveFileChange()
    await refreshPlanHistory()
    toast.success(`Restored the plan from ${when}`)
  } catch (err) {
    toast.error(`Could not restore the plan: ${errorText(err)}`)
  }
}

/** Saves one of the open file's rolling backups as a new file. */
export async function saveRollingBackupAs(name: string): Promise<void> {
  const { file } = usePlensFile.getState()
  if (!file) return
  const handle = await pickPlensToSave(`${file.name.replace(/\.plens$/, '')} backup ${name.slice(0, 10)}.plens`)
  if (!handle) return
  try {
    await writeBytes(handle, await readRollingBackup(file.fileId, name))
    toast.success(`Saved the backup as ${handle.name}`)
  } catch (err) {
    toast.error(`Could not save the backup: ${errorText(err)}`)
  }
}
