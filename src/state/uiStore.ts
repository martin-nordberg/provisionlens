import { create } from 'zustand'

type UiState = {
  /** The Setup item last visited this session (its route), which the Setup tab opens. */
  lastSetupItem: string | null
  paletteOpen: boolean
  /** Year under the pointer, shared by charts and the detail strip [FR-UI-11]. */
  hoverYear: number | null
  setLastSetupItem(to: string): void
  setPaletteOpen(open: boolean): void
  setHoverYear(year: number | null): void
}

export const useUi = create<UiState>()((set) => ({
  lastSetupItem: null,
  paletteOpen: false,
  hoverYear: null,
  setLastSetupItem: (lastSetupItem) => set({ lastSetupItem }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setHoverYear: (hoverYear) => set({ hoverYear }),
}))
