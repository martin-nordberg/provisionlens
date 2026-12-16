import type { Page } from '@playwright/test'

/**
 * A folder synced between computers, for e2e tests of a shared file [P18.2, NFR-TEST-20]: each device (a browser
 * context) sees its own copy of the folder, as a sync service gives each computer; a device's write is in its own copy
 * at once and in the others' after `delayMs`. The File System Access API is faked in each page over this folder, which
 * lives in the test process (`exposeFunction`), so devices share it. Files are base64 strings in transit.
 */
export class SharedDisk {
  private readonly views = new Map<string, Map<string, { data: string; modified: number }>>()
  private clock = 1_000

  delayMs: number
  /** Every write, as `<device>:<name>`, in order. */
  readonly writes: string[] = []

  constructor(delayMs = 0) {
    this.delayMs = delayMs
  }

  private view(device: string) {
    let v = this.views.get(device)
    if (!v) {
      v = new Map()
      for (const other of this.views.values()) for (const [k, e] of other) if (!v.has(k)) v.set(k, { ...e })
      this.views.set(device, v)
    }
    return v
  }

  /** A file as `device` sees it, or undefined. */
  bytes(device: string, name: string): Uint8Array | undefined {
    const e = this.view(device).get(name)
    return e ? new Uint8Array(Buffer.from(e.data, 'base64')) : undefined
  }

  /** The names in the folder, as `device` sees it. */
  names(device: string): string[] {
    return [...this.view(device).keys()].sort()
  }

  /** Writes a file from `device`: in its copy now, in the others' after the delay. */
  put(device: string, name: string, data: string | Uint8Array): void {
    const b64 = typeof data === 'string' ? data : Buffer.from(data).toString('base64')
    const entry = { data: b64, modified: ++this.clock }
    this.writes.push(`${device}:${name}`)
    this.view(device).set(name, entry)
    const deliver = () => {
      for (const [d, v] of this.views) if (d !== device) v.set(name, { ...entry })
    }
    if (this.delayMs > 0) setTimeout(deliver, this.delayMs)
    else deliver()
  }

  remove(device: string, name: string): void {
    this.view(device).delete(name)
    const deliver = () => {
      for (const [d, v] of this.views) if (d !== device) v.delete(name)
    }
    if (this.delayMs > 0) setTimeout(deliver, this.delayMs)
    else deliver()
  }

