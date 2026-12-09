import type { GoalT, PlanScenarioT, ScenarioT } from '../../schema/model.ts'
import { DebtBook, type DebtPlan, type LoanSpec } from '../building/loans.ts'
import { debtSpecs, mortgageSpec } from '../building/prepareBuilding.ts'
import { parseYM, type YM } from '../core/dates.ts'

// Debt-free date and mortgage paydown goals [FR-GOAL-5, FR-GOAL-6, FR-GOAL-7, FR-GOAL-22, RPT-BLD-4, RPT-BLD-5], on
// P8.2's loan engine:
// - A debt-free goal covers chosen debts (all by default, the mortgage included) with a target date. It reports the
//   date each payoff strategy reaches, with its total interest, and the extra monthly payment that meets the target.
// - A mortgage paydown reports the payoff date and interest with the mortgage's extra principal and lump sums against
//   none, and compares paying down with investing the same money: paying down, then investing the payment once it's
//   gone, against investing the extra from the start, both valued at the original payoff date. No taxes.
// Months are month indexes; amounts are nominal dollars, as the loans are.

/** How far ahead schedules run: 50 years. */
export const HORIZON_MONTHS = 600

export interface DebtFreeSettings {
  /** Debt ids or labels; none means all. */
  debts: readonly string[]
  includeMortgage: boolean
}

/** The loans a debt-free goal covers. */
export function chosenLoans(s: PlanScenarioT, settings: DebtFreeSettings): LoanSpec[] {
  const pick = new Set(settings.debts)
  const debts = debtSpecs(s).filter(
    (d, i) => pick.size === 0 || pick.has(d.id) || pick.has(s.debts[i]!.label) || pick.has(s.debts[i]!.id ?? ''),
  )
  const m = s.home?.mortgage
  return settings.includeMortgage && m ? [...debts, mortgageSpec(m)] : debts
}

/** A book of the loans under a plan, run from their statements to the month before the base date. */
function bookFrom(specs: readonly LoanSpec[], plan: DebtPlan, baseYM: YM): DebtBook {
  const b = new DebtBook(specs, plan)
  b.runThrough(baseYM - 1)
  return b
}

export interface PlanOutcome {
  /** The month the last loan is paid off; null if one is still owed after 50 years. */
  payoff: YM | null
  /** Interest from the base date on. */
  interest: number
}

/** When the loans are all paid off under a plan, and the interest paid from the base date. */
export function planOutcome(specs: readonly LoanSpec[], plan: DebtPlan, baseYM: YM): PlanOutcome {
  if (specs.length === 0) return { payoff: baseYM - 1, interest: 0 }
  const b = bookFrom(specs, plan, baseYM)
  const before = [...b.outcomes.values()].reduce((t, o) => t + o.totalInterest, 0)
  b.runThrough(baseYM + HORIZON_MONTHS)
  const out = [...b.outcomes.values()]
  const interest = out.reduce((t, o) => t + o.totalInterest, 0) - before
  return { payoff: out.some((o) => o.payoff === null) ? null : Math.max(...out.map((o) => o.payoff!)), interest }
}

export interface StrategyRow extends PlanOutcome {
  kind: DebtPlan['kind']
}

/** Each payoff strategy's debt-free date and interest, with the same monthly extra [FR-GOAL-5, FR-GOAL-22]. */
export function compareStrategies(
  specs: readonly LoanSpec[],
  extraMonthly: number,
  baseYM: YM,
  target?: string,
): StrategyRow[] {
  const kinds: DebtPlan['kind'][] = ['minimum', 'avalanche', 'snowball', ...(target ? (['targeted'] as const) : [])]
  return kinds.map((kind) => ({
    kind,
    ...planOutcome(specs, { kind, extraMonthly, ...(target ? { target } : {}) }, baseYM),
  }))
}

/**
 * The smallest monthly extra (to the dollar) with which the strategy pays off every loan by `targetYM`; 0 when it
 * already does, null when no extra up to `max` a month does.
 */
export function extraNeeded(
  specs: readonly LoanSpec[],
  kind: 'avalanche' | 'snowball' | 'targeted',
  targetYM: YM,
  baseYM: YM,
  target?: string,
  max = 50_000,
): number | null {
  const meets = (extra: number) => {
    const p = planOutcome(specs, { kind, extraMonthly: extra, ...(target ? { target } : {}) }, baseYM).payoff
    return p !== null && p <= targetYM
  }
  if (meets(0)) return 0
  if (!meets(max)) return null
  let lo = 0
  let hi = max
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (meets(mid)) hi = mid
    else lo = mid
  }
  return hi
}

