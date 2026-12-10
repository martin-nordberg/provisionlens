import type { GoalKindT, GoalT, ScenarioT } from '../../schema/model.ts'
import { monthsActive } from '../cashflow/expenses.ts'
import { formatYM, parseYM, type YM, ym, ymYear } from '../core/dates.ts'
import { type CollegePreset, collegeRules, education529Rules } from '../rules/tables.ts'
import { childNeeds, giftNeeds } from './kinds/family.ts'
import { repairFunding, repairNeeds } from './kinds/home.ts'
import { reserveTarget, travelNeeds } from './kinds/retirement.ts'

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
  /** The most its reserve may pay in each year (index = year − baseYear), nominal: K–12 tuition from a 529. */
  reserveCap: Float64Array | null
  /** A reserve to hold rather than spend: its amount (base-date dollars) and the year to reach it [FR-GOAL-33]. */
  target: { amount: number; year: number } | null
  /** A legacy goal: its after-tax amount at the end (base-date dollars), and whether it's a hard floor [FR-GOAL-24]. */
  legacy: { amount: number; hardFloor: boolean } | null
  /** Windfall giving: the share of a year's windfalls given [FR-GOAL-25]. */
  windfallShare: number
  /** Gift bunching: the years each deduction covers (1: none) [FR-GOAL-26]. */
  bunchYears: number
  /** A child's own account: its balance now (base-date dollars) and expected return; the needs are its deposits. */
  childPot: { balance: number; rate: number } | null
  /** An earmark's balance: the most of its funding account's balance that starts as its reserve. */
  setAside: number | null
}

export interface GoalPeople {
  birth: readonly [{ year: number; month: number }, { year: number; month: number }]
  /** Dependents by name, for goals about a child (college, K–12). */
  dependents?: readonly { name: string; year: number; month: number }[]
  /** Mean inflation, for bringing published costs to the base date. */
  meanInflation?: number
  /** The hand-off to retirement (the later adult's retirement month), for goals that start then. */
  handOff?: YM | null
}

/**
 * A goal with its kind's settings turned into the common model [FR-GOAL-3, FR-GOAL-12]: college is a yearly cost from
 * the August the child turns 18 for its years of school, from a published preset (in base-date dollars, grown by
 * inflation and the college spread from the table year) times the parents' share, less aid; K–12 is the goal's amount
 * each school year, from the August the child starts the first grade (kindergarten at 5) through the last.
 */
