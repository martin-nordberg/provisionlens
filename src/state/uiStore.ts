import { create } from 'zustand'

type UiState = {
  /** The Setup item last visited this session (its route), which the Setup tab opens. */
  lastSetupItem: string | null
  paletteOpen: boolean
  /** The calculator line below the section tabs [FR-UI-38]. */
  calculatorOpen: boolean
  /** Year under the pointer, shared by charts and the detail strip [FR-UI-11]. */
  hoverYear: number | null
  setLastSetupItem(to: string): void
  setPaletteOpen(open: boolean): void
  setCalculatorOpen(open: boolean): void
  setHoverYear(year: number | null): void
}

export const useUi = create<UiState>()((set) => ({
  lastSetupItem: null,
  paletteOpen: false,
  calculatorOpen: false,
  hoverYear: null,
  setLastSetupItem: (lastSetupItem) => set({ lastSetupItem }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setCalculatorOpen: (calculatorOpen) => set({ calculatorOpen }),
  setHoverYear: (hoverYear) => set({ hoverYear }),
}))