/** Each loan's balance at each year's end under a plan [RPT-BLD-4]. */
export function balancesByYear(
  specs: readonly LoanSpec[],
  plan: DebtPlan,
  baseYM: YM,
): { year: number; balances: Record<string, number> }[] {
  const b = bookFrom(specs, plan, baseYM)
  b.years.clear()
  b.runThrough(baseYM + HORIZON_MONTHS)
  const out: { year: number; balances: Record<string, number> }[] = []
  for (const [year, loans] of [...b.years].sort((x, y) => x[0] - y[0])) {
    const balances: Record<string, number> = {}
    for (const [id, l] of loans) balances[id] = l.balance
    out.push({ year, balances })
    if ([...loans.values()].every((l) => l.balance <= 0.005)) break
  }
  return out
}

export interface PaydownResult {
  /** Without any extra principal or lump sums. */
  basePayoff: YM | null
  baseInterest: number
  /** With the mortgage's extra principal and lump sums. */
  payoff: YM | null
  interest: number
  interestSaved: number
  /** At the original payoff: investments after paying down (then investing the freed payment) vs. investing the extra. */
  payDownThenInvest: number
  investInstead: number
  schedule: { year: number; interest: number; principal: number; balance: number }[]
}

/** The mortgage paydown comparison [FR-GOAL-6, RPT-BLD-5]. */
export function mortgagePaydown(
  m: NonNullable<NonNullable<ScenarioT['home']>['mortgage']>,
  baseYM: YM,
  investReturn: number,
): PaydownResult {
  const withExtra = mortgageSpec(m)
  const plain: LoanSpec = { ...withExtra, extraMonthly: 0, lumpSums: [] }
  const plan: DebtPlan = { kind: 'minimum', extraMonthly: 0 }
  const a = planOutcome([plain], plan, baseYM)
  const b = planOutcome([withExtra], plan, baseYM)
  // The schedule with extras, by year.
  const book = bookFrom([withExtra], plan, baseYM)
  book.years.clear()
  book.runThrough(baseYM + HORIZON_MONTHS)
  const schedule = [...book.years]
    .sort((x, y) => x[0] - y[0])
    .map(([year, loans]) => {
      const l = loans.get(withExtra.id)!
      return { year, interest: l.interest, principal: l.principal, balance: l.balance }
    })
    .filter((r) => r.interest + r.principal > 0)
  // Paying down vs. investing, month by month to the original payoff.
  const r = (1 + investReturn) ** (1 / 12) - 1
  const end = a.payoff ?? baseYM + HORIZON_MONTHS
  const extra = m.extraMonthly ?? 0
  const lumps = new Map(
    (m.lumpSums ?? []).map((l) => [Number(l.date.slice(0, 4)) * 12 + Number(l.date.slice(5, 7)) - 1, l.amount]),
  )
  let payDown = 0
  let invest = 0
  for (let month = baseYM; month <= end; month++) {
    payDown *= 1 + r
    invest *= 1 + r
    invest += extra + (lumps.get(month) ?? 0)
    if (b.payoff !== null && month > b.payoff) payDown += m.payment + extra
  }
  return {
    basePayoff: a.payoff,
    baseInterest: a.interest,
    payoff: b.payoff,
    interest: b.interest,
    interestSaved: a.interest - b.interest,
    payDownThenInvest: payDown,
    investInstead: invest,
    schedule,
  }
}

/** Whether a debt goal is met on the plan's own payoff strategy: the debts paid off (or the mortgage) by its date. */
export function debtGoalMet(s: ScenarioT, g: GoalT, baseYM: YM): { met: boolean; payoff: YM | null } | null {
  if (g.kind === 'mortgage-paydown') {
    const m = s.home?.mortgage
    if (!m) return null
    const p = planOutcome([mortgageSpec(m)], { kind: 'minimum', extraMonthly: 0 }, baseYM).payoff
    return { met: !g.date || (p !== null && p <= parseYM(g.date)), payoff: p }
  }
  if (g.kind !== 'debt-free' && g.kind !== 'debt-payoff') return null
  const settings = g.debtFree ?? { debts: [], includeMortgage: g.kind === 'debt-free' }
  const st = s.debtStrategy
  const target = st.target ? s.debts.find((d) => d.id === st.target || d.label === st.target) : undefined
  const p = planOutcome(
    chosenLoans(s, settings),
    { kind: st.kind, extraMonthly: st.extraMonthly, ...(target ? { target: target.id ?? target.label } : {}) },
    baseYM,
  ).payoff
  return { met: !g.date || (p !== null && p <= parseYM(g.date)), payoff: p }
}
