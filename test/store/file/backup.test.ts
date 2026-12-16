import { describe, expect, test } from 'bun:test'
import {
  folderBackupName,
  folderBackupsToPrune,
  rollingBackupsToPrune,
  writeFolderBackup,
} from '@/store/file/backup.ts'

// FR-STO-6, D: OQ-STO-4: a dated copy a day in the backup folder, keeping 30 days plus one per earlier month.

describe('backup folder retention', () => {
  const today = new Date(2026, 10, 23) // 23 Nov 2026, local time

  test('names copies by file and local date', () => {
    expect(folderBackupName('Household.plens', today)).toBe('Household 2026-11-23.plens')
  })

  test('keeps the last 30 days and the newest copy of each earlier month', () => {
    const names = [
      'Household 2026-11-23.plens',
      'Household 2026-10-25.plens', // day 30 counting today: kept
      'Household 2026-10-24.plens', // day 31: the newest of October before the window, kept
      'Household 2026-10-02.plens',
      'Household 2026-09-30.plens',
      'Household 2026-09-01.plens',
      'Household 2025-12-31.plens',
      'Household 2025-12-01.plens',
    ]
    expect(folderBackupsToPrune(names, 'Household.plens', today).sort()).toEqual([
      'Household 2025-12-01.plens',
      'Household 2026-09-01.plens',
      'Household 2026-10-02.plens',
    ])
  })

  test("never touches other files or other files' backups", () => {
    const names = ['Other 2020-01-01.plens', 'Other 2020-01-02.plens', 'notes.txt', 'Household 2020-01-01.plens.bak']
    expect(folderBackupsToPrune(names, 'Household.plens', today)).toEqual([])
    expect(
      folderBackupsToPrune(['House (1) 2020-01-01.plens', 'House (1) 2020-01-02.plens'], 'House (1).plens', today),
    ).toEqual(['House (1) 2020-01-01.plens'])
  })
})

// D2 (code review 2026-12-15): hiding the app backs it up after each change, so a busy day writes many rolling
// backups; they mustn't push out every earlier day's.
describe('rolling backup retention', () => {
  const name = (d: Date) => `${d.toISOString().replace(/[:.]/g, '-')}.plens`
  const now = new Date(2026, 11, 16, 18, 0) // 16 Dec 2026, 6 pm local

  test('a busy day keeps the newest 5 of it, and each earlier day keeps its newest', () => {
    const today = Array.from({ length: 12 }, (_, i) => new Date(2026, 11, 16, 9, i * 5))
    const earlier = [new Date(2026, 11, 15, 20), new Date(2026, 11, 15, 8), new Date(2026, 11, 10, 12)]
    const names = [...today, ...earlier].map(name).sort().reverse()
    const pruned = new Set(rollingBackupsToPrune(names, now))
    const kept = names.filter((n) => !pruned.has(n))
    expect(kept).toEqual([...today.slice(-5).reverse(), earlier[0]!, earlier[2]!].map(name))
  })

  test('days older than 14 go once they aren’t among the newest 5', () => {
    const old = [new Date(2026, 11, 3, 12), new Date(2026, 11, 2, 12), new Date(2026, 10, 1, 12)]
    const recent = Array.from({ length: 5 }, (_, i) => new Date(2026, 11, 16, 10 + i))
    const names = [...recent, ...old].map(name).sort().reverse()
    // 3 Dec is day 14 counting today: kept; 2 Dec and 1 Nov are older.
    expect(rollingBackupsToPrune(names, now).sort()).toEqual([old[1]!, old[2]!].map(name).sort())
    // With few backups, nothing goes.
    expect(rollingBackupsToPrune(old.map(name), now)).toEqual([])
  })

  test('names that aren’t backups are never touched', () => {
    expect(rollingBackupsToPrune(['notes.txt', 'x.plens'], now)).toEqual([])
  })
})

describe('writing to the backup folder', () => {
  /** A folder in memory whose writes fail while `full` is set, as on a full drive. */
  function memoryFolder() {
    const files = new Map<string, Uint8Array>()
    const state = { full: false }
    const folder = {
      async *keys() {
        yield* files.keys()
      },
      async getFileHandle(name: string, opts?: { create?: boolean }) {
        if (!files.has(name)) {
          if (!opts?.create) throw new DOMException(name, 'NotFoundError')
          files.set(name, new Uint8Array())
        }
        return {
          async createWritable() {
            const parts: Uint8Array[] = []
            return {
              write: async (b: Uint8Array) => void parts.push(b),
              close: async () => {
                if (state.full) throw new DOMException('The drive is full.', 'QuotaExceededError')
                files.set(name, parts[0]!)
              },
            }
          },
        }
      },
      async removeEntry(name: string) {
        files.delete(name)
      },
    }
    return { folder: folder as unknown as FileSystemDirectoryHandle, files, state }
  }
  const now = new Date(2027, 2, 5)

  test('one copy a day', async () => {
    const { folder, files } = memoryFolder()
    expect(await writeFolderBackup(folder, 'Household.plens', new Uint8Array([1]), now)).toBe(true)
    expect(await writeFolderBackup(folder, 'Household.plens', new Uint8Array([2]), now)).toBe(false)
    expect([...files.values()]).toEqual([new Uint8Array([1])])
  })

  test('a failed write leaves no empty copy behind, so the next one tries again', async () => {
    const { folder, files, state } = memoryFolder()
    state.full = true
    await expect(writeFolderBackup(folder, 'Household.plens', new Uint8Array([1]), now)).rejects.toThrow('full')
    expect(files.size).toBe(0)
    state.full = false
    expect(await writeFolderBackup(folder, 'Household.plens', new Uint8Array([1]), now)).toBe(true)
    expect([...files.values()]).toEqual([new Uint8Array([1])])
  })
})
