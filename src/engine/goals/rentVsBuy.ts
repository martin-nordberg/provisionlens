import type { EngineHousehold, PlanScenarioT, ScenarioT } from '../../schema/model.ts'
import { amortize, levelPayment } from '../building/loans.ts'
import { homeRate, isHouseGoal, PMI_CANCEL_LTV, PMI_DOWN } from './kinds/house.ts'

// Rent vs. buy [FR-GOAL-41, D: OQ-BLD-8, D: OQ-BLD-38, RPT-BLD-10].
// - The full comparison is a pair of scenarios generated from the house goal: buying (the plan as it is) and renting
//   (the goal removed, so its down payment and closing costs stay invested and the rent line continues). Both run
//   through the full engine and Monte Carlo, taxes included (mortgage interest and property tax count only when
//   itemizing beats the standard deduction).
// - The quick comparison is a fixed-return model, year by year: the buyer pays the down payment, closing costs, the
//   mortgage and the carrying costs and owns the home (less selling costs); the renter invests what the buyer paid up
//   front and, each year, whichever side pays less invests the difference. No taxes. It gives the break-even year and
//   its sensitivity to home appreciation, rent growth and returns.

export interface RentVsBuyInputs {
  price: number
  downPct: number
  closingPct: number
  rate: number
  termYears: number
  /** Yearly PMI as a share of the loan while the balance is above 78% of the price. */
  pmiRate: number
  propertyTaxRate: number
  maintenanceRate: number
  /** First-year insurance, growing with inflation. */
  insurance: number
  appreciation: number
  /** First-year rent (yearly), growing at `rentGrowth`. */
  rent: number
  rentGrowth: number
  inflation: number
  /** The return on money invested instead. */
  investReturn: number
  sellingCostPct: number
  years: number
}

export interface RentVsBuyYear {
  year: number
  ownerCost: number
  rent: number
  homeValue: number
  balance: number
  /** Net worth if buying: the home less selling costs and the loan, plus the buyer's investments. */
  buy: number
  /** Net worth if renting: the renter's investments. */
  rentNetWorth: number
}

export interface RentVsBuyResult {
  years: RentVsBuyYear[]
  /** The first year buying is ahead (null within the horizon if never). */
  breakEven: number | null
}

/** The fixed-return comparison, years 1 to `years` (year 0 is the purchase). */
export function rentVsBuy(i: RentVsBuyInputs): RentVsBuyResult {
  const loan = i.price * (1 - i.downPct)
  const payment = loan > 0 ? levelPayment(loan, i.rate, i.termYears * 12) : 0
  const schedule = amortize({ balance: loan, annualRate: i.rate, payment }, i.years * 12)
  let renter = i.price * (i.downPct + i.closingPct)
  let owner = 0
  let balance = loan
  const out: RentVsBuyYear[] = []
  let breakEven: number | null = null
  for (let y = 1; y <= i.years; y++) {
    const valueStart = i.price * (1 + i.appreciation) ** (y - 1)
    const startBalance = balance
    let paid = 0
    for (let m = (y - 1) * 12; m < y * 12; m++) {
      const row = schedule[m]
      if (!row) break
      paid += row.interest + row.principal
      balance = row.balance
    }
    const pmi = i.downPct < PMI_DOWN && startBalance > PMI_CANCEL_LTV * i.price ? i.pmiRate * loan : 0
    const ownerCost =
      paid + pmi + valueStart * (i.propertyTaxRate + i.maintenanceRate) + i.insurance * (1 + i.inflation) ** (y - 1)
    const rent = i.rent * (1 + i.rentGrowth) ** (y - 1)
    renter *= 1 + i.investReturn
    owner *= 1 + i.investReturn
    if (ownerCost > rent) renter += ownerCost - rent
    else owner += rent - ownerCost
    const homeValue = i.price * (1 + i.appreciation) ** y
    const buy = homeValue * (1 - i.sellingCostPct) - balance + owner
    out.push({ year: y, ownerCost, rent, homeValue, balance, buy, rentNetWorth: renter })
    if (breakEven === null && buy >= renter) breakEven = y
  }
  return { years: out, breakEven }
}

