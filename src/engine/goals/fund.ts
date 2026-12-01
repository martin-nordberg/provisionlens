import { addToTaxable, sellTaxable } from '../accounts/taxable.ts'
import type { YM } from '../core/dates.ts'
import { type EngineGoal, expectedFactor, fundingOrder, growthFactor } from './model.ts'

// Funding goals along one simulated path [FR-GOAL-1, FR-GOAL-10, FR-GOAL-37, FR-GOAL-38, FR-GOAL-39, FR-RET-9]:
// - Each goal's reserve is money set aside in its funding account. While anyone works, the waterfall adds to it at
//   the goal's step (its contribution plan sets how much); in retirement goals receive nothing [FR-GOAL-37].
// - When a need falls due, the reserve pays first; the rest is added to the year's spending, so in a working year it
//   comes out of pay (or savings, in a short year), and in retirement through the withdrawal strategy, with its taxes.
// - Reserved money is kept out of the withdrawal strategy's reach; it's released only when spending can't otherwise
//   be met, nice-to-have and later goals first.
// - A year that still falls short leaves goal spending unpaid: nice-to-have goals first, then must-haves. A path that
//   leaves a must-have unpaid fails [FR-GOAL-39]; nice-to-haves are reported as the chance each is paid in full.
// - As an option, nice-to-have goals are skipped in years the savings are below a threshold [D: OQ-BLD-31].
// Dollars: nominal within the year, real (base-date dollars) in the outcomes.

/** What the tracker needs of an engine account. */
export interface FundAccount {
  kind: string
  balance: number
  basis: number
  /** A 529: only its goals draw it. */
  goalOnly?: boolean
}

export interface DueContext {
  y: number
  yi: number
  price: number
  medical: number
  /** Skip nice-to-have goals this year [D: OQ-BLD-31]. */
  skipNice: boolean
  /** The first month the household is a survivor (null while both live), and the survivor's share of spending. */
  survivorFrom: YM | null
  survivorFraction: number
  /** The spending levers: needs and wants. */
  needScale: number
  wantScale: number
  /** This year's windfalls (bonuses, inheritances, home-sale gains), nominal, for windfall giving [FR-GOAL-25]. */
  windfall?: number
}

export interface DueResult {
  /** The part of the year's needs left after reserves: added to spending. */
  spending: number
  charity: number
  medical: number
  /** Gains realized selling a taxable reserve. */
  gain: number
}

export interface RoomContext {
  y: number
  yi: number
  price: number
  meanInflation: number
  medicalSpread: number
  /** The household's wages and self-employment income this year. */
  pay: number
}

export interface GoalRoom {
  step: 'pledges' | 'must-have-goals' | 'nice-to-have-goals'
  goal: number
  account: number
  room: number
}

/** One year of one goal, for the year rows. */
export interface GoalYear {
  need: number
  paid: number
  /** Reserve at the year's end. */
  reserve: number
  contributed: number
  /** Paid from the reserve this year (nominal). */
  fromReserve: number
  skipped: boolean
}

export interface GoalOutcomes {
  /** Every need paid in full (none skipped). */
  paidInFull: Uint8Array
  /** The share of the needs (real) paid from the goal's own reserve. */
  fromReserve: Float32Array
  /** The reserve (real) at the start of the first year with a need. */
  reserveAtDate: Float32Array
  skipped: Uint16Array
  /** Every must-have goal paid in full [FR-GOAL-10]. */
  mustHavesMet: boolean
}

/** Allowed shortfall on a goal, in real dollars, before it counts as not paid in full. */
const TOLERANCE = 1

export class GoalTracker {
  readonly goals: readonly EngineGoal[]
  readonly reserve: Float64Array
  private readonly order: EngineGoal[]
  private readonly need: Float64Array
  private readonly spendPart: Float64Array
  private readonly unpaid: Float64Array
  private readonly contributed: Float64Array
  private readonly fromReserveNow: Float64Array
  private readonly skippedNow: Uint8Array
  private readonly needReal: Float64Array
  private readonly unpaidReal: Float64Array
  private readonly fromReserveReal: Float64Array
  private readonly reserveAtDate: Float32Array
  private readonly skipped: Uint16Array
  private readonly before: Map<number, number> = new Map()
  private readonly legacyMet: Map<number, boolean> = new Map()
  /** Children's own accounts by goal (nominal): in net worth, not in the household's money [FR-GOAL-29]. */
  readonly pots: Float64Array