  /**
   * Fakes the File System Access API in `page` over this folder, as device `device`, with this computer's name in its
   * settings. `window.__fsa.nextOpen`/`nextSave` (as `setPickers` sets them) name the files the pickers return (a null
   * `nextSave` cancels the save picker); the
   * directory picker returns the folder itself ("OneDrive").
   */
  async install(page: Page, device: string, deviceName: string): Promise<void> {
    this.view(device)
    await page.exposeFunction('__sharedDisk', (op: string, name: string, data?: string) => {
      const v = this.view(device)
      if (op === 'get') return v.get(name) ?? null
      if (op === 'put') return this.put(device, name, data!)
      if (op === 'remove') return this.remove(device, name)
      if (op === 'list') return this.names(device)
      return null
    })
    await page.addInitScript((name) => {
      try {
        const key = 'provisionlens.settings'
        const s = JSON.parse(localStorage.getItem(key) ?? '{}')
        localStorage.setItem(key, JSON.stringify({ ...s, deviceName: name }))
      } catch {}
      type Entry = { data: string; modified: number } | null
      const call = (window as unknown as { __sharedDisk: (op: string, n: string, d?: string) => Promise<unknown> })
        .__sharedDisk
      const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const toB64 = (bytes: Uint8Array) => {
        let s = ''
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        return btoa(s)
      }
      const fileHandle = (n: string) => ({
        kind: 'file' as const,
        name: n,
        getFile: async () => {
          const e = (await call('get', n)) as Entry
          if (!e) throw new DOMException(`${n} not found`, 'NotFoundError')
          return new File([fromB64(e.data)], n, { lastModified: e.modified })
        },
        createWritable: async () => {
          const parts: BlobPart[] = []
          return {
            write: async (d: string | BufferSource | Blob) => {
              parts.push(d as BlobPart)
            },
            close: async () => {
              await call('put', n, toB64(new Uint8Array(await new Blob(parts).arrayBuffer())))
            },
            abort: async () => {},
          }
        },
        isSameEntry: async (o: unknown) => (o as { name?: string })?.name === n,
        queryPermission: async () => 'granted' as PermissionState,
        requestPermission: async () => 'granted' as PermissionState,
      })
      const folder = {
        kind: 'directory' as const,
        name: 'OneDrive',
        async getFileHandle(n: string, opts?: { create?: boolean }) {
          if (!(await call('get', n))) {
            if (!opts?.create) throw new DOMException(`${n} not found`, 'NotFoundError')
            await call('put', n, '')
          }
          return fileHandle(n)
        },
        async removeEntry(n: string) {
          await call('remove', n)
        },
        async *keys() {
          yield* (await call('list', '')) as string[]
        },
        async *entries() {
          for (const n of (await call('list', '')) as string[]) yield [n, fileHandle(n)] as const
        },
        async resolve(o: { name?: string }) {
          return o?.name && (await call('get', o.name)) ? [o.name] : null
        },
        isSameEntry: async (o: unknown) => (o as { name?: string })?.name === 'OneDrive',
        queryPermission: async () => 'granted' as PermissionState,
        requestPermission: async () => 'granted' as PermissionState,
      }
      // A local "Backups" folder, on this computer only (not synced), for the backup folder.
      const local: Record<string, Uint8Array> = {}
      const localFile = (n: string) => ({
        kind: 'file' as const,
        name: n,
        getFile: async () => new File([local[n] as BlobPart], n),
        createWritable: async () => {
          const parts: BlobPart[] = []
          return {
            write: async (d: string | BufferSource | Blob) => {
              parts.push(d as BlobPart)
            },
            close: async () => {
              local[n] = new Uint8Array(await new Blob(parts).arrayBuffer())
            },
            abort: async () => {},
          }
        },
        isSameEntry: async (o: unknown) => (o as { name?: string })?.name === n,
        queryPermission: async () => 'granted' as PermissionState,
        requestPermission: async () => 'granted' as PermissionState,
      })
      const backups = {
        kind: 'directory' as const,
        name: 'Backups',
        async getFileHandle(n: string, opts?: { create?: boolean }) {
          if (!(n in local)) {
            if (!opts?.create) throw new DOMException(`${n} not found`, 'NotFoundError')
            local[n] = new Uint8Array()
          }
          return localFile(n)
        },
        async removeEntry(n: string) {
          delete local[n]
        },
        async *keys() {
          yield* Object.keys(local)
        },
        async *entries() {
          for (const n of Object.keys(local)) yield [n, localFile(n)] as const
        },
        isSameEntry: async (o: unknown) => (o as { name?: string })?.name === 'Backups',
        queryPermission: async () => 'granted' as PermissionState,
        requestPermission: async () => 'granted' as PermissionState,
      }
      const state: {
        nextOpen: string
        nextSave: string | null
        nextFolder: 'OneDrive' | 'Backups'
        backups: Record<string, Uint8Array>
      } = {
        nextOpen: 'Household.plens',
        nextSave: 'Household.plens',
        nextFolder: 'OneDrive',
        backups: local,
      }
      Object.assign(window, {
        __fsa: state,
        showOpenFilePicker: async () => [fileHandle(state.nextOpen)],
        // A null name is the person cancelling the picker.
        showSaveFilePicker: async () => {
          if (state.nextSave === null) throw new DOMException('The user aborted a request.', 'AbortError')
          return fileHandle(state.nextSave)
        },
        showDirectoryPicker: async () => (state.nextFolder === 'Backups' ? backups : folder),
      })
    }, deviceName)
  }
}
