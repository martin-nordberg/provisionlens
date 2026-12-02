import { create } from 'zustand'

type UiState = {
  /** Setup panel shown (a SectionId of the Setup view). */
  setupSection: string
  /** The Setup item last visited this session (its route), which the Setup tab opens. */
  lastSetupItem: string | null
  paletteOpen: boolean
  /** Year under the pointer, shared by charts and the detail strip [FR-UI-11]. */
  hoverYear: number | null
  setSetupSection(id: string): void
  setLastSetupItem(to: string): void
  setPaletteOpen(open: boolean): void
  setHoverYear(year: number | null): void
}

export const useUi = create<UiState>()((set) => ({
  setupSection: 'household',
  lastSetupItem: null,
  paletteOpen: false,
  hoverYear: null,
  setSetupSection: (setupSection) => set({ setupSection }),
  setLastSetupItem: (lastSetupItem) => set({ lastSetupItem }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setHoverYear: (hoverYear) => set({ hoverYear }),
}))
