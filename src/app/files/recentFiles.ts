// Recent files: FileSystemFileHandles persisted in IndexedDB [FR-FILE-6, FR-STO-1]. Household YAML files and
// ProvisionLens files keep separate lists (`kind`).

const DB = 'provisionlens'
/** The database's name before the app was renamed; its entries are copied over once, then it is deleted. */
const LEGACY_DB = 'ssmodel'
const STORE = 'recentFiles'
const MAX = 8

export type RecentFile = { name: string; handle: FileSystemFileHandle; openedAt: number }
export type RecentKind = 'yaml' | 'plens'
const keyOf = (kind: RecentKind) => (kind === 'yaml' ? 'list' : 'plens')

let opening: Promise<IDBDatabase> | undefined

function openDb(): Promise<IDBDatabase> {
  opening ??= new Promise<{ db: IDBDatabase; created: boolean }>((resolve, reject) => {
    let created = false
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = (e) => {
      req.result.createObjectStore(STORE)
      created = e.oldVersion === 0
    }
    req.onsuccess = () => resolve({ db: req.result, created })
    req.onerror = () => reject(req.error)
  })
    .then(async ({ db, created }) => {
      if (created) await migrateLegacy(db)
      return db
    })
    .catch((e) => {
      opening = undefined
      throw e
    })
  return opening
}

/** Copies the recent files and stored handles from the legacy database, then deletes it. */
async function migrateLegacy(db: IDBDatabase): Promise<void> {
  try {
    const names = (await indexedDB.databases()).map((d) => d.name)
    if (!names.includes(LEGACY_DB)) return
    const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(LEGACY_DB)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const entries: [IDBValidKey, unknown][] = []
    if (legacy.objectStoreNames.contains(STORE)) {
      await new Promise<void>((resolve, reject) => {
        const req = legacy.transaction(STORE, 'readonly').objectStore(STORE).openCursor()
        req.onsuccess = () => {
          const c = req.result
          if (!c) return resolve()
          entries.push([c.key, c.value])
          c.continue()
        }
        req.onerror = () => reject(req.error)
      })
    }
    legacy.close()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      for (const [k, v] of entries) tx.objectStore(STORE).put(v, k)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    indexedDB.deleteDatabase(LEGACY_DB)
  } catch {
    // Recent files are a convenience; start empty if the copy fails.
  }
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Reads a value kept alongside the recent files (e.g. the backup folder handle). */
export async function getStored<T>(key: string): Promise<T | undefined> {
  try {
    return (await withStore('readonly', (s) => s.get(key))) as T | undefined
  } catch {
    return undefined
  }
}

export async function putStored(key: string, value: unknown): Promise<void> {
  try {
    await withStore(
      'readwrite',
      (s) => (value === undefined ? s.delete(key) : s.put(value, key)) as IDBRequest<unknown>,
    )
  } catch {
    // Storage may be unavailable (private window).
  }
}

export async function listRecent(kind: RecentKind = 'yaml'): Promise<RecentFile[]> {
  try {
    return ((await withStore('readonly', (s) => s.get(keyOf(kind)))) as RecentFile[] | undefined) ?? []
  } catch {
    return []
  }
}

export async function rememberRecent(handle: FileSystemFileHandle, kind: RecentKind = 'yaml'): Promise<RecentFile[]> {
  const current = await listRecent(kind)
  const kept: RecentFile[] = []
  for (const r of current) {
    if (!(await r.handle.isSameEntry(handle))) kept.push(r)
  }
  const next = [{ name: handle.name, handle, openedAt: Date.now() }, ...kept].slice(0, MAX)
  try {
    await withStore('readwrite', (s) => s.put(next, keyOf(kind)))
  } catch {
    // Storage may be unavailable (private window); recent files are a convenience only.
  }
  return next
}

export async function forgetRecent(handle: FileSystemFileHandle, kind: RecentKind = 'yaml'): Promise<void> {
  const current = await listRecent(kind)
  const kept: RecentFile[] = []
  for (const r of current) if (!(await r.handle.isSameEntry(handle))) kept.push(r)
  try {
    await withStore('readwrite', (s) => s.put(kept, keyOf(kind)))
  } catch {}
}
