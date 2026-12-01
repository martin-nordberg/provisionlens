import type { GoalKindT, GoalT, ScenarioT } from '../../schema/model.ts'
import { monthsActive } from '../cashflow/expenses.ts'
import { parseYM, type YM, ym, ymYear } from '../core/dates.ts'

// The goal model [FR-GOAL-1, FR-GOAL-36]: each goal resolved once per scenario into what the simulation needs: its
// cash need by year (in base-date dollars, or nominal, grown at run time by its index), the account that funds it and
// its starting reserve, and how it's saved for while working. Goal targets are deterministic within a scenario
// [D: OQ-BLD-3]; only the price level they're indexed by varies by path.

/** College costs grow this much faster than inflation unless the goal says otherwise (an assumption, not a rule). */
export const DEFAULT_COLLEGE_SPREAD = 0.02

/** How a goal's base-date amounts become nominal: the path's price level or medical level, a fixed rate, or none. */
export type GoalGrowth =
  | { kind: 'price' }
  | { kind: 'medical' }
  | { kind: 'price-plus'; spread: number }
  | { kind: 'fixed'; rate: number }
  | { kind: 'none' }

export interface EngineGoal {
  index: number
  id: string
  name: string
  kind: GoalKindT
  must: boolean
  priority: number
  /** A giving pledge: saved for at the waterfall's pledge step [D: OQ-BLD-27]. */
  pledge: boolean
  /** The engine account that funds it (−1: none; its needs are paid from spending). */
  fund: number
  /** The part of the funding account's balance at the base date set aside for this goal. */
  startReserve: number
  /** The need in each year (index = year − baseYear), before growth. */
  needs: Float64Array
  firstNeedYear: number | null
  lastNeedYear: number | null
  growth: GoalGrowth
  contribution: { plan: 'none' | 'fixed' | 'percent' | 'required'; yearly: number; percent: number }
  /** The funding account's expected yearly return, after fees (for "what it takes"). */
  expectedReturn: number
  deductible: 'charity' | 'medical' | null
  perPerson: boolean
  /** Scaled by the spending lever for needs or wants, like an expense line. */
  scale: 'need' | 'want' | null
  /** The goal's date as resolved (its target date, or a flexible goal's chosen date). */
  dateYM: YM | null
  /** For needs that fall in one month (once, or every N years): that month of the year (0–11); null for yearly needs. */
  occurrenceMonth: number | null
}

export interface GoalPeople {
  birth: readonly [{ year: number; month: number }, { year: number; month: number }]
}

/** The month an adult reaches an age (their birth month that year). */
export function ageMonth(people: GoalPeople, person: 'person1' | 'person2', age: number): YM {
  const b = people.birth[person === 'person2' ? 1 : 0]
  return ym(b.year, b.month) + Math.round(age * 12)
}

/** The goal's date: its own date, a flexible goal's earliest date, or the month an adult reaches its age. */
export function goalDate(g: GoalT, people: GoalPeople): YM | null {
  if (g.date) return parseYM(g.date)
  if (g.flexible) return parseYM(g.flexible.earliest)
  if (g.atAge) return ageMonth(people, g.atAge.person, g.atAge.age)
  return null
}

/** The last month a goal's yearly need or repeats run through. */
export function goalEnd(g: GoalT, people: GoalPeople): YM | null {
  if (g.end) return parseYM(g.end)
  if (g.endAge !== undefined) return ageMonth(people, g.atAge?.person ?? 'person1', g.endAge) - 1
  return null
}

/**
 * The goal's need in each year from the base year through `endYear`, before growth: one occurrence at its date, one
 * every N years through its end, or a yearly amount prorated by month between its date and end.
 */
export function goalNeeds(g: GoalT, people: GoalPeople, baseYM: YM, endYear: number): Float64Array {
  const baseYear = ymYear(baseYM)
  const out = new Float64Array(Math.max(0, endYear - baseYear + 1))
  const start = goalDate(g, people)
  if (start === null || g.amount <= 0) return out
  const end = goalEnd(g, people)
  const add = (m: YM, amt: number) => {
    const y = ymYear(m)
    if (m >= baseYM && y <= endYear) out[y - baseYear]! += amt
  }
  if (g.every !== undefined) {
    const last = end ?? ym(endYear, 12)
    for (let m = start; m <= last; m += g.every * 12) add(m, g.amount)
  } else if (end !== null) {
    for (let y = Math.max(baseYear, ymYear(start)); y <= Math.min(endYear, ymYear(end)); y++) {
      const months = monthsActive(y, Math.max(start, baseYM), end)
      out[y - baseYear]! += (g.amount * months) / 12
    }
  } else add(start, g.amount)
  return out
}

