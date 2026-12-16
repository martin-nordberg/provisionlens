// One simulated path for one claiming date [FR-SIM-1..4]. Annual steps with monthly precision for benefits,
// earnings test, deaths and dated items. Order within a year follows FR-SIM-3.

import { additionalTaxRate, annuityGain, withdrawDeferredAnnuity } from '../accounts/deferredAnnuity.ts'
import { beforeEarlyAge, drawRoth, earlyDistributionRate } from '../accounts/earlyDistributions.ts'
import { inheritedRules, inheritedScheduled } from '../accounts/inheritedIra.ts'
import { makeMortgage, mortgageBalance, mortgageInterestInYear, mortgagePaidInYear } from '../accounts/mortgage.ts'
import { sellProperty } from '../accounts/property.ts'
import { lifetimeRmd, rmdStartYear } from '../accounts/rmd.ts'
import { addToTaxable, sellTaxable } from '../accounts/taxable.ts'
import { waterfallDestinations } from '../building/destinations.ts'
import { qualifiedBusinessIncome, selfEmploymentTax } from '../building/selfEmployment.ts'
import { hasWork } from '../building/wages.ts'
import { runWaterfall } from '../building/waterfall.ts'
import { type SavingResult, savingFromPay } from '../building/yearSaving.ts'
import { annuitize, annuityForYear } from '../cashflow/annuities.ts'
import { earningsForYear, expenseForYear, incomeForYear } from '../cashflow/expenses.ts'
import { type HealthcareCost, healthcareCost } from '../cashflow/healthcare.ts'
import { formatYM, type YM, ym, ymYear } from '../core/dates.ts'
import type { Amount, TraceData, YearTrace } from '../explain/trace.ts'
import { type GoalOutcomes, GoalTracker, type GoalYear } from '../goals/fund.ts'
import { dependentsInYear } from '../household/dependents.ts'
import type { EngineAccount, Prepared } from '../model/prepare.ts'
import { claimsOf } from '../recommend/claims.ts'
import { type FilingStatus, federalRules, limitRules, medicareRules, ssaRules } from '../rules/tables.ts'
import { earningsTest } from '../ss/earningsTest.ts'
import { monthlyBenefit, ownBenefitFactor } from '../ss/ownBenefit.ts'
import { truncDime } from '../ss/pia.ts'
import { spousalExcess, survivorBenefit } from '../ss/spouse.ts'
import { bracketTop, type FederalTaxInput, federalEvaluator, type federalTax } from '../tax/federal.ts'
import { filingStatus } from '../tax/filingStatus.ts'
import { irmaaTier } from '../tax/irmaa.ts'
import { deductibleInterestShare, type ItemizedInput } from '../tax/itemized.ts'
import { personalPropertyTax } from '../tax/property.ts'
import type { StateTaxResult } from '../tax/state/parameterized.ts'
import { type FundingSources, fundConversionTax, fundingCapacity } from '../withdraw/conversionFunding.ts'
import {
  noDelta,
  ordinaryRoom,
  type SolverAccount,
  type Strategy,
  solveWithdrawals,
  type TaxDelta,
  type TaxOutcome,
  taxDelta,
} from '../withdraw/solver.ts'
import { grownAmount, type InheritanceDraw } from './inheritance.ts'

export type PathDraws = {
  /** Inflation for each simulated year (index = year - baseYear). */
  inflation: Float64Array
  /** Nominal return per account per year, before fees. */
  returns: Float64Array[]
  /** Last month each person is alive: [primary, spouse]. */
  deathMonth: [YM, YM]
  /** Arrival month and receipt of each inheritance [FR-INH-3]. */
  inheritances?: InheritanceDraw[]
  /** Nominal appreciation per property per year [FR-ACC-7]. */
  propertyReturns?: Float64Array[]
}

export type YearRow = {
  year: number
  ages: [number, number]
  alive: [boolean, boolean]
  status: FilingStatus
  price: number
  ss: [number, number]
  earnings: number
  otherIncome: number
  investmentIncome: number
  rmd: number
  inheritedDistributions: number
  required: number[]
  withdrawals: number[]
  expenses: number
  healthcare: number
  irmaa: number
  hsaMedical: number
  agi: number
  magi: number
  taxableIncome: number
  /** Federal deduction used (standard or itemized, plus the senior deduction) [FR-TAX-6]. */
  deduction: number
  itemizing: boolean
  federalTax: number
  /** State income tax, for the year's state of residence [FR-TAX-9]. */
  stateTax: number
  /** The year's state of residence [FR-TAX-11]. */
  state: string
  payrollTax: number
  totalTax: number
  shortfall: number
  surplus: number
  endBalances: number[]
  liquid: number
  monthsWithheld: number
  /** Inheritances received (nominal) [FR-INH-5]. */
  inheritances?: number
  /** Accounts annuitized this year: the money moved out in the first payment's month, and the payment it buys. */
  annuitized?: Annuitized[]
  /** Roth conversions [FR-WD-4]. */
  conversions?: number
  /** Home and kept real estate, net of selling costs and the mortgage balance. */
  homeEquity?: number
  /** Mortgage payments and carrying costs of the home and kept real estate (included in expenses). */
  housing?: number
  /** Saving from pay: the household's own contributions and the employer's [FR-BLD-2]. */
  contributions?: number
  employerContributions?: number
  /** What the year's IRS limits did to saving from pay, such as a share of pay that outgrew the 402(g) limit (P15.7). */
  savingWarnings?: string[]
  /** In a year with wages, what was drawn from savings to cover a shortfall (flagged when above zero) [FR-BLD-4]. */
  savingsDrawn?: number
  /** In a year with wages, everything saved: contributions, the employer's and the waterfall's (FR-BLD-5). */
  saved?: number
  /** What's owed on the mortgage at the year's end. */
  mortgageBalance?: number
  /** Payments on debts other than the mortgage (included in expenses), and what's owed at the year's end. */
  debtPayments?: number
  debtBalance?: number
  /** Each goal's need, what was paid, its reserve at the year's end and what was saved toward it (nominal). */
  goals?: GoalYear[]
  /** Children's own accounts at the year's end: in net worth, not in liquid savings [FR-GOAL-29]. */
  childAccounts?: number
  /** In a working year: the surplus by waterfall step, with the employer's match (RPT-BLD-3). */
  allocations?: Partial<Record<string, number>>
  /** In a working year: each adult's use of the deferral, IRA and HSA limits (RPT-BLD-8). */
  limits?: LimitUse[]
  // Plans with working years only (ssmodel's rows stay as they were) [FR-BLD-5, D: OQ-UI-16]:
  /** Each adult's wages, and net self-employment profit [FR-BLD-1, FR-BLD-8]. */
  wages?: [number, number]
  seProfit?: [number, number]
  /** The self-employment tax (part of payrollTax) [FR-BLD-9]. */
  seTax?: number
  /** Interest paid on the mortgages and on other debts [FR-GOAL-5, FR-GOAL-6]. */
  mortgageInterest?: number
  debtInterest?: number
  /**
   * Traditional saving that lowered the year's taxable income (401(k) deferrals, deductible contributions, HSA deposits
   * and the waterfall's deductible steps), and how much lower the federal and state tax was for it. Recorded rows only.
   */
  preTaxSaving?: number
  taxSavedByPreTax?: number
}

/** An account annuitized [FR-RET-11]: the annuity, the month, the amount moved, and the monthly payment it buys. */
export interface Annuitized {
  label: string
  account: number
  month: string
  amount: number
  monthly: number
}

export interface LimitUse {
  person: 0 | 1
  kind: 'deferral' | 'ira' | 'hsa'
  used: number
  limit: number
}

/**
 * Each adult's use of the year's limits after saving from pay and the waterfall [RPT-BLD-8, FR-BLD-2]: elective
 * deferrals against 402(g) with the catch-up for their age, IRA contributions against the IRA limit (with catch-up),
 * and HSA contributions against what the HSA limit allowed.
 */
function limitUse(
  saving: SavingResult,
  L: ReturnType<typeof limitRules.params>['value'],
  waterfallTo: ReadonlyMap<number, number>,
  ages: readonly [number, number],
): LimitUse[] {
  const out: LimitUse[] = []
  const r = saving.room
  for (const p of [0, 1] as const) {
    const plans = r.plans.filter((x) => x.person === p)
    if (plans.length > 0) {
      const age = ages[p]
      const catchUp = age >= 60 && age <= 63 ? L.catchUp6063 : age >= 50 ? L.catchUp : 0
      const limit = L.deferral + catchUp
      const accounts = new Set(plans.flatMap((x) => [x.account, x.rothAccount]))
      let extra = 0
      for (const a of accounts) extra += waterfallTo.get(a) ?? 0
      out.push({ person: p, kind: 'deferral', used: Math.min(limit, limit - r.deferral[p] + extra), limit })
    }
    const iras = r.iras.filter((x) => x.person === p)
    if (iras.length > 0) {
      const limit = L.ira + (ages[p] >= 50 ? L.iraCatchUp : 0)
      const left = Math.max(...iras.map((x) => x.room))
      let extra = 0
      for (const x of iras) extra += waterfallTo.get(x.account) ?? 0
      out.push({ person: p, kind: 'ira', used: Math.min(limit, limit - left + extra), limit })
    }
    for (const h of r.hsas.filter((x) => x.person === p)) {
      const fromPay = saving.deposits.get(h.account) ?? 0
      const extra = waterfallTo.get(h.account) ?? 0
      out.push({ person: p, kind: 'hsa', used: fromPay + extra, limit: fromPay + h.room })
    }
  }
  return out
}

export type PathSummary = {
  claim: YM
  lastYear: number
  deathMonth: [YM, YM]
  depletedYear: number | null
  totalShortfallReal: number
  minLiquidReal: number
  terminalNominal: number
  terminalRealAfterTax: number
  lifetimeSsReal: number
  pvSsReal: number
  lifetimeTaxReal: number
  irmaaReal: number
  bequestMet: boolean
  /** Goal outcomes on this path [FR-BLD-5, FR-GOAL-10]; absent without goals. */
  goals?: GoalOutcomes
  /** A legacy goal's hard floor wasn't met: the path counts as a failure [FR-GOAL-24]. */
  legacyFloorMissed?: boolean
}

