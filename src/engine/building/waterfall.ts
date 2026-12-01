// The allocation waterfall [FR-BLD-4, D: OQ-BLD-2, D: OQ-BLD-27]: in years when at least one adult earns wages, the
// year's surplus (income less taxes, spending, required debt payments and the saving already made from pay) goes to a
// user-ordered priority list. Each step takes what it can, up to its room, and passes the rest on. A step into a
// traditional (deductible) account costs less than its amount, because the deduction lowers the year's tax: its cash
// cost is the amount less the tax it saves. The goal steps (pledges, must-have and nice-to-have dated goals) save toward
// each goal's reserve, as its contribution plan allows (P9.1). Dollars, nominal.

export const WATERFALL_STEPS = [
  'match',
  'pledges',
  'emergency-month',
  'high-rate-debt',
  'emergency-full',
  'hsa',
  'retirement',
  'must-have-goals',
  'nice-to-have-goals',
  'extra-mortgage',
  'taxable',
] as const
export type WaterfallStep = (typeof WATERFALL_STEPS)[number]

/** The default order [D: OQ-BLD-2], with giving pledges second [D: OQ-BLD-27]. */
export const DEFAULT_WATERFALL: readonly WaterfallStep[] = WATERFALL_STEPS

/** Somewhere a step can put money: an account, the debts, the mortgage or (later) a goal. */
export interface Destination {
  /** What it is, for the result (an engine account index, 'debts', 'mortgage'). */
  target: number | 'debts' | 'mortgage'
  /** How much it can take. */
  room: number
  /** Deductible from this person's ordinary income (a traditional IRA, plan deferral or HSA). */
  deductibleFor?: 0 | 1
  /** For an employer plan: the employer's match per dollar deferred here. */
  matchRate?: number
  /** The employer's money goes to this account. */
  employerTarget?: number
  /** Saving toward this goal (by its index): its reserve grows by the amount [FR-GOAL-38]. */
  goal?: number
}

export interface WaterfallInput {
  surplus: number
  order: readonly WaterfallStep[]
  /** Destinations for each step, in the order they're filled within it. Steps without any pass everything on. */
  steps: Partial<Record<WaterfallStep, readonly Destination[]>>
  /** The tax saved by deducting these amounts from each person's ordinary income this year. */
  taxSaved: (deductions: readonly [number, number]) => number
}

export interface Allocation {
  step: WaterfallStep
  target: Destination['target']
  amount: number
  /** What it cost in cash (less than the amount for a deductible step). */
  cost: number
  employer: number
  employerTarget?: number
  goal?: number
}

export interface WaterfallResult {
  allocations: Allocation[]
  /** Cash not allocated (no step had room). */
  leftover: number
  /** The year's tax saved by the deductible steps. */
  taxSaved: number
  deductions: [number, number]
}

/** Allocates the surplus step by step. */
export function runWaterfall(i: WaterfallInput): WaterfallResult {
  let cash = Math.max(0, i.surplus)
  const deductions: [number, number] = [0, 0]
  let saved = 0
  const allocations: Allocation[] = []
  for (const step of i.order) {
    for (const d of i.steps[step] ?? []) {
      if (cash <= 1e-6) break
      if (d.room <= 1e-6) continue
      let amount: number
      let cost: number
      if (d.deductibleFor === undefined) {
        amount = Math.min(d.room, cash)
        cost = amount
      } else {
        // The most this destination can take for the cash left, after the tax its deduction saves.
        const p = d.deductibleFor
        const costOf = (x: number) => {
          const after: [number, number] = [deductions[0], deductions[1]]
          after[p] += x
          return x - (i.taxSaved(after) - saved)
        }
        if (costOf(d.room) <= cash) amount = d.room
        else {
          let lo = 0
          let hi = d.room
          for (let k = 0; k < 40; k++) {
            const mid = (lo + hi) / 2
            if (costOf(mid) <= cash) lo = mid
            else hi = mid
          }
          amount = lo
        }
        cost = costOf(amount)
        deductions[p] += amount
        saved = i.taxSaved(deductions)
      }
      if (amount <= 1e-6) continue
      cash -= cost
      const employer = (d.matchRate ?? 0) * amount
      allocations.push({
        step,
        target: d.target,
        amount,
        cost,
        employer,
        ...(d.employerTarget !== undefined ? { employerTarget: d.employerTarget } : {}),
        ...(d.goal !== undefined ? { goal: d.goal } : {}),
      })
    }
  }
  return { allocations, leftover: cash, taxSaved: saved, deductions }
}