function growthOf(g: GoalT, homeRate: number): GoalGrowth {
  if (g.dollars === 'nominal') return { kind: 'none' }
  if (typeof g.index === 'number') return { kind: 'fixed', rate: g.index }
  switch (g.index) {
    case 'inflation':
      return { kind: 'price' }
    case 'medical':
      return { kind: 'medical' }
    case 'college':
      return { kind: 'price-plus', spread: g.indexSpread ?? DEFAULT_COLLEGE_SPREAD }
    case 'home':
      return { kind: 'fixed', rate: homeRate }
    case 'none':
      return { kind: 'none' }
  }
}

/** The factor that turns a base-date amount into nominal dollars in year index `yi`. */
export function growthFactor(g: GoalGrowth, yi: number, price: number, medical: number): number {
  switch (g.kind) {
    case 'price':
      return price
    case 'medical':
      return medical
    case 'price-plus':
      return price * (1 + g.spread) ** yi
    case 'fixed':
      return (1 + g.rate) ** yi
    case 'none':
      return 1
  }
}

/** The same factor with every year's inflation at its mean (for planning ahead, as "what it takes" does). */
export function expectedFactor(g: GoalGrowth, yi: number, meanInflation: number, medicalSpread: number): number {
  const price = (1 + meanInflation) ** yi
  return growthFactor(g, yi, price, price * (1 + medicalSpread) ** yi)
}

export interface GoalAccount {
  id?: string | undefined
  label?: string | undefined
  balance: number
  mean: number
  fee: number
}

/** The scenario's goals for the engine, with starting reserves split among goals that share a funding account. */
export function prepareGoals(
  scenario: ScenarioT,
  people: GoalPeople,
  baseYM: YM,
  endYear: number,
  accounts: readonly GoalAccount[],
): EngineGoal[] {
  const homeRate = scenario.home?.appreciation.mean ?? 0.03
  const find = (ref: string) => accounts.findIndex((a) => a.id === ref || a.label === ref)
  const goals = scenario.goals
    .filter((g) => g.included)
    .map((g, index): EngineGoal => {
      const needs = goalNeeds(g, people, baseYM, endYear)
      let first: number | null = null
      let last: number | null = null
      for (let i = 0; i < needs.length; i++) {
        if (needs[i]! <= 0) continue
        first ??= ymYear(baseYM) + i
        last = ymYear(baseYM) + i
      }
      const fund = g.funding.map(find).find((i) => i >= 0) ?? -1
      const c = g.contribution
      return {
        index,
        id: g.id,
        name: g.name,
        kind: g.kind,
        must: g.importance === 'must',
        priority: g.priority,
        pledge: g.kind === 'giving-pledge',
        fund,
        startReserve: 0,
        needs,
        firstNeedYear: first,
        lastNeedYear: last,
        growth: growthOf(g, homeRate),
        contribution: {
          plan: fund < 0 ? 'none' : c.plan,
          yearly: (c.amount ?? 0) * (c.period === 'month' ? 12 : 1),
          percent: c.percent ?? 0,
        },
        expectedReturn: fund >= 0 ? accounts[fund]!.mean - accounts[fund]!.fee : 0,
        deductible: g.deductible ?? null,
        perPerson: g.perPerson,
        scale: g.spending ?? null,
        dateYM: goalDate(g, people),
        occurrenceMonth: (() => {
          const d = goalDate(g, people)
          return d === null || (goalEnd(g, people) !== null && g.every === undefined) ? null : d % 12
        })(),
      }
    })
  // A funding account's balance is the starting point of the goals it funds, in funding order, each up to its total
  // need in base-date dollars.
  const left = accounts.map((a) => a.balance)
  for (const g of fundingOrder(goals)) {
    if (g.fund < 0) continue
    const total = g.needs.reduce((s, x) => s + x, 0)
    const take = Math.min(left[g.fund]!, total)
    g.startReserve = take
    left[g.fund]! -= take
  }
  return goals
}

/** Goals in the order they're funded: priority, then must-haves before nice-to-haves, then date [FR-GOAL-10]. */
export function fundingOrder<T extends Pick<EngineGoal, 'priority' | 'must' | 'firstNeedYear' | 'index'>>(
  goals: readonly T[],
): T[] {
  return [...goals].sort(
    (a, b) =>
      a.priority - b.priority ||
      Number(b.must) - Number(a.must) ||
      (a.firstNeedYear ?? 9999) - (b.firstNeedYear ?? 9999) ||
      a.index - b.index,
  )
}