  constructor(goals: readonly EngineGoal[]) {
    const n = goals.length
    this.goals = goals
    this.order = fundingOrder(goals)
    this.reserve = Float64Array.from(goals.map((g) => g.startReserve))
    this.need = new Float64Array(n)
    this.spendPart = new Float64Array(n)
    this.unpaid = new Float64Array(n)
    this.contributed = new Float64Array(n)
    this.fromReserveNow = new Float64Array(n)
    this.skippedNow = new Uint8Array(n)
    this.needReal = new Float64Array(n)
    this.unpaidReal = new Float64Array(n)
    this.fromReserveReal = new Float64Array(n)
    this.reserveAtDate = new Float32Array(n).fill(Number.NaN)
    this.skipped = new Uint16Array(n)
    this.pots = Float64Array.from(goals.map((g) => g.childPot?.balance ?? 0))
  }

  /** Deposits what was paid into children's accounts this year, then grows them a year [FR-GOAL-29]. */
  growPots(): void {
    for (const g of this.goals) {
      if (!g.childPot) continue
      const paid = this.need[g.index]! - this.unpaid[g.index]!
      this.pots[g.index] = this.pots[g.index]! * (1 + g.childPot.rate) + paid * Math.sqrt(1 + g.childPot.rate)
    }
  }

  /** Children's own accounts in total (nominal). */
  potTotal(): number {
    let t = 0
    for (let i = 0; i < this.pots.length; i++) t += this.pots[i]!
    return t
  }

  /** Money reserved for goals in account `i`. */
  earmarked(i: number): number {
    let s = 0
    for (const g of this.goals) if (g.fund === i) s += this.reserve[g.index]!
    return s
  }

  /** This year's needs: each paid from its reserve first, the rest left for spending. */
  due(c: DueContext, accounts: FundAccount[]): DueResult {
    this.need.fill(0)
    this.spendPart.fill(0)
    this.unpaid.fill(0)
    this.contributed.fill(0)
    this.fromReserveNow.fill(0)
    this.skippedNow.fill(0)
    const out: DueResult = { spending: 0, charity: 0, medical: 0, gain: 0 }
    for (const g of this.goals) {
      // A reserve to hold is measured in its target year [FR-GOAL-33].
      if (g.target && c.y === g.target.year) this.reserveAtDate[g.index] = this.reserve[g.index]! / c.price
      // Windfall giving: a share of the year's windfalls, given as they come (in today's dollars, so it grows with the
      // price level below).
      const gift = g.windfallShare > 0 ? (g.windfallShare * (c.windfall ?? 0)) / c.price : 0
      const base = (g.needs[c.yi] ?? 0) + gift
      if (base <= 0) continue
      if (c.y === g.firstNeedYear) this.reserveAtDate[g.index] = this.reserve[g.index]! / c.price
      let nominal = base * growthFactor(g.growth, c.yi, c.price, c.medical)
      if (g.scale) nominal *= g.scale === 'need' ? c.needScale : c.wantScale
      if (g.perPerson && c.survivorFrom !== null) nominal *= survivorShare(g, c)
      if (!g.must && c.skipNice) {
        this.skippedNow[g.index] = 1
        this.skipped[g.index]!++
        this.needReal[g.index]! += nominal / c.price
        this.unpaidReal[g.index]! += nominal / c.price
        continue
      }
      this.need[g.index] = nominal
      let fromReserve = 0
      if (g.fund >= 0) {
        const a = accounts[g.fund]!
        fromReserve = Math.min(
          this.reserve[g.index]!,
          nominal,
          Math.max(0, a.balance),
          g.reserveCap?.[c.yi] ?? Infinity,
        )
        if (fromReserve > 0) {
          if (a.kind === 'taxable') out.gain += sellTaxable(a, fromReserve).gain
          else a.balance -= fromReserve
          this.reserve[g.index]! -= fromReserve
        }
      }
      this.fromReserveReal[g.index]! += fromReserve / c.price
      this.fromReserveNow[g.index] = fromReserve
      // After its last need, whatever is left in the reserve is free money in its account again.
      if (c.y >= (g.lastNeedYear ?? 0)) this.reserve[g.index] = 0
      this.needReal[g.index]! += nominal / c.price
      const rest = nominal - fromReserve
      this.spendPart[g.index] = rest
      out.spending += rest
      if (g.deductible === 'charity') out.charity += this.deduction(g, c, nominal)
      else if (g.deductible === 'medical') out.medical += nominal
    }
    return out
  }

  /**
   * The charitable deduction for this year's gifts [FR-GOAL-26, D: OQ-BLD-29]: the year's own, or with bunching, the
   * next N years' gifts in the first year of each block and none in the others.
   */
  private deduction(g: EngineGoal, c: DueContext, nominal: number): number {
    if (g.bunchYears <= 1 || g.firstNeedYear === null) return nominal
    const k = c.y - g.firstNeedYear
    if (k % g.bunchYears !== 0) return 0
    const f = nominal / (g.needs[c.yi] ?? 1)
    let total = 0
    for (let i = c.yi; i < Math.min(g.needs.length, c.yi + g.bunchYears); i++) total += g.needs[i]! * f
    return total
  }

