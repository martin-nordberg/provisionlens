import type { GoalT, ScenarioT } from '../../../schema/model.ts'
import type { EngineProperty } from '../../accounts/property.ts'
import { levelPayment } from '../../building/loans.ts'
import { parseYM, type YM, ymYear } from '../../core/dates.ts'

// House purchase and second home [FR-GOAL-4, FR-GOAL-19, D: OQ-BLD-8]: a planned home and mortgage that begin at the
// purchase date. The goal's need is the down payment and closing costs (its reserve, or the year's money, pays them);
// the rest is a level-payment mortgage, with PMI while the balance is above 78% of the price (the Homeowners
// Protection Act's automatic cancellation, 12 U.S.C. 4902). Carrying costs (property tax, insurance, maintenance) start
// at purchase. A house purchase stops the rent line; a second home doesn't, and may be sold later.

/** PMI ends when the balance falls to this share of the original price (12 U.S.C. 4902(b)). */
export const PMI_CANCEL_LTV = 0.78
/** Below this down payment a conventional loan carries PMI. */
export const PMI_DOWN = 0.2

export interface PurchasePlan {
  month: YM
  /** Price at purchase, nominal. */
  price: number
  loan: number
  rate: number
  payment: number
  /** PMI per month while the balance is above `pmiUntil`. */
  pmiMonthly: number
  pmiUntil: number
}

export const isHouseGoal = (g: GoalT) => (g.kind === 'house' || g.kind === 'second-home') && g.house !== undefined

/** The home's expected yearly appreciation: the goal's own, else the current home's, else 3%. */
export const homeRate = (g: GoalT, s: { home?: { appreciation: { mean: number } } }) =>
  g.house?.appreciation?.mean ?? s.home?.appreciation.mean ?? 0.03

/** The need at purchase: down payment and closing costs, as a share of the price. */
export const upFrontShare = (g: GoalT) => (g.house ? g.house.downPct + g.house.closingPct : 1)

export function purchasePlan(g: GoalT, s: ScenarioT, baseYM: YM): PurchasePlan | null {
  const h = g.house
  if (!h || !g.date) return null
  const month = parseYM(g.date)
  // Grown by whole years from the base year, as the goal's need is.
  const years = ymYear(month) - ymYear(baseYM)
  const price = g.dollars === 'nominal' ? g.amount : g.amount * (1 + homeRate(g, s)) ** years
  const loan = price * (1 - h.downPct)
  const n = h.termYears * 12
  return {
    month,
    price,
    loan,
    rate: h.rate,
    payment: loan > 0 ? levelPayment(loan, h.rate, n) : 0,
    pmiMonthly: h.downPct < PMI_DOWN ? (h.pmiRate * loan) / 12 : 0,
    pmiUntil: PMI_CANCEL_LTV * price,
  }
}

/** A planned home for each house or second-home goal, with what it needs to begin at purchase. */
export function goalProperties(s: ScenarioT, baseYM: YM): { property: EngineProperty; rentLine: string | null }[] {
  const out: { property: EngineProperty; rentLine: string | null }[] = []
  for (const g of s.goals) {
    if (!g.included || !isHouseGoal(g)) continue
    const plan = purchasePlan(g, s, baseYM)
    if (!plan) continue
    const h = g.house!
    // Carrying costs in today's dollars, indexed by inflation from the base date.
    const today = g.amount
    const tax = today * h.propertyTaxRate
    const carrying = tax + today * h.maintenanceRate + h.insurance
    out.push({
      property: {
        label: g.name,
        primaryResidence: g.kind === 'house',
        mortgage: null,
        value: 0,
        basis: 0,
        mean: homeRate(g, s),
        sd: h.appreciation?.sd ?? s.home?.appreciation.sd ?? 0.06,
        carrying,
        carryingReplacement: carrying,
        propertyTax: tax,
        propertyTaxReplacement: tax,
        rent: 0,
        sale: {
          mode: h.sellAt ? 'planned' : 'none',
          month: h.sellAt ? parseYM(h.sellAt) : null,
          floor: 0,
          costPct: h.sellingCostPct,
          replacement: 0,
        },
        inheritance: null,
        sellOnReceipt: false,
        purchase: plan,
      },
      rentLine: g.kind === 'house' ? (h.rentLine ?? null) : null,
    })
  }
  return out
}