export function resolveKind(g: GoalT, people: GoalPeople, baseYM: YM): GoalT {
  const child = g.child ? people.dependents?.find((d) => d.name === g.child) : undefined
  if (g.kind === 'college' && g.college) {
    const c = g.college
    const startYM = g.date ? parseYM(g.date) : child ? ym(child.year + 18, 8) : null
    if (startYM === null) return g
    const years = ymYear(baseYM) - collegeRules.tableYear
    const growth = (1 + (people.meanInflation ?? 0.025)) * (1 + (g.indexSpread ?? DEFAULT_COLLEGE_SPREAD))
    const cost = c.preset === 'custom' ? g.amount : collegeRules.cost(c.preset as CollegePreset) * growth ** years
    return {
      ...g,
      date: formatYM(startYM),
      every: 1,
      end: formatYM(startYM + (c.years - 1) * 12),
      amount: Math.max(0, cost * c.share - c.aid),
      index: g.index === 'inflation' ? 'college' : g.index,
    }
  }
  if ((g.kind === 'house' || g.kind === 'second-home') && g.house) {
    // The need is the down payment and closing costs; the price grows with home prices [FR-GOAL-4].
    return {
      ...g,
      amount: g.amount * (g.house.downPct + g.house.closingPct),
      index: g.dollars === 'nominal' ? 'none' : 'home',
      ...(g.house.appreciation ? { index: g.house.appreciation.mean } : {}),
    }
  }
  // A repair reserve's needs are its components' (its own amount isn't used) [FR-GOAL-18].
  if (g.repairs) return { ...g, amount: 0 }
  if (g.pledge) {
    // A total spread over the years, or the amount each year [FR-GOAL-23].
    const start = g.date ? parseYM(g.date) : null
    if (start === null) return g
    const years = g.pledge.years
    return {
      ...g,
      amount: g.pledge.total !== undefined ? g.pledge.total / years : g.amount,
      every: 1,
      end: formatYM(start + (years - 1) * 12),
    }
  }
  // Gift bunching is about yearly gifts: ten years of them unless the goal says otherwise [FR-GOAL-26].
  if (g.bunching && g.date && !g.end && g.every === undefined)
    return { ...g, end: formatYM(parseYM(g.date) + 9 * 12 + 11) }
  // Legacy and windfall giving have no dated needs of their own.
  if (g.legacy || g.windfall) return { ...g, amount: 0 }
  if (g.homeProject && g.homeProject.loanShare > 0) {
    // The home equity loan pays the rest [FR-GOAL-17].
    return { ...g, amount: g.amount * (1 - g.homeProject.loanShare) }
  }
  if (g.vehicle && g.vehicle.loanShare > 0) {
    // The loan pays the rest of each purchase [FR-GOAL-8, D: OQ-BLD-16].
    return { ...g, amount: g.amount * (1 - g.vehicle.loanShare) }
  }
  if (g.kind === 'k12' && g.k12) {
    const k = g.k12
    const startYM = g.date ? parseYM(g.date) : child ? ym(child.year + 5 + k.startGrade, 8) : null
    if (startYM === null) return g
    return {
      ...g,
      date: formatYM(startYM),
      every: 1,
      end: formatYM(startYM + Math.max(0, k.endGrade - k.startGrade) * 12),
    }
  }
  return g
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
  /** A ledger account behind it: a goal may name it as its funding account (P15.8). */
  ledgerAcctId?: string | undefined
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
  accounts: readonly (GoalAccount & { goalOnly?: boolean })[],
): EngineGoal[] {
  const homeRate = scenario.home?.appreciation.mean ?? 0.03
  const find = (ref: string) => {
    const i = accounts.findIndex((a) => a.id === ref || a.label === ref)
    return i >= 0 ? i : accounts.findIndex((a) => a.ledgerAcctId === ref)
  }
  const goals = scenario.goals
    .filter((g) => g.included)
    .map((raw, index): EngineGoal => {
      const g = resolveKind(raw, people, baseYM)
      let needs = goalNeeds(g, people, baseYM, endYear)
      // A travel phase starts at the hand-off unless dated, and steps down at an age [FR-GOAL-30].
      if (g.travel) {
        const start = goalDate(g, people) ?? people.handOff ?? null
        const step =
          g.travel.stepDownAge !== undefined
            ? ageMonth(people, g.atAge?.person ?? 'person1', g.travel.stepDownAge)
            : null
        needs =
          start === null
            ? new Float64Array(needs.length)
            : travelNeeds(g, start, goalEnd(g, people), step, baseYM, endYear)
      }
      // A reserve to hold has no needs.
      if (g.reserveTarget) needs = new Float64Array(needs.length)
      // A new child's yearly costs and gifts to adult children add to the goal's needs [FR-GOAL-9, FR-GOAL-15].
      for (const extra of [
        g.newChild ? childNeeds(g, baseYM, endYear) : null,
        g.gifts ? giftNeeds(g, baseYM, endYear) : null,
        g.repairs ? repairNeeds(g, scenario, baseYM, endYear) : null,
      ])
        if (extra) for (let i = 0; i < needs.length; i++) needs[i]! += extra[i] ?? 0
      let first: number | null = null
      let last: number | null = null
      for (let i = 0; i < needs.length; i++) {
        if (needs[i]! <= 0) continue
        first ??= ymYear(baseYM) + i
        last = ymYear(baseYM) + i
      }
      const fund = g.funding.map(find).find((i) => i >= 0) ?? -1
      const c = g.contribution
      // 529 withdrawals for K–12 tuition are tax-free only up to the yearly cap [FR-GOAL-12, D: OQ-BLD-23].
      let reserveCap: Float64Array | null = null
      if (g.kind === 'k12' && fund >= 0 && accounts[fund]!.goalOnly) {
        reserveCap = new Float64Array(needs.length)
        for (let i = 0; i < needs.length; i++) reserveCap[i] = education529Rules.k12Cap(ymYear(baseYM) + i)
      }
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
        // A repair reserve saved for as it goes is funded steadily: each component's cost over its life [FR-GOAL-18].
        contribution:
          g.repairs && fund >= 0 && c.plan === 'required'
            ? { plan: 'fixed', yearly: repairFunding(g), percent: 0 }
            : {
                // 'budget' arrives as 'fixed' from `assemblePlan`; read alike if it doesn't.
                plan: fund < 0 ? 'none' : c.plan === 'budget' ? 'fixed' : c.plan,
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
        reserveCap,
        target: reserveTarget(g, goalDate(g, people)),
        legacy: raw.legacy ? { amount: raw.amount, hardFloor: raw.legacy.hardFloor } : null,
        windfallShare: g.windfall?.share ?? 0,
        bunchYears: g.bunching?.years ?? 1,
        childPot: g.childAccount ? { balance: g.childAccount.balance, rate: g.childAccount.return } : null,
        setAside: g.setAside ?? null,
      }
    })
  // A funding account's balance is the starting point of the goals it funds, in funding order, each up to its total
  // need in base-date dollars.
  const left = accounts.map((a) => a.balance)
  for (const g of fundingOrder(goals)) {
    if (g.fund < 0) continue
    // A reserve to hold sets aside up to its amount; other goals up to their needs.
    const total = g.target ? g.target.amount : g.needs.reduce((s, x) => s + x, 0)
    // An earmark's balance is what's set aside for it in the account; the rest of the account isn't the goal's.
    const take = Math.min(left[g.fund]!, total, g.setAside ?? Number.POSITIVE_INFINITY)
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