  /** Legacy goals are met when the path ends with at least their amount, after tax (base-date dollars) [FR-GOAL-24]. */
  settleLegacy(terminalReal: number): boolean {
    let floorMissed = false
    for (const g of this.goals) {
      if (!g.legacy) continue
      const met = terminalReal >= g.legacy.amount
      this.legacyMet.set(g.index, met)
      if (!met && g.legacy.hardFloor) floorMissed = true
    }
    return floorMissed
  }

  /** Keeps every account's reserves within its balance (withdrawals or losses may have taken some). */
  clamp(accounts: FundAccount[]): void {
    for (let i = 0; i < accounts.length; i++) {
      const held = this.earmarked(i)
      const bal = Math.max(0, accounts[i]!.balance)
      if (held <= bal + 1e-9 || held <= 0) continue
      const f = bal / held
      for (const g of this.goals) if (g.fund === i) this.reserve[g.index]! *= f
    }
  }

  /**
   * Releases reserved money toward a shortfall, nice-to-have and later goals first; returns what it covered and adds
   * each account's release to `drawn`.
   */
  release(shortfall: number, accounts: FundAccount[], drawn: number[]): number {
    let left = shortfall
    for (const g of [...this.order].reverse()) {
      if (left <= 1e-9) break
      if (g.fund < 0) continue
      const a = accounts[g.fund]!
      // A 529 pays only its own goals.
      if (a.goalOnly) continue
      const take = Math.min(left, this.reserve[g.index]!, Math.max(0, a.balance))
      if (take <= 0) continue
      if (a.kind === 'taxable') sellTaxable(a, take)
      else a.balance -= take
      this.reserve[g.index]! -= take
      drawn[g.fund] = (drawn[g.fund] ?? 0) + take
      left -= take
    }
    return shortfall - left
  }

  /** Leaves the year's remaining shortfall unpaid on goal spending: nice-to-haves first, later goals before earlier. */
  settle(shortfall: number, price: number): void {
    let left = shortfall
    if (left <= 1e-9) return
    // Nice-to-haves first; within each, the goals funded last go unpaid first.
    const order = [...this.order].reverse().sort((a, b) => Number(a.must) - Number(b.must))
    for (const g of order) {
      if (left <= 1e-9) break
      const part = Math.min(left, this.spendPart[g.index]!)
      if (part <= 0) continue
      this.unpaid[g.index]! += part
      this.unpaidReal[g.index]! += part / price
      left -= part
    }
  }

  /** How much each goal's reserve can take this year from the waterfall (working years only) [FR-GOAL-38]. */
  rooms(c: RoomContext): GoalRoom[] {
    const out: GoalRoom[] = []
    for (const g of this.order) {
      if (g.fund < 0 || g.contribution.plan === 'none') continue
      if (!g.target && (g.lastNeedYear === null || g.lastNeedYear <= c.y)) continue
      // A reserve to hold aims at its amount, grown with its index; it's topped up while anyone works.
      const aim = g.target ? g.target.amount * growthFactor(g.growth, c.yi, c.price, c.price) : this.futureNeed(g, c)
      const gap = Math.max(0, aim - this.reserve[g.index]!)
      if (gap <= 0) continue
      let room = 0
      const p = g.contribution
      if (p.plan === 'fixed') room = p.yearly * c.price
      else if (p.plan === 'percent') room = p.percent * c.pay
      else room = g.target ? gap / Math.max(1, g.target.year - c.y) : this.required(g, c, gap)
      room = Math.min(room, gap)
      if (room <= 0) continue
      out.push({
        step: g.pledge ? 'pledges' : g.must ? 'must-have-goals' : 'nice-to-have-goals',
        goal: g.index,
        account: g.fund,
        room,
      })
    }
    return out
  }

  /** The waterfall put `amount` into the goal's account. */
  credit(goal: number, amount: number, accounts: FundAccount[]): void {
    const g = this.goals[goal]!
    const a = accounts[g.fund]!
    if (a.kind === 'taxable') addToTaxable(a, amount)
    else a.balance += amount
    this.reserve[goal]! += amount
    this.contributed[goal]! += amount
  }

  /** Records funding accounts' balances before the year's returns. */
  beforeReturns(accounts: FundAccount[]): void {
    this.before.clear()
    for (const g of this.goals) if (g.fund >= 0) this.before.set(g.fund, accounts[g.fund]!.balance)
  }

  /** Grows each reserve with its account's return. */
  afterReturns(accounts: FundAccount[]): void {
    for (const g of this.goals) {
      const b = g.fund >= 0 ? this.before.get(g.fund) : undefined
      if (b === undefined || b <= 0) continue
      this.reserve[g.index]! *= Math.max(0, accounts[g.fund]!.balance / b)
    }
    this.clamp(accounts)
  }

