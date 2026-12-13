import { create } from 'zustand'
import type { CsvMapping } from '@/ledger/import/csv/mapping.ts'

// Per-user display settings [FR-UI-16], kept in localStorage (never in the household file).
export type Settings = {
  dollars: 'real' | 'nominal'
  /** Show Help’s optional Stewardship section [D: OQ-HLP-5]. */
  stewardship: boolean
  theme: 'system' | 'light' | 'dark'
  density: 'compact' | 'comfortable'
  numberFormat: 'compact' | 'full'
  /** The device/user name stamped on every ledger change made here [FR-LED-4]. */
  deviceName: string
  /** Registers in plain words (spent, received; the default) or as debits and credits [FR-HLP-6, D: OQ-HLP-6]. */
  ledgerView: 'plain' | 'accounting'
  /**
   * Saved CSV column mappings, one per institution [FR-IMP-1]. Kept on this device for now; they move into the file
   * with the planning document (P6).
   */
  csvMappings: CsvMapping[]
  /** The mapping last used for each account. */
  csvMappingByAccount: Record<string, string>
  /**
   * Saved report views [FR-RPT-7], each for one file. Kept on this device for now; they move into the file with the
   * planning document (P6).
   */
  savedViews: SavedView[]
  /** Column groups hidden in Building Years › Results [D: OQ-UI-16]. */
  resultsHiddenGroups: string[]
  /** Minutes without input before this computer hands a shared file over; null never [FR-STO-13, FR-STO-16]. */
  shareIdleMinutes: number | null
  /** Take a shared file over when it's free or its editor has stopped and you're active here [FR-STO-14]. */
  autoTakeover: boolean
}

/** A report's filters saved under a name [FR-RPT-7]: the page and its search params. */
export interface SavedView {
  id: string
  /** The file whose accounts and vendors the filters name. */
  fileId: string
  name: string
  /** The report's route, e.g. "/past/income-statement". */
  path: string
  search: Record<string, unknown>
  /** Listed on the Dashboard. */
  pinHome: boolean
  /** Listed in its section's menu. */
  pinMenu: boolean
}

const KEY = 'provisionlens.settings'
/** Read once if the new key is absent; the app was called ssmodel before. */
const LEGACY_KEY = 'ssmodel.settings'
const defaults: Settings = {
  dollars: 'real',
  stewardship: true,
  theme: 'system',
  density: 'compact',
  numberFormat: 'full',
  deviceName: 'This device',
  ledgerView: 'plain',
  csvMappings: [],
  csvMappingByAccount: {},
  savedViews: [],
  resultsHiddenGroups: [],
  shareIdleMinutes: 15,
  autoTakeover: true,
}

function load(): Settings {
  try {
    const stored = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY) ?? '{}') }
    // A CSV mapping's purchase-date column is no longer used (D: OQ-LED-10): an old mapping opens without it.
    const csvMappings = (stored.csvMappings as (CsvMapping & { transactionDate?: number })[]).map(
      ({ transactionDate: _t, ...m }) => m,
    )
    return { ...stored, csvMappings }
  } catch {
    return defaults
  }
}

type SettingsState = Settings & { set(patch: Partial<Settings>): void }

export const useSettings = create<SettingsState>()((set, get) => ({
  ...(typeof localStorage === 'undefined' ? defaults : load()),
  set(patch) {
    set(patch)
    try {
      const { set: _s, ...rest } = { ...get(), ...patch }
      localStorage.setItem(KEY, JSON.stringify(rest))
    } catch {
      // Storage may be unavailable; settings are a convenience.
    }
  },
}))