export interface Sensitivity {
  factor: 'appreciation' | 'rentGrowth' | 'investReturn'
  label: string
  change: number
  breakEven: number | null
}

/** The break-even year with each factor a point lower and higher. */
export function rentVsBuySensitivity(i: RentVsBuyInputs, step = 0.01): Sensitivity[] {
  const factors = [
    ['appreciation', 'Home appreciation'],
    ['rentGrowth', 'Rent growth'],
    ['investReturn', 'Investment return'],
  ] as const
  return factors.flatMap(([factor, label]) =>
    [-step, step].map((change) => ({
      factor,
      label,
      change,
      breakEven: rentVsBuy({ ...i, [factor]: i[factor] + change }).breakEven,
    })),
  )
}

/** The quick comparison's inputs from a house goal: its price, loan and costs, and the rent line it stops. */
export function inputsFromGoal(s: PlanScenarioT, goalId: string, years = 30): RentVsBuyInputs | null {
  const g = s.goals.find((x) => x.id === goalId)
  if (!g || !isHouseGoal(g)) return null
  const h = g.house!
  const rentLine = [...s.expenses.items, ...s.expenses.discretionary].find((e) => e.label === h.rentLine)
  const fund = s.accounts.find((a) => g.funding.includes(a.id ?? '') || g.funding.includes(a.label ?? ''))
  const fundReturn =
    fund && fund.type !== 'cash' ? (fund.return.mean ?? 0.06) : fund?.type === 'cash' ? fund.rate : 0.06
  const inflation = s.assumptions.inflation.mean
  const rentGrowth =
    h.rentGrowth ??
    (typeof rentLine?.indexing === 'number' ? rentLine.indexing : rentLine?.indexing === 'none' ? 0 : inflation)
  return {
    price: g.amount,
    downPct: h.downPct,
    closingPct: h.closingPct,
    rate: h.rate,
    termYears: h.termYears,
    pmiRate: h.pmiRate,
    propertyTaxRate: h.propertyTaxRate,
    maintenanceRate: h.maintenanceRate,
    insurance: h.insurance,
    appreciation: homeRate(g, s),
    rent: rentLine?.annual ?? 0,
    rentGrowth,
    inflation,
    investReturn: fundReturn,
    sellingCostPct: h.sellingCostPct,
    years,
  }
}

/** Ids of the generated pair for a scenario. */
export const pairIds = (scenarioId: string) => ({ buy: `${scenarioId}~buy`, rent: `${scenarioId}~rent` })

/**
 * The pair of scenarios for the full comparison [D: OQ-BLD-38]: buying (the scenario as it is) and renting (the house
 * goal removed: no purchase, the rent continues, the down payment stays in its fund). A rent growth on the goal sets
 * the rent line's growth in both.
 */
export function rentVsBuyFile(file: EngineHousehold, scenarioId: string, goalId: string): EngineHousehold {
  const s = file.scenarios.find((x) => x.id === scenarioId)!
  const g = s.goals.find((x) => x.id === goalId)
  const growth = g?.house?.rentGrowth
  const withRent = (x: ScenarioT): ScenarioT =>
    growth === undefined
      ? x
      : {
          ...x,
          expenses: {
            ...x.expenses,
            items: x.expenses.items.map((e) => (e.label === g?.house?.rentLine ? { ...e, indexing: growth } : e)),
          },
        }
  const ids = pairIds(scenarioId)
  const buy: ScenarioT = withRent({ ...s, id: ids.buy, name: `${s.name}: buy` })
  const rent: ScenarioT = withRent({
    ...s,
    id: ids.rent,
    name: `${s.name}: rent`,
    goals: s.goals.filter((x) => x.id !== goalId),
  })
  return { ...file, scenarios: [...file.scenarios, buy, rent] }
}

/** The first year from `from` on in which the buy series is at least the rent series. */
export function breakEvenYear(
  buy: readonly { year: number; value: number }[],
  rent: readonly { year: number; value: number }[],
  from: number,
): number | null {
  const r = new Map(rent.map((x) => [x.year, x.value]))
  for (const b of buy) {
    if (b.year < from) continue
    const v = r.get(b.year)
    if (v !== undefined && b.value >= v) return b.year
  }
  return null
}
