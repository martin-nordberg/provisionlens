import { create } from 'zustand'
import type { CsvMapping } from '@/ledger/import/csv/mapping.ts'

// Per-user display settings [FR-UI-16], kept in localStorage (never in the household file).
export type Settings = {
  dollars: 'real' | 'nominal'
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
}

const KEY = 'ssmodel.settings'
const defaults: Settings = {
  dollars: 'real',
  theme: 'system',
  density: 'compact',
  numberFormat: 'full',
  deviceName: 'This device',
  ledgerView: 'plain',
  csvMappings: [],
  csvMappingByAccount: {},
}

function load(): Settings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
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