type PiaState = { last: number; base: number; year: number }

export type PathResult = { summary: PathSummary; rows: YearRow[] | null }

/** Values that depend only on the path (prices, deaths), shared across claiming candidates. */
export type PathCache = {
  expenses: Float64Array
  otherOrdinary: Float64Array
  otherTaxFree: Float64Array
}

export function newPathCache(years: number): PathCache {
  return {
    expenses: new Float64Array(years).fill(Number.NaN),
    otherOrdinary: new Float64Array(years).fill(Number.NaN),
    otherTaxFree: new Float64Array(years).fill(Number.NaN),
  }
}

export type RunOptions = {
  recordRows: boolean
  cache?: PathCache
  /** Capture one year's inputs and intermediate results for "explain a number" [FR-UI-14]. */
  trace?: YearTrace
}

const REAL_DISCOUNT = 0.02
const BOTH = [0, 1] as const
const other = (i: 0 | 1): 0 | 1 => (i === 0 ? 1 : 0)

function cloneAccounts(a: EngineAccount[]): EngineAccount[] {
  return a.map((x) => ({ ...x }))
}

export function runPath(prep: Prepared, claim: YM, draws: PathDraws, opts: RunOptions): PathResult {
  const sc = prep.scenario
  const asm = sc.assumptions
  const [P, S] = prep.people
  const ageP = P.age
  const ageS = S.age
  const accounts = cloneAccounts(prep.accounts)
  const nAcc = accounts.length
  const rows: YearRow[] | null = opts.recordRows ? [] : null
  const magiHistory = new Map<number, number>(prep.priorMagi)
  const [deathP, deathS] = draws.deathMonth
  // The first death that leaves a survivor (a one-adult household has none).
  const firstDeath = prep.people[1].present ? Math.min(deathP, deathS) : Number.POSITIVE_INFINITY
  const meanInfl = asm.inflation.mean
  const fedPolicy = asm.futureTax
  const spread = sc.healthcare.medicalInflationSpread
  const startBal = new Float64Array(nAcc)

  const inflAt = (y: number) => {
    const i = y - prep.baseYear
    return i >= 0 && i < draws.inflation.length ? draws.inflation[i]! : meanInfl
  }
  const colaFn = (payYear: number) => ssaRules.cola(payYear) ?? Math.max(0, inflAt(payYear - 1))
  const cache = opts.cache
  // Per person: monthly own benefit (with any survivor benefit), and the spousal excess on the other's record.
  const monthly = [new Float64Array(12), new Float64Array(12)] as const
  const excess = [new Float64Array(12), new Float64Array(12)] as const
  const required = new Float64Array(nAcc)
  // Each person's claiming month: the searched claim for the claimant, otherwise the one claimed or planned.
  const claims = claimsOf(prep, claim)
  // PIA from an earnings record, updated incrementally while the earnings base is unchanged.
  const piaCache = BOTH.map(() => ({ last: 0, base: Number.NaN, year: Number.NaN })) as [PiaState, PiaState]
  const withheld: [number, number] = [0, 0]

  let price = 1
  let colaIndex = 1 // COLAs payable after the base year
  let depletedYear: number | null = null
  let totalShortfallReal = 0
  let minLiquidReal = Number.POSITIVE_INFINITY
  let lifetimeSsReal = 0
  let pvSsReal = 0
  let lifetimeTaxReal = 0
  let irmaaReal = 0
  let lastYear = prep.baseYear

  // Property state (home and inherited real estate).
  const props = prep.properties
  const propValue = new Float64Array(props.length)
  const propBasis = new Float64Array(props.length)
  const owned = new Uint8Array(props.length)
  for (const [k, pr] of props.entries()) {
    if (pr.inheritance === null && pr.value > 0) {
      owned[k] = 1
      propValue[k] = pr.value
      propBasis[k] = pr.basis
    }
  }
  const annuityRecovered = new Float64Array(prep.annuities.length)
  // Annuities an account pays for, from a first payment on or after the base date [FR-RET-11]: bought on the path, so
  // their payments (scaled by what was there) and carried basis are the path's own, figured after the year's RMDs.
  const fundedLater = prep.annuities.map((an) => an.funding !== undefined && an.start >= prep.baseYM)
  const annuityScale = new Float64Array(prep.annuities.length).fill(1)
  // A deferred annuity's basis carried into its annuity; one already paying before the base date has none known.
  const annuityBasis = prep.annuities.map((an, i) => (an.funding && !fundedLater[i] ? null : an.basis))
  const soldOnce = new Set<number>()
  // Mortgage paid off at a sale (no new mortgage on a replacement home).
  const loanClosed = new Uint8Array(props.length)
  const deductibleExpenses = prep.expenses.filter((e) => e.deductible)
  // Each path's own mortgages: the waterfall's extra principal re-anchors one (P8.4).
  const pathMortgage = props.map((pr) => pr.mortgage)
  const loanBalance = (k: number, m: YM): number => {
    const pr = props[k]!
    const mg = pathMortgage[k]
    if (!mg || loanClosed[k]) return 0
    // A mortgage with extra principal or a refinance runs on its own schedule (balances at each year's end).
    if (pr.mortgageYears) return pr.mortgageYears.get(ymYear(m))?.balance ?? 0
    return mortgageBalance(mg, m)
  }
  /** Payments (with closing costs) and interest on property k's mortgage in year y. */
  const mortgageYear = (k: number, y: number): { paid: number; interest: number } => {
    const pr = props[k]!
    const mg = pathMortgage[k]
    if (!mg || loanClosed[k]) return { paid: 0, interest: 0 }
    if (pr.mortgageYears) {
      const b = pr.mortgageYears.get(y)
      return b ? { paid: b.paid + b.closingCosts, interest: b.interest } : { paid: 0, interest: 0 }
    }
    // A mortgage taken out at a purchase pays from the month after.
    const from = pr.purchase ? mg.asOf + 1 : prep.baseYM
    return {
      paid: mortgagePaidInYear(mg, y, from),
      interest: mortgageInterestInYear(mg, y, from),
    }
  }
  // Debts other than the mortgage run month by month on this path's own copy [FR-GOAL-5, FR-GOAL-7].
  const debtBook = prep.debts.book.clone()
  // Goals' reserves and outcomes on this path [FR-GOAL-1, FR-GOAL-37, FR-GOAL-38].
  const goals = prep.goals.length > 0 ? new GoalTracker(prep.goals) : null
  const skipNiceBelow = sc.goalSettings.skipNiceBelow

  for (let y = prep.baseYear; y <= prep.endYear; y++) {
    const m0 = ym(y, 1)
    const m11 = ym(y, 12)
    if (deathP < m0 && deathS < m0) break
    lastYear = y
    const yi = y - prep.baseYear
    // Trace capture for one year (explain a number); null in every other year and in Monte Carlo runs.
    const td: Partial<TraceData> | null = opts.trace?.year === y ? { year: y, price, status: 'mfj' } : null
    if (y > prep.baseYear) colaIndex *= 1 + colaFn(y)
    const deps = dependentsInYear(prep.dependents, y)
    const status: FilingStatus = filingStatus({
      bothAlive: deathP >= m0 && deathS >= m0,
      qualifyingPerson: deps.qualifyingPerson,
    })
    const medical = price * (1 + spread) ** yi
    const fedFactor = price * (1 + meanInfl) ** (prep.baseYear - federalRules.latestYear)
    const medFactor = price * (1 + meanInfl) ** (prep.baseYear - medicareRules.latestYear)
    const medPremiumFactor = medical * (1 + meanInfl + spread) ** (prep.baseYear - medicareRules.latestYear)
    const medicare = medicareRules.params(y, medFactor, medPremiumFactor).value
    const fedParams = federalRules.params(y, fedFactor, fedPolicy).value
    for (let i = 0; i < nAcc; i++) startBal[i] = accounts[i]!.balance

    // ---- property sales at the start of the year [FR-ACC-7] ----
    let realizedGain = 0
    let saleGain = 0
    let saleShortfall = 0
    let liquidStart = 0
    for (let i = 0; i < nAcc; i++) liquidStart += startBal[i]!
    for (const [k, pr] of props.entries()) {
      if (!owned[k] || soldOnce.has(k)) continue
      const planned = pr.sale.mode === 'planned' && pr.sale.month !== null && ymYear(pr.sale.month) <= y
      const backstop = pr.sale.mode === 'backstop' && liquidStart < pr.sale.floor * price
      if (!planned && !backstop) continue
      const r = sellProperty(
        pr,
        propValue[k]!,
        propBasis[k]!,
        pr.sale.replacement * price,
        status,
        loanBalance(k, m0 - 1),
      )
      loanClosed[k] = 1
      realizedGain += r.gain
      saleGain += r.gain
      const chosen = pr.proceedsTo !== undefined ? accounts[pr.proceedsTo] : undefined
      const taxable = chosen?.kind === 'taxable' ? chosen : accounts.find((x) => x.kind === 'taxable')
      if (r.netProceeds > 0 && chosen?.kind === 'cash') chosen.balance += r.netProceeds
      else if (r.netProceeds > 0 && taxable) addToTaxable(taxable, r.netProceeds)
      else if (r.netProceeds < 0) saleShortfall -= r.netProceeds
      propValue[k] = r.newValue
      propBasis[k] = r.newBasis
      owned[k] = r.stillOwned ? 1 : 0
      // A downsized home is not resold.
      if (r.stillOwned) soldOnce.add(k)
    }

    // ---- homes bought this year by house goals: the home and its mortgage begin [FR-GOAL-4, FR-GOAL-19] ----
    for (const [k, pr] of props.entries()) {
      const b = pr.purchase
      if (!b || ymYear(b.month) !== y || b.month < prep.baseYM) continue
      owned[k] = 1
      propValue[k] = b.price
      propBasis[k] = b.price
      if (b.loan > 0) pathMortgage[k] = makeMortgage(b.loan, b.rate, b.month, b.payment)
    }

    // ---- home projects add their share of the cost to the home's value [FR-GOAL-17, D: OQ-BLD-25] ----
    for (const add of prep.homeValueAdds) {
      if (ymYear(add.month) !== y) continue
      const k = props.findIndex((pr, j) => owned[j] && pr.primaryResidence)
      if (k >= 0) {
        propValue[k]! += add.amount
        propBasis[k]! += add.cost
      }
    }

    // ---- pension lump sums rolled into a traditional IRA [P15.12]: paid if either spouse is alive ----
    for (const r of prep.rollovers)
      if (
        ymYear(r.month) === y &&
        r.month >= prep.baseYM &&
        (deathP >= r.month || (prep.people[1].present && deathS >= r.month))
      )
        accounts[r.accountIndex]!.balance += r.amount

    // ---- inheritances received this year (a mid-year inflow) [FR-INH-1..4] ----
    let inheritedThisYear = 0
    for (const h of prep.inheritances) {
      const d = draws.inheritances?.[h.index]
      if (!d?.received || ymYear(d.month) !== y) continue
      let heir = h.heir
      const heirDeath = heir === 0 ? deathP : deathS
      if (heirDeath < d.month) {
        const other = heir === 0 ? 1 : 0
        const otherDeath = other === 0 ? deathP : deathS
        if (h.ifHeirPredeceases !== 'surviving_spouse' || otherDeath < d.month) continue
        heir = other
      }
      const years = (d.month - prep.baseYM) / 12
      const parts = h.amounts
      const total = parts.traditionalIra + parts.rothIra + parts.nonIra
      const grown = total > 0 ? grownAmount(total, h.growth.realRate, h.growth.annualSpendDown, years) : 0
      const nominal = total > 0 ? (grown / total) * price : 0
      const deathDate = `${formatYM(d.month)}-15`
      for (const [flavor, amount, idx] of [
        ['traditional', parts.traditionalIra, h.accountIndex.traditional],
        ['roth', parts.rothIra, h.accountIndex.roth],
      ] as const) {
        if (amount <= 0) continue
        const acc = accounts[idx]!
        acc.owner = heir
        acc.balance += amount * nominal
        acc.inherited = {
          ...inheritedRules({
            flavor,
            decedentBirthDate: h.decedentBirthDate,
            decedentDeathDate: deathDate,
            beneficiaryBirthDate: prep.people[heir].birthDate,
            beneficiaryClass: h.beneficiaryClass,
          }),
          schedule: sc.strategy.inheritedIraSchedule[flavor],
        }
        inheritedThisYear += amount * nominal
      }
      if (parts.nonIra > 0) {
        const taxable = accounts.find((x) => x.kind === 'taxable')
        if (taxable) addToTaxable(taxable, parts.nonIra * nominal) // basis stepped up to value at death
        inheritedThisYear += parts.nonIra * nominal
      }
      // Inherited real estate: stepped-up basis; sold on receipt or kept [FR-INH-7].
      for (const [k, pr] of props.entries()) {
        if (pr.inheritance !== h.index || pr.value <= 0) continue
        const v = pr.value * price
        inheritedThisYear += v
        if (pr.sellOnReceipt) {
          const taxable = accounts.find((x) => x.kind === 'taxable')
          if (taxable) addToTaxable(taxable, v * (1 - pr.sale.costPct))
        } else {
          owned[k] = 1
          propValue[k] = v
          propBasis[k] = v
        }
      }
    }

    // ---- Social Security ----
    // PIA: from the earnings record through y-1 with COLAs from eligibility, or the claimed benefit's PIA with COLAs.
    const pia: [number, number] = [0, 0]
    for (const i of BOTH) {
      const ss = prep.people[i].ss
      if (ss.kind === 'claiming') {
        pia[i] = ss.pia * colaIndex
        continue
      }
      const c = piaCache[i]
      const base = ss.pia.basePia(y - 1)
      if (base === c.base && c.year === y - 1 && y > ss.pia.eligibilityYear)
        pia[i] = truncDime(c.last * (1 + colaFn(y)))
      else pia[i] = ss.pia.piaInYear(y, colaFn)
      c.last = pia[i]
      c.base = base
      c.year = y
    }
    const deaths: [YM, YM] = [deathP, deathS]
    const ages = [ageP, ageS] as const
    const ownMonthly: [number, number] = [0, 0]
    const preFra: [number, number] = [0, 0]
    const postFra: [number, number] = [0, 0]
    const excessMonthly: [number, number] = [0, 0]
    const survivorOf: [number, number] = [0, 0]
    for (const i of BOTH) {
      const j = other(i)
      const ss = prep.people[i].ss
      if (ss.kind === 'claiming') ownMonthly[i] = Math.floor(ss.currentMonthly * colaIndex)
      else {
        preFra[i] = ownBenefitFactor(claims[i], ages[i])
        postFra[i] = ownBenefitFactor(claims[i], ages[i], withheld[i])
      }
      // Spousal: half the other's PIA above one's own, from when both have filed (deemed filing).
      excessMonthly[i] = spousalExcess(pia[j], pia[i], Math.max(claims[i], claims[j]), ages[i])
      // Survivor of j, paid to i from the month after j's death (or i's claim, if later).
      if (deaths[j] < m11 + 1) {
        survivorOf[j] = survivorBenefit({
          deceasedPia: pia[j],
          deceasedAge: ages[j],
          deceasedClaim: claims[j] <= deaths[j] ? claims[j] : null,
          deceasedDeath: deaths[j],
          survivorAge: ages[i],
          start: Math.max(deaths[j] + 1, claims[i]),
        })
      }
    }
    for (const i of BOTH) {
      monthly[i].fill(0)
      excess[i].fill(0)
    }
    for (let k = 0; k < 12; k++) {
      const m = m0 + k
      for (const i of BOTH) {
        const j = other(i)
        if (m > deaths[i] || m < claims[i]) continue
        const otherAlive = m <= deaths[j]
        let amt =
          prep.people[i].ss.kind === 'claiming'
            ? ownMonthly[i]
            : monthlyBenefit(pia[i], m >= ages[i].fraMonth ? postFra[i] : preFra[i])
        if (otherAlive && m >= claims[j]) excess[i][k] = Math.floor(excessMonthly[i])
        if (!otherAlive) amt = Math.max(amt, Math.floor(survivorOf[j]))
        monthly[i][k] = amt
      }
    }

    // ---- earnings ----
    const eP = earningsForYear(P.earnings, y, deathP < m11 ? deathP : null)
    const eS = earningsForYear(S.earnings, y, deathS < m11 ? deathS : null)
    const earned = [eP, eS] as const
    const seFactor = federalRules.payroll.seNetFactor
    const etLimits = ssaRules.earningsTest(
      y,
      price * (1 + meanInfl) ** (prep.baseYear - ssaRules.latestEarningsTestYear),
    ).value

    // Earnings test on each person's record: withholds their benefit and the other's spousal excess on it.
    let monthsWithheld = 0
    for (const i of BOTH) {
      const j = other(i)
      const fraMonth = ages[i].fraMonth
      if (y > ymYear(fraMonth) || earned[i].wages + earned[i].selfEmployment <= 0) continue
      const entitled: number[] = []
      for (let k = 0; k < 12; k++) if (monthly[i][k]! > 0 && m0 + k < fraMonth) entitled.push(k)
      if (entitled.length === 0) continue
      const avg = entitled.reduce((s, k) => s + monthly[i][k]! + excess[j][k]!, 0) / entitled.length
      const r = earningsTest({
        annualEarnings: earned[i].wages + earned[i].selfEmployment * seFactor,
        entitledMonthsBeforeFra: entitled.length,
        fraYear: y === ymYear(fraMonth),
        monthsBeforeFra: Math.max(0, Math.min(12, fraMonth - m0)),
        limits: etLimits,
        monthlyOnRecord: avg,
      })
      for (let n = 0; n < r.monthsWithheld; n++) {
        const k = entitled[n]!
        monthly[i][k] = 0
        excess[j][k] = 0
      }
      monthsWithheld += r.monthsWithheld
      withheld[i] += r.monthsWithheld
    }
    let ssP = 0
    let ssS = 0
    for (let k = 0; k < 12; k++) {
      const hc = prep.haircutByMonth[m0 + k - ym(prep.baseYear, 1)] ?? 1
      ssP += (monthly[0][k]! + excess[0][k]!) * hc
      ssS += (monthly[1][k]! + excess[1][k]!) * hc
    }
    if (td) {
      const haircut = Array.from({ length: 12 }, (_, k) => prep.haircutByMonth[m0 + k - ym(prep.baseYear, 1)] ?? 1)
      td.ss = {
        people: [
          { pia: pia[0], monthly: Array.from(monthly[0]), excess: Array.from(excess[0]), claim: claims[0] },
          { pia: pia[1], monthly: Array.from(monthly[1]), excess: Array.from(excess[1]), claim: claims[1] },
        ],
        haircut,
        monthsWithheld,
        total: [ssP, ssS],
      }
      td.earnings = [eP, eS]
    }

    // ---- other income ----
    const ictx = { baseYear: prep.baseYear, price, medical }
    let otherOrdinary: number
    let otherTaxFree: number
    if (cache && !Number.isNaN(cache.otherOrdinary[yi]!)) {
      otherOrdinary = cache.otherOrdinary[yi]!
      otherTaxFree = cache.otherTaxFree[yi]!
    } else {
      otherOrdinary = 0
      otherTaxFree = 0
      for (const s of prep.incomes) {
        const ownerDeath = s.owner === 'person1' ? deathP : s.owner === 'person2' ? deathS : null
        const amt = incomeForYear(s, y, ictx, ownerDeath !== null && ownerDeath <= m11 ? ownerDeath : null)
        if (s.tax === 'ordinary') otherOrdinary += amt
        else otherTaxFree += amt
      }
      for (const [i, an] of prep.annuities.entries()) {
        if (fundedLater[i]) continue
        const ownerDeath = an.owner === 0 ? deathP : deathS
        const otherDeath = an.owner === 0 ? deathS : deathP
        const r = annuityForYear(
          { ...an, basis: annuityBasis[i] ?? null },
          y,
          ownerDeath,
          otherDeath,
          annuityRecovered[i]!,
        )
        annuityRecovered[i] = r.recovered
        otherOrdinary += r.taxable
        otherTaxFree += r.taxFree
      }
      if (cache) {
        cache.otherOrdinary[yi] = otherOrdinary
        cache.otherTaxFree[yi] = otherTaxFree
      }
    }

    // ---- investment income (reinvested, taxed) ----
    let dividends = 0
    let interest = 0
    for (const a of accounts) {
      if (a.kind === 'taxable') dividends += a.balance * a.dividendYield
      else if (a.kind === 'cash') interest += a.balance * a.cashRate
    }

    // ---- required distributions ----
    required.fill(0)
    const retirementByPerson: [number, number] = [0, 0]
    const reqOrdinaryByPerson: [number, number] = [0, 0]
    let rmdTotal = 0
    let inheritedTotal = 0
    let reqCash = 0
    for (const a of accounts) {
      if (a.balance <= 0) continue
      let amt = 0
      if (a.kind === 'traditional') {
        const owner = prep.people[a.owner]
        const ownerWages = a.owner === 0 ? eP.wages : eS.wages
        if (!(a.currentEmployer && ownerWages > 0)) amt = lifetimeRmd(owner.birthYear, y, a.balance)
        rmdTotal += amt
      } else if (a.inherited) {
        amt = Math.min(a.balance, inheritedScheduled(a.inherited, a.inherited.schedule, y, a.balance))
        inheritedTotal += amt
      }
      if (amt <= 0) continue
      a.balance -= amt
      required[a.index] = amt
      reqCash += amt
      if (a.kind === 'traditional' || a.kind === 'inherited_traditional') {
        reqOrdinaryByPerson[a.owner] += amt
        retirementByPerson[a.owner] += amt
      }
    }

    // ---- annuitizing an account: the money moves in the first payment's month, after the year's RMDs [FR-RET-11] ----
    const annuitized: Annuitized[] = []
    for (const [i, an] of prep.annuities.entries()) {
      if (!fundedLater[i] || ymYear(an.start) > y) continue
      const ownerDeath = an.owner === 0 ? deathP : deathS
      const otherDeath = an.owner === 0 ? deathS : deathP
      if (ymYear(an.start) === y) {
        // Bought only if the owner lives to the first payment; otherwise the account stays and passes on.
        if (ownerDeath < an.start) annuityScale[i] = 0
        else {
          const f = an.funding!
          const acc = accounts[f.account]!
          const before = acc.balance
          const r = annuitize(before, f.amountUsed, f.reference)
          if (acc.kind === 'deferred_annuity') {
            // The investment in the contract goes with the money, in the share taken (IRC 72(c)).
            const carried = before > 0 ? acc.basis * (r.taken / before) : 0
            acc.basis -= carried
            annuityBasis[i] = carried
          }
          acc.balance -= r.taken
          // Moved as of the year's start, so the year's return isn't figured on money that has left.
          startBal[f.account] = Math.max(0, startBal[f.account]! - r.taken)
          annuityScale[i] = r.scale
          annuitized.push({
            label: an.label,
            account: f.account,
            month: formatYM(an.start),
            amount: r.taken,
            monthly: an.monthly * r.scale,
          })
        }
      }
      if (annuityScale[i] === 0) continue
      const pay = annuityForYear(
        { ...an, monthly: an.monthly * annuityScale[i]!, basis: annuityBasis[i] ?? null },
        y,
        ownerDeath,
        otherDeath,
        annuityRecovered[i]!,
      )
      annuityRecovered[i] = pay.recovered
      otherOrdinary += pay.taxable
      otherTaxFree += pay.taxFree
    }

    // ---- healthcare ----
    const magiLookback = magiHistory.get(y - 2) ?? 0
    const tier = irmaaTier(magiLookback, status, medicare)
    let healthTotal = 0
    const traceHealth: [HealthcareCost | null, HealthcareCost | null] | null = td ? [null, null] : null
    let irmaaTotal = 0
    let hsaQualified = 0
    let marketplace: { benchmark: number[]; premium: number[] } | null = null
    for (const [idx, person] of [P, S].entries()) {
      const death = idx === 0 ? deathP : deathS
      const alive = Math.max(0, Math.min(12, death - m0 + 1))
      if (alive === 0) continue
      const medStart = person.age.medicareMonth
      const lastAlive = m0 + alive - 1
      const pre65 = Math.max(0, Math.min(lastAlive, medStart - 1) - m0 + 1)
      const cobra = Math.max(0, Math.min(lastAlive, medStart - 1) - Math.max(m0, person.pre65.cobraStart) + 1)
      const hc = healthcareCost({
        cobraMonths: cobra,
        pre65Months: pre65,
        medicareMonths: alive - pre65,
        irmaaTier: tier,
        medicare,
        medicalFactor: medical,
        pre65: { cobraMonthly: person.pre65.cobraMonthly, outOfPocket: person.pre65.outOfPocket },
        medicareCosts: sc.healthcare.medicare,
      })
      healthTotal += hc.total
      if (traceHealth) traceHealth[idx] = hc
      // Marketplace months: premium and benchmark, for the premium tax credit [FR-RET-6].
      if (person.pre65.coverage === 'aca' && cobra > 0) {
        if (!marketplace) marketplace = { benchmark: new Array(12).fill(0), premium: new Array(12).fill(0) }
        const from = Math.max(m0, person.pre65.cobraStart) - m0
        for (let k = from; k < from + cobra; k++) {
          marketplace.benchmark[k]! += person.pre65.acaBenchmarkMonthly * medical
          marketplace.premium[k]! += person.pre65.cobraMonthly * medical
        }
      }
      irmaaTotal += hc.irmaaSurcharge
      hsaQualified += hc.hsaQualified
    }
    let hsaMedical = 0
    for (const a of accounts) {
      if (a.kind !== 'hsa' || !a.hsaPayMedicalFirst || hsaQualified <= hsaMedical) continue
      const take = Math.min(a.balance, hsaQualified - hsaMedical)
      a.balance -= take
      required[a.index] = required[a.index]! + take
      hsaMedical += take
    }

    // ---- expenses ----
    const survivorFrom = firstDeath <= m11 ? firstDeath + 1 : null
    const ectx = {
      ...ictx,
      survivorFrom,
      survivorFraction: sc.expenses.survivorFraction,
      scale: asm.expenseScale,
      discretionaryScale: asm.discretionaryScale,
    }
    let expenses: number
    if (cache && !Number.isNaN(cache.expenses[yi]!)) expenses = cache.expenses[yi]!
    else {
      expenses = 0
      for (const item of prep.expenses) expenses += expenseForYear(item, y, ectx)
      if (cache) cache.expenses[yi] = expenses
    }
    // An optional real decline in spending per year of retirement [D: OQ-BLD-33].
    const decline = asm.retirementSpendingDecline
    if (decline > 0 && y > prep.retireYear) expenses *= (1 - decline) ** (y - prep.retireYear)
    // Housing while owned: mortgage principal and interest (nominal) and carrying costs; rent received.
    // Property tax and mortgage interest are also itemizable [FR-TAX-6].
    let propertyIncome = 0
    let rentalTaxable = 0
    let housing = 0
    const itemizable: ItemizedInput = { propertyTax: 0, mortgageInterest: 0, medical: 0, charity: 0 }
    // Goals due this year: each reserve pays first; the rest is spending, deductible where the goal is [FR-GOAL-37].
    // Added before housing, in the order an expense line's cost would be (so converted lines give the same sums).
    let goalSpend = 0
    if (goals) {
      const d = goals.due(
        {
          y,
          yi,
          price,
          medical,
          skipNice: skipNiceBelow !== undefined && liquidStart / price < skipNiceBelow,
          survivorFrom,
          survivorFraction: sc.expenses.survivorFraction,
          needScale: asm.expenseScale,
          wantScale: asm.discretionaryScale,
          // Windfalls: bonuses, inheritances and home-sale gains this year [FR-GOAL-25].
          windfall: inheritedThisYear + realizedGain + (prep.bonusByYear[yi] ?? 0),
        },
        accounts,
      )
      expenses += d.spending
      goalSpend = d.spending
      itemizable.charity += d.charity
      itemizable.medical += d.medical
      realizedGain += d.gain
    }
    let mortgageInterestPaid = 0
    for (const [k, pr] of props.entries()) {
      if (!owned[k]) continue
      const downsized = soldOnce.has(k)
      // A home bought this year carries its costs from the purchase month.
      const bought = pr.purchase && ymYear(pr.purchase.month) === y ? pr.purchase.month - m0 : 0
      const share = (12 - bought) / 12
      housing += (downsized ? pr.carryingReplacement : pr.carrying) * price * share
      itemizable.propertyTax += (downsized ? pr.propertyTaxReplacement : pr.propertyTax) * price * share
      // PMI while the balance is above 78% of the price (counted from the year's starting balance).
      const pmi = pr.purchase?.pmiMonthly ?? 0
      if (pmi > 0 && pathMortgage[k] && !loanClosed[k]) {
        const start = bought > 0 ? pr.purchase!.loan : loanBalance(k, m0 - 1)
        if (start > pr.purchase!.pmiUntil) housing += pmi * (12 - bought - (bought > 0 ? 1 : 0))
      }
      if (pathMortgage[k] && !loanClosed[k]) {
        const mg = mortgageYear(k, y)
        housing += mg.paid
        mortgageInterestPaid += mg.interest
        itemizable.mortgageInterest += mg.interest * deductibleInterestShare(loanBalance(k, m0 - 1))
      }
      propertyIncome += pr.rent * price
      // Rental income less its expenses is ordinary income (IRS Pub. 527); a loss isn't deducted (Q21).
      rentalTaxable += (pr.rentNet ? Math.max(0, pr.rent - pr.carrying) : pr.rent) * price
    }
    for (const item of deductibleExpenses) {
      const amt = expenseForYear(item, y, ectx)
      if (item.deductible === 'charity') itemizable.charity += amt
      else itemizable.medical += amt
    }
    // Personal property tax, where the year's state levies it: paid, and itemizable as SALT [FR-TAX-13].
    const personalProperty =
      prep.personalPropertyTaxes.length > 0
        ? personalPropertyTax(prep.personalPropertyTaxes, y, ictx, prep.stateByYear[yi]!.leviesPersonalProperty)
        : 0
    itemizable.propertyTax += personalProperty
    expenses += housing + saleShortfall + personalProperty
    // HSA contributions before Medicare: deductible, paid from cash flow, deposited to the HSA [FR-ACC-6].
    let hsaContrib = 0
    const hsaDeposits: [EngineAccount, number][] = []
    for (const a of accounts) {
      if (a.kind !== 'hsa' || a.hsaContribution <= 0) continue
      const person = prep.people[a.owner]
      const death = a.owner === 0 ? deathP : deathS
      const lastMonth = Math.min(death, person.age.medicareMonth - 1, m11)
      const months = Math.max(0, lastMonth - m0 + 1)
      if (months === 0) continue
      const amt = (a.hsaContribution * price * months) / 12
      hsaContrib += amt
      hsaDeposits.push([a, amt])
    }
    expenses += hsaContrib
    // ---- working years: debt payments and saving from pay [FR-BLD-2, FR-BLD-3, FR-GOAL-5, FR-GOAL-7] ----
    let debtPaid = 0
    let studentInterest = 0
    let debtInterest = 0
    for (const [id, b] of prep.debts.labels.size > 0 ? debtBook.runYear(y) : []) {
      debtPaid += b.paid + b.closingCosts
      debtInterest += b.interest
      if (prep.debts.studentLoans.has(id)) studentInterest += b.interest
    }
    expenses += debtPaid
    let saving: SavingResult | null = null
    let yearLimits: ReturnType<typeof limitRules.params>['value'] | null = null
    if (prep.contributions.length > 0 && eP.wages + eS.wages + eP.selfEmployment + eS.selfEmployment > 0) {
      const limFactor = price * (1 + meanInfl) ** (prep.baseYear - limitRules.latestYear)
      yearLimits = limitRules.params(y, limFactor).value
      const hsaMonths = BOTH.map((i) => {
        const death = i === 0 ? deathP : deathS
        return Math.max(0, Math.min(death, prep.people[i].age.medicareMonth - 1, m11) - m0 + 1)
      }) as [number, number]
      saving = savingFromPay({
        contributions: prep.contributions,
        year: y,
        price,
        ages: [y - P.birthYear, y - S.birthYear],
        wages: [eP.wages, eS.wages],
        selfEmployment: [eP.selfEmployment * seFactor, eS.selfEmployment * seFactor],
        seProfit: [eP.selfEmployment, eS.selfEmployment],
        halfSe: [
          selfEmploymentTax(eP.selfEmployment, eP.wages, prep.taxableMaxByYear[yi]!, status).halfSe,
          selfEmploymentTax(eS.selfEmployment, eS.wages, prep.taxableMaxByYear[yi]!, status).halfSe,
        ],
        priorWages: [earningsForYear(P.earnings, y - 1, null).wages, earningsForYear(S.earnings, y - 1, null).wages],
        hsaMonths,
        family: (deathP >= m0 && deathS >= m0 && prep.people[1].present) || deps.children + deps.others > 0,
        magiEstimate: magiHistory.get(y - 1) ?? eP.wages + eS.wages,
        status,
        limits: yearLimits,
      })
    }
    // The household's own contributions come out of pay, like spending; employer contributions don't.
    const spending = expenses + healthTotal - hsaMedical + (saving?.employee ?? 0)
    // Medical costs paid out of pocket (the HSA's share is not deductible).
    itemizable.medical += healthTotal - hsaMedical

    // Self-employed health insurance and qualified business income, from the work model's businesses [FR-BLD-11].
    const selfEmployedItems = () => {
      if (!hasWork(P.work) && !hasWork(S.work)) return {}
      let health = 0
      let qbi = 0
      for (const i of BOTH) {
        const profit = i === 0 ? eP.selfEmployment : eS.selfEmployment
        if (profit <= 0 || !hasWork(prep.people[i].work)) continue
        const prem = prep.seHealth[i] * price
        const half = selfEmploymentTax(profit, i === 0 ? eP.wages : eS.wages, prep.taxableMaxByYear[yi]!, status).halfSe
        health += prem
        qbi += qualifiedBusinessIncome(profit, half, prem, saving?.seRetirement[i] ?? 0)
      }
      return {
        ...(health > 0 ? { seHealthInsurance: health } : {}),
        ...(qbi > 0 ? { qualifiedBusinessIncome: qbi } : {}),
      }
    }
    // ---- tax function ----
    const count65 =
      (deathP >= m0 && y - P.taxBirthYear >= 65 ? 1 : 0) + (deathS >= m0 && y - S.taxBirthYear >= 65 ? 1 : 0)
    const is65: [boolean, boolean] = [y - P.taxBirthYear >= 65, y - S.taxBirthYear >= 65]
    const tmax = prep.taxableMaxByYear[yi]!
    const stateM = prep.stateByYear[yi]!
    const stateFactor = price * (1 + meanInfl) ** (prep.baseYear - (stateM.latestYear ?? prep.baseYear))
    const fedInputBase: FederalTaxInput = {
      year: y,
      status,
      priceFactor: fedFactor,
      count65,
      taxableMax: tmax,
      wagesByPerson: [eP.wages, eS.wages],
      seByPerson: [eP.selfEmployment, eS.selfEmployment],
      ordinary:
        reqOrdinaryByPerson[0] + reqOrdinaryByPerson[1] + otherOrdinary - hsaContrib - (saving?.deductible ?? 0),
      ...(saving ? { preTax401kByPerson: saving.preTax } : {}),
      ...(studentInterest > 0 ? { studentLoanInterest: studentInterest } : {}),
      ...selfEmployedItems(),
      investmentOrdinary: interest + rentalTaxable,
      qualifiedDividends: dividends,
      ltcg: realizedGain,
      taxExemptInterest: 0,
      socialSecurity: ssP + ssS,
      ...(deps.qualifyingPerson ? { dependents: { children: deps.children, others: deps.others } } : {}),
      ...(marketplace
        ? {
            marketplace: {
              householdSize: (deathP >= m0 ? 1 : 0) + (deathS >= m0 ? 1 : 0) + deps.children + deps.others,
              benchmarkByMonth: marketplace.benchmark,
              premiumByMonth: marketplace.premium,
            },
          }
        : {}),
    }
    const fedEval = federalEvaluator(
      {
        ...fedInputBase,
        itemized: itemizable,
        // State tax (computed from federal AGI) is itemizable as SALT; `curDelta` is the delta being evaluated.
        stateIncomeTax: (agi, tss) => {
          retScratch[0] = retirementByPerson[0] + curDelta.ordinaryByPerson[0]
          retScratch[1] = retirementByPerson[1] + curDelta.ordinaryByPerson[1]
          return stateEval(agi, tss, curDelta.ltcg + realizedGain, retScratch, stateScratch).tax
        },
      },
      fedParams,
    )
    let stateEval = stateM.evaluator(y, status, is65, stateFactor)
    const fedScratch = {} as ReturnType<typeof federalTax>
    const stateScratch = {} as StateTaxResult
    const retScratch: [number, number] = [0, 0]
    let curDelta: TaxDelta = noDelta()
    const outScratch: TaxOutcome = { total: 0, ordinaryTaxable: 0, magi: 0 }
    // Solver calls reuse scratch objects; the recorded row uses a fresh evaluation below.
    const tax = (d: TaxDelta): TaxOutcome => {
      curDelta = d
      const fed = fedEval(
        d.ordinaryByPerson[0] + d.ordinaryByPerson[1] + d.annuityGain,
        d.ltcg,
        fedScratch,
        d.annuityGain,
      )
      outScratch.total = fed.total + fed.stateTax + d.penalty
      outScratch.ordinaryTaxable = fed.ordinaryTaxable
      outScratch.magi = fed.magi
      return outScratch
    }

    // ---- strategy ----
    const st = sc.strategy
    // In a year with wages, a shortfall draws savings in the household's order and the surplus goes down the waterfall
    // [FR-BLD-4]; without wages, ssmodel's withdrawal strategy applies.
    // Only wages from a work model count: projected earnings entered as rows keep ssmodel's behavior.
    const working =
      (eP.wages + eP.selfEmployment > 0 && hasWork(P.work)) || (eS.wages + eS.selfEmployment > 0 && hasWork(S.work))
    let strategy: Strategy
    if (working) {
      strategy = { kind: 'custom', order: sc.saving.shortfallOrder }
    } else if (st.withdrawal === 'bracket_fill') {
      const nearMedicare = [P, S].some((p, i) => (i === 0 ? deathP : deathS) >= m0 && y - p.birthYear >= 63)
      const capTier = st.irmaaCapTier
      const magiCap = nearMedicare && capTier < 5 ? medicare.thresholds[status][capTier]! : Number.POSITIVE_INFINITY
      strategy = {
        kind: 'bracket_fill',
        bracketTop: bracketTop(st.targetBracket, fedParams.brackets[status], fedParams.rateShift),
        magiCap,
      }
    } else if (st.withdrawal === 'custom') {
      strategy = { kind: 'custom', order: st.customOrder }
    } else {
      strategy = { kind: st.withdrawal }
    }

    const solverAccounts: SolverAccount[] = accounts.map((a, i) => {
      const person = a.owner === 0 ? P : S
      const age = y - person.birthYear
      const early = { age, birthYear: person.birthYear, leftWorkYear: person.leftWorkYear }
      return {
        kind: a.kind,
        owner: a.owner,
        // Money reserved for goals is kept out of reach [FR-GOAL-37]; a 529 pays only its goals.
        available: a.goalOnly ? 0 : Math.max(0, a.balance - (goals ? goals.earmarked(i) : 0)),
        gainFrac: a.kind === 'taxable' && a.balance > 0 ? Math.max(0, 1 - a.basis / a.balance) : 0,
        reserve: a.kind === 'cash' ? (a.cashTargetMonths * spending) / 12 : 0,
        // A deferred annuity's additional tax is by its owner's age: the survivor's own once a spouse takes it over;
        // a traditional account's or a Roth's by its owner's, with the exceptions of FR-TAX-15.
        penaltyRate:
          a.kind === 'hsa' && age < federalRules.hsaNonMedical.freeAge
            ? federalRules.hsaNonMedical.additionalTaxRate
            : a.kind === 'deferred_annuity'
              ? additionalTaxRate(age)
              : earlyDistributionRate(a, early, y),
        ...(a.kind === 'deferred_annuity' ? { gain: annuityGain(a.balance, a.basis) } : {}),
        // A Roth's earnings are taxed only before 59½ (the five-year rule isn't modeled) [FR-TAX-15].
        ...(a.kind === 'roth' && !a.tookOver && beforeEarlyAge(early) ? { gain: Math.max(0, a.earnings ?? 0) } : {}),
      }
    })
    const inflows =
      ssP +
      ssS +
      eP.wages +
      eP.selfEmployment +
      eS.wages +
      eS.selfEmployment +
      otherOrdinary +
      otherTaxFree +
      propertyIncome +
      reqCash
    const solved = solveWithdrawals({ accounts: solverAccounts, strategy, inflows, spending, tax })
    if (td) {
      td.status = status
      td.accounts = accounts.map((a) => ({ label: a.label, kind: a.kind }))
      td.otherOrdinary = otherOrdinary
      td.otherTaxFree = otherTaxFree
      td.dividends = dividends
      td.interest = interest
      td.propertyIncome = propertyIncome
      td.rentalTaxable = rentalTaxable
      td.saleGain = saleGain
      td.inheritances = inheritedThisYear
      td.required = Array.from(required)
      td.rmd = rmdTotal
      td.inheritedDistributions = inheritedTotal
      td.expenses = {
        items: prep.expenses
          .map((item) => ({
            label: item.discretionary ? `${item.label} (discretionary)` : item.label,
            amount: expenseForYear(item, y, ectx),
          }))
          .concat(personalProperty > 0 ? [{ label: 'Personal property tax', amount: personalProperty }] : [])
          .filter((x) => x.amount !== 0),
        housing: props.flatMap((pr, k) => {
          if (!owned[k]) return []
          const out: Amount[] = []
          const carrying = (soldOnce.has(k) ? pr.carryingReplacement : pr.carrying) * price
          if (carrying > 0) out.push({ label: `${pr.label}: carrying costs`, amount: carrying })
          if (pathMortgage[k] && !loanClosed[k]) {
            const pay = mortgageYear(k, y).paid
            if (pay > 0) out.push({ label: `${pr.label}: mortgage principal + interest`, amount: pay })
          }
          return out
        }),
        hsaContributions: hsaContrib,
        saleShortfall,
        total: expenses,
      }
      td.health = {
        people: traceHealth!,
        irmaaTier: tier,
        lookbackYear: y - 2,
        lookbackMagi: magiLookback,
        hsaMedical,
        total: healthTotal,
      }
      td.spending = spending
      td.inflows = [
        { label: 'Social Security', amount: ssP + ssS },
        { label: 'Wages and self-employment', amount: eP.wages + eP.selfEmployment + eS.wages + eS.selfEmployment },
        { label: 'Other income and annuities', amount: otherOrdinary + otherTaxFree },
        { label: 'Rent', amount: propertyIncome },
        { label: 'Required distributions (RMDs, inherited IRAs)', amount: reqCash },
      ].filter((x) => x.amount !== 0)
      td.solver = {
        withdrawals: Array.from(solved.withdrawals),
        surplus: solved.surplus,
        shortfall: solved.shortfall,
        tax: solved.tax.total,
        strategy: st.withdrawal,
      }
      td.bracketAware = []
      td.conversions = []
      td.annuityWithdrawals = []
      td.annuitized = annuitized
    }

    // ---- apply withdrawals and surplus ----
    for (let i = 0; i < nAcc; i++) {
      const w = solved.withdrawals[i]!
      if (w <= 0) continue
      const a = accounts[i]!
      if (a.kind === 'taxable') sellTaxable(a, w)
      else if (a.kind === 'deferred_annuity') {
        const rate = solverAccounts[i]!.penaltyRate
        const r = withdrawDeferredAnnuity(a, w)
        td?.annuityWithdrawals?.push({ account: i, ...r, additionalTax: r.gain * rate })
      } else if (a.kind === 'roth') drawRoth(a, w)
      else a.balance -= w
    }
    if (solved.surplus > 0 && !working) {
      let left = solved.surplus
      const cash = accounts.find((a) => a.kind === 'cash')
      if (cash) {
        const target = (cash.cashTargetMonths * spending) / 12
        const add = Math.min(left, Math.max(0, target - cash.balance))
        cash.balance += add
        left -= add
      }
      const taxable = accounts.find((a) => a.kind === 'taxable')
      if (taxable) addToTaxable(taxable, left)
      else if (cash) cash.balance += left
    }
    // Saving from pay lands in its accounts before the year's returns (half a year's growth, as other flows).
    if (saving) {
      for (const [idx, amt] of saving.deposits) {
        const a = accounts[idx]!
        if (a.kind === 'taxable') addToTaxable(a, amt)
        else a.balance += amt
      }
    }
    // A shortfall releases goals' reserves before it leaves goal spending unpaid [FR-GOAL-39].
    let shortfall = solved.shortfall
    const released: number[] = []
    if (goals) {
      goals.clamp(accounts)
      if (shortfall > 1) shortfall -= goals.release(shortfall, accounts, released)
      goals.settle(shortfall, price)
    }
    if (shortfall > 1 && depletedYear === null) depletedYear = y
    totalShortfallReal += shortfall / price
    // ---- bracket-aware inherited withdrawals and Roth conversions [FR-WD-2, FR-WD-4] ----
    const finalDelta = taxDelta(solverAccounts, solved.withdrawals)
    const withdrawalsRow = solved.withdrawals.slice()
    for (const [i, r] of released.entries()) if (r) withdrawalsRow[i] = withdrawalsRow[i]! + r
    let extraTax = 0
    let extraSurplus = 0
    let conversions = 0
    // ---- the allocation waterfall [FR-BLD-4, D: OQ-BLD-2] ----
    let waterfallOwn = 0
    let waterfallEmployer = 0
    let contrib529 = 0
    // The waterfall's deductible steps, by person (traditional accounts): they lower the year's taxable income.
    const waterfallDeductions: [number, number] = [0, 0]
    // Where the year's surplus went by step, and how much went to each account (RPT-BLD-3, RPT-BLD-8).
    const allocByStep: Partial<Record<string, number>> = {}
    const waterfallTo = new Map<number, number>()
    // Everything saved this year: contributions from pay, the employer's, and the waterfall's money into accounts.
    let saved = (saving?.employee ?? 0) + (saving?.employer ?? 0)
    if (working && solved.surplus > 0) {
      const sv = sc.saving
      const eg = prep.emergency
      const efIdx = eg
        ? eg.account
        : sv.emergencyAccount
          ? sc.accounts.findIndex((a) => a.id === sv.emergencyAccount || a.label === sv.emergencyAccount)
          : accounts.findIndex((a) => a.kind === 'cash')
      const ef = efIdx >= 0 && accounts[efIdx]?.kind === 'cash' ? accounts[efIdx]! : null
      // An emergency fund goal measures months of essential spending (needs, housing, healthcare), or a fixed amount
      // [FR-GOAL-2, D: OQ-BLD-17]; otherwise months of the year's spending.
      let efMonthly = (expenses + healthTotal - hsaMedical) / 12
      let efMonths = sv.emergencyMonths
      if (eg) {
        efMonths = eg.months
        if (eg.fixed !== null) efMonthly = (eg.fixed * price) / Math.max(1, eg.months)
        else {
          let wants = 0
          for (const item of prep.expenses) if (item.discretionary) wants += expenseForYear(item, y, ectx)
          efMonthly = (expenses - wants - goalSpend + healthTotal - hsaMedical) / 12
        }
      }
      // Taxable investing goes to a taxable account that isn't a goal's fund, if there is one.
      const isFund = (i: number) => prep.goals.some((g) => g.fund === i)
      const free = accounts.findIndex((a, i) => a.kind === 'taxable' && !isFund(i))
      const taxableIdx = free >= 0 ? free : accounts.findIndex((a) => a.kind === 'taxable')
      const mortgageIdx = props.findIndex((pr, k) => pathMortgage[k] && !pr.mortgageYears && !loanClosed[k] && owned[k])
      const baseTax = tax(finalDelta).total
      const result = runWaterfall({
        surplus: solved.surplus,
        order: sv.order,
        steps: waterfallDestinations({
          room: saving?.room ?? null,
          wages: [eP.wages, eS.wages],
          target: sv.retirementTarget,
          emergency: ef
            ? {
                account: ef.index,
                balance: ef.balance - (goals ? goals.earmarked(ef.index) : 0),
                monthly: efMonthly,
                months: efMonths,
              }
            : null,
          highRateDebt: prep.debts.labels.size > 0 ? debtBook.balanceAbove(sv.debtRate) : 0,
          mortgage: mortgageIdx >= 0 ? loanBalance(mortgageIdx, m11) : null,
          taxableAccount: taxableIdx >= 0 ? taxableIdx : ef ? ef.index : null,
          ...(goals
            ? {
                goals: goals.rooms({
                  y,
                  yi,
                  price,
                  meanInflation: meanInfl,
                  medicalSpread: spread,
                  pay: eP.wages + eP.selfEmployment + eS.wages + eS.selfEmployment,
                }),
              }
            : {}),
        }),
        taxSaved: (d) => {
          const o0 = finalDelta.ordinaryByPerson[0]
          const o1 = finalDelta.ordinaryByPerson[1]
          finalDelta.ordinaryByPerson[0] = o0 - d[0]
          finalDelta.ordinaryByPerson[1] = o1 - d[1]
          const t = tax(finalDelta).total
          finalDelta.ordinaryByPerson[0] = o0
          finalDelta.ordinaryByPerson[1] = o1
          return baseTax - t
        },
      })
      for (const al of result.allocations) {
        if (al.goal !== undefined && goals) {
          goals.credit(al.goal, al.amount, accounts)
          if (accounts[al.target as number]?.goalOnly) contrib529 += al.amount
          waterfallOwn += al.amount
          saved += al.amount
        } else if (al.target === 'debts') debtBook.prepay(al.amount, sv.debtRate)
        else if (al.target === 'mortgage') {
          const mg = pathMortgage[mortgageIdx]!
          const left = Math.max(0, mortgageBalance(mg, m11) - al.amount)
          pathMortgage[mortgageIdx] = makeMortgage(left, mg.i * 12, m11, mg.payment)
        } else {
          const a = accounts[al.target]!
          if (a.kind === 'taxable') addToTaxable(a, al.amount)
          else a.balance += al.amount
          if (al.step !== 'taxable' && al.step !== 'emergency-month' && al.step !== 'emergency-full')
            waterfallOwn += al.amount
          saved += al.amount
        }
        if (al.employer > 0 && al.employerTarget !== undefined) {
          accounts[al.employerTarget]!.balance += al.employer
          waterfallEmployer += al.employer
          saved += al.employer
        }
      }
      if (result.leftover > 0 && ef) ef.balance += result.leftover
      for (const al of result.allocations) allocByStep[al.step] = (allocByStep[al.step] ?? 0) + al.amount + al.employer
      for (const al of result.allocations)
        if (typeof al.target === 'number') waterfallTo.set(al.target, (waterfallTo.get(al.target) ?? 0) + al.amount)
      // The deductible steps lower the year's tax.
      finalDelta.ordinaryByPerson[0] -= result.deductions[0]
      finalDelta.ordinaryByPerson[1] -= result.deductions[1]
      waterfallDeductions[0] = result.deductions[0]
      waterfallDeductions[1] = result.deductions[1]
      extraTax -= result.taxSaved
      // Contributions to a 529 come off state taxable income where the state allows it (SC: in full) [FR-GOAL-3].
      if (contrib529 > 0) {
        const before = tax(finalDelta).total
        stateEval = stateM.evaluator(y, status, is65, stateFactor, { contributions529: contrib529 })
        extraTax += tax(finalDelta).total - before
      }
    }
    const nearMed = [P, S].some((p, i) => (i === 0 ? deathP : deathS) >= m0 && y - p.birthYear >= 63)
    const capFor = (tier: number) =>
      nearMed && tier < 5 ? medicare.thresholds[status][tier]! : Number.POSITIVE_INFINITY
    const taxableAcc = accounts.find((x) => x.kind === 'taxable')
    const cashAcc = accounts.find((x) => x.kind === 'cash')
    for (const a of accounts) {
      if (a.kind !== 'inherited_traditional' || a.inherited?.schedule !== 'bracket_aware' || a.balance <= 0) continue
      const top = bracketTop(st.targetBracket, fedParams.brackets[status], fedParams.rateShift)
      const before = tax(finalDelta).total
      const x = ordinaryRoom(tax, finalDelta, a.owner, top, capFor(st.irmaaCapTier), a.balance)
      if (x <= 1) continue
      finalDelta.ordinaryByPerson[a.owner] += x
      const dt = tax(finalDelta).total - before
      a.balance -= x
      withdrawalsRow[a.index] = withdrawalsRow[a.index]! + x
      extraTax += dt
      extraSurplus += x - dt
      td?.bracketAware?.push({ account: a.index, amount: x, tax: dt })
      if (taxableAcc) addToTaxable(taxableAcc, x - dt)
      else if (cashAcc) cashAcc.balance += x - dt
    }
    const rc = st.rothConversions
    const convEnd =
      rc.until === 'claim'
        ? ymYear(claims[prep.claimant ?? 0]) - 1
        : rc.until === 'rmd'
          ? rmdStartYear(P.birthDate) - 1
          : rc.until
    if (rc.enabled && y >= (rc.startYear ?? prep.baseYear) && y <= convEnd) {
      for (const owner of [0, 1] as const) {
        if ((owner === 0 ? deathP : deathS) < m0) continue
        const trads = accounts.filter((x) => x.kind === 'traditional' && x.owner === owner && x.balance > 0)
        const roth = accounts.find((x) => x.kind === 'roth' && x.owner === owner && !x.goalOnly)
        const available = trads.reduce((t, x) => t + x.balance, 0)
        if (!roth || available <= 0) continue
        const top = bracketTop(rc.upToBracket, fedParams.brackets[status], fedParams.rateShift)
        const before = tax(finalDelta).total
        let x = ordinaryRoom(tax, finalDelta, owner, top, capFor(rc.irmaaCapTier), available)
        if (x <= 1) continue
        const taxAt = (amt: number, gain: number) => {
          finalDelta.ordinaryByPerson[owner] += amt
          finalDelta.ltcg += gain
          const t = tax(finalDelta).total - before
          finalDelta.ordinaryByPerson[owner] -= amt
          finalDelta.ltcg -= gain
          return t
        }
        // The tax is paid from cash above its reserve target, then taxable (whose realized gain is taxed too),
        // then the reserve; convert less if they cannot cover it [Q-TAX-6].
        const cashBal = cashAcc?.balance ?? 0
        const freeCash = Math.max(0, cashBal - (cashAcc ? (cashAcc.cashTargetMonths * spending) / 12 : 0))
        const taxBal = taxableAcc?.balance ?? 0
        const src: FundingSources = {
          freeCash,
          taxableBalance: taxBal,
          gainFrac: taxableAcc && taxBal > 0 ? Math.max(0, 1 - taxableAcc.basis / taxBal) : 0,
          reserveCash: cashBal - freeCash,
        }
        // If the tax can't all be paid, convert the most whose tax can be: the tax rises with the amount, so search
        // for it (to $1) [test coverage review 2026-12-16, T3].
        const payable = fundingCapacity(src)
        const fund = (amt: number) => fundConversionTax((g) => taxAt(amt, g), src)
        let f = fund(x)
        if (f.tax > payable + 0.01) {
          let lo = 0
          let hi = x
          while (hi - lo > 1) {
            const mid = (lo + hi) / 2
            if (fund(mid).tax <= payable + 0.01) lo = mid
            else hi = mid
          }
          x = lo
          f = fund(x)
        }
        if (x <= 1 || f.tax > payable + 0.01) continue
        finalDelta.ordinaryByPerson[owner] += x
        let left = x
        for (const t of trads) {
          const take = Math.min(t.balance, left)
          t.balance -= take
          left -= take
        }
        roth.balance += x
        conversions += x
        extraTax += f.tax
        td?.conversions?.push({
          owner,
          amount: x,
          tax: f.tax,
          fromCash: f.fromFreeCash + f.fromReserve,
          sold: f.sold,
          gain: f.gain,
        })
        if (cashAcc && f.fromFreeCash + f.fromReserve > 0) {
          const paid = Math.min(cashAcc.balance, f.fromFreeCash + f.fromReserve)
          cashAcc.balance -= paid
          withdrawalsRow[cashAcc.index] = withdrawalsRow[cashAcc.index]! + paid
        }
        if (taxableAcc && f.sold > 0) {
          const sale = sellTaxable(taxableAcc, f.sold)
          withdrawalsRow[taxableAcc.index] = withdrawalsRow[taxableAcc.index]! + sale.sold
          finalDelta.ltcg += sale.gain
        }
      }
    }
    curDelta = finalDelta
    const fedRes = fedEval(
      finalDelta.ordinaryByPerson[0] + finalDelta.ordinaryByPerson[1] + finalDelta.annuityGain,
      finalDelta.ltcg,
      undefined,
      finalDelta.annuityGain,
    )
    const stateRes = stateEval(fedRes.agi, fedRes.taxableSocialSecurity, finalDelta.ltcg + realizedGain, [
      retirementByPerson[0] + finalDelta.ordinaryByPerson[0],
      retirementByPerson[1] + finalDelta.ordinaryByPerson[1],
    ])
    const finalTax = { total: solved.tax.total + extraTax, magi: fedRes.magi }
    // What traditional saving saved in tax this year: the year's federal and state tax again with it added back to
    // taxable income [FR-BLD-2, D: OQ-UI-16]. Only for recorded rows of plans with working years.
    const workPlan = hasWork(P.work) || hasWork(S.work)
    const preTaxSaving =
      (saving ? saving.preTax[0] + saving.preTax[1] + saving.deductible : 0) +
      hsaContrib +
      waterfallDeductions[0] +
      waterfallDeductions[1]
    let taxSavedByPreTax = 0
    if (rows && workPlan && preTaxSaving > 0.5) {
      const retirement: [number, number] = [
        retirementByPerson[0] + finalDelta.ordinaryByPerson[0],
        retirementByPerson[1] + finalDelta.ordinaryByPerson[1],
      ]
      const stateNow = stateEval
      const ltcgNow = finalDelta.ltcg + realizedGain
      const without = federalEvaluator(
        {
          ...fedInputBase,
          ordinary: fedInputBase.ordinary + (saving?.deductible ?? 0) + hsaContrib,
          preTax401kByPerson: [0, 0],
          itemized: { ...itemizable },
          stateIncomeTax: (agi, tss) => stateNow(agi, tss, ltcgNow, retirement).tax,
        },
        fedParams,
      )(
        finalDelta.ordinaryByPerson[0] +
          finalDelta.ordinaryByPerson[1] +
          finalDelta.annuityGain +
          waterfallDeductions[0] +
          waterfallDeductions[1],
        finalDelta.ltcg,
        undefined,
        finalDelta.annuityGain,
      )
      taxSavedByPreTax = Math.max(0, without.total + without.stateTax - (fedRes.total + fedRes.stateTax))
    }
    magiHistory.set(y, finalTax.magi)
    const beforeReturns = td ? accounts.map((a) => a.balance) : null
    if (td) {
      const stateTaxValue = stateRes.tax
      td.withdrawals = withdrawalsRow.slice()
      td.tax = {
        fedInput: { ...fedInputBase, itemized: { ...itemizable }, stateIncomeTax: () => stateTaxValue },
        fedParams,
        extraOrdinary: finalDelta.ordinaryByPerson[0] + finalDelta.ordinaryByPerson[1] + finalDelta.annuityGain,
        ...(finalDelta.annuityGain > 0 ? { extraNii: finalDelta.annuityGain } : {}),
        extraLtcg: finalDelta.ltcg,
        itemizable: { ...itemizable },
        fed: { ...fedRes },
        state: {
          code: stateM.code,
          name: stateM.name,
          agi: fedRes.agi,
          tss: fedRes.taxableSocialSecurity,
          ltcg: finalDelta.ltcg + realizedGain,
          retirement: [
            retirementByPerson[0] + finalDelta.ordinaryByPerson[0],
            retirementByPerson[1] + finalDelta.ordinaryByPerson[1],
          ],
          is65,
        },
        stateParams: stateM.params(y, stateFactor),
        stateResult: { ...stateRes },
        total: finalTax.total,
      }
    }

    // ---- returns (mid-year convention) and dividend basis ----
    goals?.beforeReturns(accounts)
    for (let i = 0; i < nAcc; i++) {
      const a = accounts[i]!
      const r = draws.returns[i]![yi]! - a.fee
      const flow = a.balance - startBal[i]!
      if (a.kind === 'taxable') a.basis += startBal[i]! * a.dividendYield
      const before = a.balance
      a.balance = Math.max(0, startBal[i]! * (1 + r) + flow * Math.sqrt(Math.max(0, 1 + r)))
      // A Roth's returns are earnings; its deposits and conversions are contributions [FR-TAX-15].
      if (a.kind === 'roth') a.earnings = (a.earnings ?? 0) + a.balance - before
    }

    goals?.afterReturns(accounts)
    goals?.growPots()
    for (const [a, amt] of hsaDeposits) a.balance += amt
    if (td && opts.trace) {
      td.balances = { start: Array.from(startBal), beforeReturns: beforeReturns!, end: accounts.map((a) => a.balance) }
      opts.trace.data = td as TraceData
    }

    // ---- property appreciation ----
    let homeEquity = 0
    for (const [k, pr] of props.entries()) {
      if (!owned[k]) continue
      propValue[k] = propValue[k]! * (1 + (draws.propertyReturns?.[k]?.[yi] ?? pr.mean))
      homeEquity += propValue[k]! * (1 - pr.sale.costPct) - loanBalance(k, m11)
    }

    // ---- deaths: the survivor takes over the decedent's accounts at year end ----
    for (const [idx, death] of [deathP, deathS].entries()) {
      if (death < m0 || death > m11) continue
      const other = idx === 0 ? 1 : 0
      const otherDeath = idx === 0 ? deathS : deathP
      if (otherDeath <= death) continue
      for (const a of accounts) {
        if (a.owner !== idx || a.joint) continue
        a.owner = other
        // The survivor can keep it as a beneficiary: no early-distribution tax [FR-TAX-15].
        if (a.kind === 'traditional' || a.kind === 'roth') a.tookOver = true
      }
    }

    // ---- bookkeeping ----
    const totalTax = finalTax.total
    let liquid = 0
    for (const a of accounts) liquid += a.balance
    const ssTotal = ssP + ssS
    lifetimeSsReal += ssTotal / price
    pvSsReal += ssTotal / price / (1 + REAL_DISCOUNT) ** yi
    lifetimeTaxReal += (totalTax + irmaaTotal) / price
    irmaaReal += irmaaTotal / price
    if (liquid / price < minLiquidReal) minLiquidReal = liquid / price

    if (rows) {
      rows.push({
        year: y,
        ages: [y - P.birthYear, y - S.birthYear],
        alive: [deathP >= m0, deathS >= m0],
        status,
        price,
        ss: [ssP, ssS],
        earnings: eP.wages + eP.selfEmployment + eS.wages + eS.selfEmployment,
        otherIncome: otherOrdinary + otherTaxFree,
        investmentIncome: dividends + interest,
        rmd: rmdTotal,
        inheritedDistributions: inheritedTotal,
        required: Array.from(required),
        withdrawals: withdrawalsRow,
        expenses,
        healthcare: healthTotal,
        irmaa: irmaaTotal,
        hsaMedical,
        agi: fedRes.agi,
        magi: finalTax.magi,
        taxableIncome: fedRes.taxableIncome,
        deduction: fedRes.deduction,
        itemizing: fedRes.itemizing,
        federalTax: fedRes.incomeTax,
        stateTax: stateRes.tax,
        state: stateM.code,
        payrollTax: fedRes.payrollTax,
        totalTax,
        shortfall,
        surplus: solved.surplus + extraSurplus,
        endBalances: accounts.map((a) => a.balance),
        liquid,
        monthsWithheld,
        inheritances: inheritedThisYear,
        ...(annuitized.length > 0 ? { annuitized } : {}),
        homeEquity,
        housing,
        conversions,
        ...(saving || waterfallOwn > 0
          ? {
              contributions: (saving?.employee ?? 0) + waterfallOwn,
              employerContributions: (saving?.employer ?? 0) + waterfallEmployer,
            }
          : {}),
        ...(saving && saving.warnings.length > 0 ? { savingWarnings: [...new Set(saving.warnings)] } : {}),
        ...(working ? { savingsDrawn: withdrawalsRow.reduce((t, w) => t + w, 0), saved } : {}),
        // Reported for plans with working years (the debt-free date, FR-BLD-5); ssmodel's rows stay as they were.
        ...((hasWork(P.work) || hasWork(S.work)) && props.some((_, k) => pathMortgage[k] && !loanClosed[k])
          ? { mortgageBalance: props.reduce((t, _, k) => t + (owned[k] ? loanBalance(k, m11) : 0), 0) }
          : {}),
        ...(prep.debts.labels.size > 0 ? { debtPayments: debtPaid, debtBalance: debtBook.totalBalance() } : {}),
        ...(goals ? { goals: goals.yearRows() } : {}),
        ...(workPlan
          ? {
              wages: [eP.wages, eS.wages] as [number, number],
              seProfit: [eP.selfEmployment, eS.selfEmployment] as [number, number],
              seTax: fedRes.seTax,
              mortgageInterest: mortgageInterestPaid,
              debtInterest,
              preTaxSaving,
              taxSavedByPreTax,
            }
          : {}),
        ...(working && saving && yearLimits
          ? {
              allocations: allocByStep,
              limits: limitUse(saving, yearLimits, waterfallTo, [y - P.birthYear, y - S.birthYear]),
            }
          : {}),
        ...(prep.goals.some((g) => g.childPot) ? { childAccounts: goals!.potTotal() } : {}),
      })
    }
    price *= 1 + inflAt(y)
  }

  // Terminal wealth at the end of the last simulated year, in base-date dollars.
  const lastPrice = price / (1 + inflAt(lastYear))
  let terminalNominal = 0
  let afterTax = 0
  for (const a of accounts) {
    terminalNominal += a.balance
    const taxed = a.kind === 'traditional' || a.kind === 'inherited_traditional' || a.kind === 'hsa'
    // A deferred annuity keeps its basis (no step-up): heirs pay income tax on its gain [FR-RET-10, IRC §691].
    if (a.kind === 'deferred_annuity') afterTax += a.balance - Math.max(0, a.balance - a.basis) * asm.heirTaxRate
    else afterTax += taxed ? a.balance * (1 - asm.heirTaxRate) : a.balance
  }
  // Property passes to heirs with a stepped-up basis: net of selling costs, no income tax.
  for (const [k, pr] of props.entries()) {
    if (!owned[k]) continue
    const net = propValue[k]! * (1 - pr.sale.costPct) - loanBalance(k, ym(lastYear, 12))
    terminalNominal += net
    afterTax += net
  }
  const terminalRealAfterTax = afterTax / lastPrice
  // A legacy goal set as a hard floor fails a path that ends below it [FR-GOAL-24, D: OQ-BLD-28].
  const legacyFloorMissed = goals ? goals.settleLegacy(terminalRealAfterTax) : false
  return {
    summary: {
      claim,
      lastYear,
      deathMonth: draws.deathMonth,
      depletedYear,
      totalShortfallReal,
      minLiquidReal,
      terminalNominal,
      terminalRealAfterTax,
      lifetimeSsReal,
      pvSsReal,
      lifetimeTaxReal,
      irmaaReal,
      bequestMet: terminalRealAfterTax >= sc.expenses.bequestTarget,
      ...(goals ? { goals: goals.outcomes() } : {}),
      ...(legacyFloorMissed ? { legacyFloorMissed } : {}),
    },
    rows,
  }
}
