// Opens a .plens file the OS launched the installed app with [FR-STO-1, FR-UI-32].
import { useEffect } from 'react'

export function useLaunchQueue(openPlensHandle: (handle: FileSystemFileHandle) => Promise<void>) {
  useEffect(() => {
    if (!window.launchQueue) return
    window.launchQueue.setConsumer((params) => {
      const handle = params.files.find((f): f is FileSystemFileHandle => f.kind === 'file')
      if (handle) void openPlensHandle(handle)
    })
  }, [openPlensHandle])
}