  /** This year's figures per goal (nominal). */
  yearRows(): GoalYear[] {
    return this.goals.map((g) => ({
      need: this.need[g.index]!,
      paid: this.need[g.index]! - this.unpaid[g.index]!,
      reserve: this.reserve[g.index]!,
      contributed: this.contributed[g.index]!,
      fromReserve: this.fromReserveNow[g.index]!,
      skipped: this.skippedNow[g.index] === 1,
    }))
  }

  outcomes(): GoalOutcomes {
    const n = this.goals.length
    const paidInFull = new Uint8Array(n)
    const fromReserve = new Float32Array(n)
    let mustHavesMet = true
    for (const g of this.goals) {
      const i = g.index
      let full = this.unpaidReal[i]! <= TOLERANCE && this.skipped[i] === 0
      fromReserve[i] = this.needReal[i]! > 0 ? Math.min(1, this.fromReserveReal[i]! / this.needReal[i]!) : 1
      if (g.legacy) {
        // A legacy is met or not at the end; a soft target doesn't count toward the must-haves [D: OQ-BLD-28].
        full = this.legacyMet.get(i) ?? false
        fromReserve[i] = full ? 1 : 0
        paidInFull[i] = full ? 1 : 0
        if (g.legacy.hardFloor && !full) mustHavesMet = false
        continue
      }
      if (g.target) {
        // Reached when the reserve at its year is (within 1%) its amount.
        const at = this.reserveAtDate[i]!
        fromReserve[i] = Number.isNaN(at) || g.target.amount <= 0 ? 0 : Math.min(1, at / g.target.amount)
        full = fromReserve[i]! >= 0.99
      }
      paidInFull[i] = full ? 1 : 0
      if (g.must && !full) mustHavesMet = false
    }
    return { paidInFull, fromReserve, reserveAtDate: this.reserveAtDate, skipped: this.skipped, mustHavesMet }
  }

  /** The value now (nominal) of the goal's needs after this year, discounted at its fund's expected return. */
  private futureNeed(g: EngineGoal, c: RoomContext): number {
    return futureNeed(g, c.yi, c.price, c.meanInflation, c.medicalSpread)
  }

  /** "What it takes": the level yearly amount, from now until the next need, that closes the gap. */
  private required(g: EngineGoal, c: RoomContext, gap: number): number {
    return levelContribution(g, c.yi, gap, c.meanInflation)
  }
}

/**
 * The value in year index `yi` (nominal, at that year's price level `price`) of the goal's needs after that year,
 * discounted at its fund's expected return, with inflation at its mean from then on.
 */
export function futureNeed(g: EngineGoal, yi: number, price: number, meanInflation: number, medicalSpread: number) {
  const r = planningRate(g, meanInflation)
  const now = expectedFactor(g.growth, yi, meanInflation, medicalSpread)
  const actual = growthFactor(g.growth, yi, price, price)
  let pv = 0
  for (let k = yi + 1; k < g.needs.length; k++) {
    const base = g.needs[k]!
    if (base <= 0) continue
    const f = (expectedFactor(g.growth, k, meanInflation, medicalSpread) / now) * actual
    pv += (base * f) / (1 + r) ** (k - yi)
  }
  return pv
}

/** The level yearly amount, from year index `yi` until the goal's next need, whose value now is `gap`. */
export function levelContribution(g: EngineGoal, yi: number, gap: number, meanInflation: number): number {
  let next = yi + 1
  while (next < g.needs.length && g.needs[next]! <= 0) next++
  const n = Math.max(1, next - yi)
  const r = planningRate(g, meanInflation)
  let annuity = 0
  for (let k = 0; k < n; k++) annuity += (1 + r) ** -k
  return gap / annuity
}

/**
 * The return a goal is planned at: its fund's expected return, but no more than inflation. Planning to the need as if
 * the fund only keeps up with inflation leaves most paths fully funded; planning at the expected return would leave
 * half of them short.
 */
export function planningRate(g: EngineGoal, meanInflation: number): number {
  return Math.min(g.expectedReturn, meanInflation)
}

/** The survivor's share of a per-person need this year (FR-EXP-2), by month for yearly needs. */
function survivorShare(g: EngineGoal, c: DueContext): number {
  const from = c.survivorFrom!
  const m0 = c.y * 12
  if (from <= m0) return c.survivorFraction
  if (g.occurrenceMonth !== null) return m0 + g.occurrenceMonth >= from ? c.survivorFraction : 1
  const after = Math.max(0, m0 + 12 - from)
  return (12 - after + after * c.survivorFraction) / 12
}
