// The backup folder the file is copied to at most daily [FR-STO-6].
import { toast } from 'sonner'
import { create } from 'zustand'
import { errorText } from './errors.ts'
import { getStored, putStored } from './recentFiles.ts'

/** The backup folder: kept in memory for this session and in IndexedDB across sessions. */
let backupFolderHandle: FileSystemDirectoryHandle | null | undefined

export async function backupFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (backupFolderHandle === undefined) {
    backupFolderHandle = (await getStored<FileSystemDirectoryHandle>('backupFolder')) ?? null
    useBackupFolder.setState({ name: backupFolderHandle?.name ?? null })
  }
  return backupFolderHandle
}

/** The backup folder's name for pages (Setup marks File settings until one is chosen); undefined until read. */
export const useBackupFolder = create<{ name: string | null | undefined }>()(() => ({ name: undefined }))

/** Reads the backup folder once, so useBackupFolder has its name. */
export function loadBackupFolder(): void {
  void backupFolder()
}

export async function chooseBackupFolder(): Promise<string | null> {
  try {
    const folder = await window.showDirectoryPicker!({ id: 'plens-backups', mode: 'readwrite' })
    backupFolderHandle = folder
    useBackupFolder.setState({ name: folder.name })
    await putStored('backupFolder', folder)
    return folder.name
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    toast.error(`Could not use that folder: ${errorText(e)}`)
    return null
  }
}

export async function stopBackupFolder(): Promise<void> {
  backupFolderHandle = null
  useBackupFolder.setState({ name: null })
  await putStored('backupFolder', undefined)
}

export async function backupFolderName(): Promise<string | null> {
  return (await backupFolder())?.name ?? null
}
