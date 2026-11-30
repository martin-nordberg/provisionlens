import type { SeasonalProfile } from '../../ledger/budget/pattern.ts'

// Seasonal profiles [FR-BUD-10, D: OQ-BUD-6]: named sets of 12 monthly weights, January first. The built-in ones are
// starting points; a budget adds its own, for example from a past year's actuals for an account.

export const builtInProfiles: readonly SeasonalProfile[] = [
  { name: 'Even', weights: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] },
  // Heating: most in December to February, little in summer.
  { name: 'Heating', weights: [18, 15, 11, 6, 3, 2, 2, 2, 3, 7, 12, 19] },
  // Cooling: most in June to August.
  { name: 'Cooling', weights: [2, 2, 4, 6, 10, 16, 20, 19, 12, 5, 2, 2] },
  // Holidays: gifts and travel in November and December.
  { name: 'Holidays', weights: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 35, 65] },
  // Growing season: lawn and garden, April to October.
  { name: 'Growing season', weights: [0, 0, 0, 12, 16, 16, 16, 16, 14, 10, 0, 0] },
]

/** A profile by name: the budget's own first, then the built-in ones. */
export function findProfile(name: string, own: readonly SeasonalProfile[] = []): SeasonalProfile | undefined {
  return own.find((p) => p.name === name) ?? builtInProfiles.find((p) => p.name === name)
}

/**
 * Splits a total in cents by weights so the parts sum to the total exactly [NFR-TEST-10]: each part is rounded down,
 * and the cents left over go to the parts with the largest remainders (the earlier month on a tie). All-zero weights
 * split evenly.
 */
export function splitCents(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0)
  const w = sum > 0 ? weights : weights.map(() => 1)
  const wSum = sum > 0 ? sum : w.length
  const sign = total < 0 ? -1 : 1
  const abs = Math.abs(total)
  const exact = w.map((x) => (abs * x) / wSum)
  const parts = exact.map(Math.floor)
  let left = abs - parts.reduce((s, p) => s + p, 0)
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i)
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) parts[order[k]!.i]! += 1
  return parts.map((p) => sign * p)
}

/** A profile from a year of actual monthly amounts for an account [FR-BUD-10]: the months' shares, in percent. */
export function profileFromActuals(name: string, months: readonly number[]): SeasonalProfile {
  const total = months.reduce((s, v) => s + Math.max(0, v), 0)
  const weights = months.map((v) => (total > 0 ? Math.round((Math.max(0, v) / total) * 10_000) / 100 : 1))
  return { name, weights }
}
