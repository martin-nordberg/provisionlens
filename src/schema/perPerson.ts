// Which planning groups scale with the household after the first death [P15.10, Q19]: needs and wants, not housing,
// giving or the rest. A spending change's `perPerson` defaults to its group's. No runtime imports, so the e2e helpers
// can load it.

/** Scaled by the survivor fraction after the first death: needs and wants, not housing, giving or the rest (Q19). */
export const perPersonGroup = (g: string): boolean => g === 'essential' || g === 'discretionary'
