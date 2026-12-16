// Typed accessors over the versioned rule tables in data/rules [NFR-ARCH-4]. Years past the latest table are
// projected by the caller-supplied price factor and flagged as projected [FR-DATA-2].
import collegeJson from '../../../data/rules/college/costs.json'
import federalJson from '../../../data/rules/federalTax.json'
import annuityJson from '../../../data/rules/irs/annuities.json'
import earlyJson from '../../../data/rules/irs/earlyDistributions.json'
import edu529Json from '../../../data/rules/irs/education529.json'
import giftJson from '../../../data/rules/irs/giftTax.json'
import limitsJson from '../../../data/rules/irs/limits.json'
import ptcJson from '../../../data/rules/irs/premiumTaxCredit.json'
import workingJson from '../../../data/rules/irs/workingYears.json'
import lifeJson from '../../../data/rules/lifeTable.json'
import medicareJson from '../../../data/rules/medicare.json'
import rmdJson from '../../../data/rules/rmd.json'
import ssaJson from '../../../data/rules/ssa.json'
import scJson from '../../../data/rules/states/sc.json'

/** Married filing jointly, single, or head of household [FR-TAX-8, FR-HH-5]. */
export type FilingStatus = 'mfj' | 'single' | 'hoh'
export const FILING_STATUSES: readonly FilingStatus[] = ['mfj', 'single', 'hoh']
export type Projected<T> = { value: T; tableYear: number; projected: boolean }

const numKeyed = <V>(o: Record<string, V>): Map<number, V> =>
  new Map(Object.entries(o).map(([k, v]) => [Number(k), v] as [number, V]))

function latestAtOrBefore<V>(m: Map<number, V>, year: number): [number, V] {
  let best: number | undefined
  for (const y of m.keys()) if (y <= year && (best === undefined || y > best)) best = y
  if (best === undefined) best = Math.min(...m.keys())
  return [best, m.get(best)!]
}

// ---------- SSA ----------

const awiTable = numKeyed(ssaJson.awi)
const taxableMaxTable = numKeyed(ssaJson.taxableMax)
const colaTable = numKeyed(ssaJson.cola)
const earningsTestTable = numKeyed(ssaJson.earningsTest)
const oasdiEmployeeRateTable = numKeyed(ssaJson.oasdiEmployeeRate)

export const ssaRules = {
  latestAwiYear: Math.max(...awiTable.keys()),
  latestColaYear: Math.max(...colaTable.keys()),
  latestTaxableMaxYear: Math.max(...taxableMaxTable.keys()),
  latestEarningsTestYear: Math.max(...earningsTestTable.keys()),
  /** Published AWI for a year, or undefined when not yet published. */
  awi: (year: number): number | undefined => awiTable.get(year),
  taxableMax: (year: number): number | undefined => taxableMaxTable.get(year),
  /** COLA first payable in January of `year` (applies to December of year-1 benefits). */
  cola: (year: number): number | undefined => colaTable.get(year),
  /** Employee-share OASDI tax rate in effect for `year` (the latest rate carries forward). */
  oasdiEmployeeRate: (year: number): number => latestAtOrBefore(oasdiEmployeeRateTable, year)[1],
  bendPointBase: ssaJson.bendPointBase,
  earningsTest(year: number, priceFactor = 1): Projected<{ underFra: number; fraYear: number }> {
    const [tableYear, v] = latestAtOrBefore(earningsTestTable, year)
    const f = year > tableYear ? priceFactor : 1
    return { value: { underFra: v.underFra * f, fraYear: v.fraYear * f }, tableYear, projected: year > tableYear }
  },
  /** Full retirement age in months for a birth year (SSA uses Jan 1 births as the prior year). */
  fraMonths(birthYear: number): number {
    const entries = Object.entries(ssaJson.fraByBirthYear)
      .map(([y, v]) => [Number(y), v] as const)
      .sort((a, b) => a[0] - b[0])
    let fra = entries[0]![1]
    for (const [y, v] of entries) if (birthYear >= y) fra = v
    return fra[0]! * 12 + fra[1]!
  },
  /** Survivor FRA in months (the survivor schedule lags the retirement schedule by two years). */
  survivorFraMonths(birthYear: number): number {
    const entries = Object.entries(ssaJson.survivorFraByBirthYear)
      .map(([y, v]) => [Number(y), v] as const)
      .sort((a, b) => a[0] - b[0])
    let fra = entries[0]![1]
    for (const [y, v] of entries) if (birthYear >= y) fra = v
    return fra[0]! * 12 + fra[1]!
  },
  survivorReductionAt60: ssaJson.survivorReductionAt60,
  trusteesPreset(name: string): { effective: string; payablePercent: number }[] {
    return (ssaJson.trusteesPresets as Record<string, { effective: string; payablePercent: number }[]>)[name] ?? []
  },
}

/** A value for each filing status. */
function byStatus<V>(f: (status: FilingStatus) => V): Record<FilingStatus, V> {
  return { mfj: f('mfj'), single: f('single'), hoh: f('hoh') }
}

// ---------- federal tax ----------

type FederalYear = (typeof federalJson.years)['2026']
const federalTable = numKeyed(federalJson.years as Record<string, FederalYear>)

export type FederalParams = {
  /** Ordinary brackets as [start, rate]; rates include any future-tax add-on (`rateShift`). */
  brackets: Record<FilingStatus, [number, number][]>
  /** Points added to every ordinary rate this year (0 under current law). */
  rateShift: number
  standardDeduction: Record<FilingStatus, number>
  additional65: Record<FilingStatus, number>
  ltcg: Record<FilingStatus, [number, number]>
  /** The capital gains rates for the bands that ltcg's breakpoints divide; the nonzero ones carry `rateShift`. */
  ltcgRates: [number, number, number]
  /** Child tax credit per qualifying child and its refundable maximum, indexed and rounded down to $100. */
  childTaxCredit: { perChild: number; refundableMax: number }
}

/**
 * User assumptions about federal income tax beyond current law (both zero = current law). These are not rule data:
 * they model possible future legislation, so they come from the scenario rather than from data/rules.
 */
export type FederalPolicy = {
  /** Added to every ordinary bracket rate from `fromYear` on (0.03 = 3 points). */
  rateIncrease: number
  fromYear: number
  /** Indexed amounts grow this much less than inflation each year after the latest table year. */
  indexingGap: number
}

export const CURRENT_LAW: FederalPolicy = { rateIncrease: 0, fromYear: 0, indexingGap: 0 }

export const federalRules = {
  latestYear: Math.max(...federalTable.keys()),
  /**
   * Parameters for `year`. After the latest table year, indexed amounts scale by `priceFactor` (the price level
   * relative to the table year), reduced by `policy.indexingGap` per projected year.
   */
  params(year: number, priceFactor = 1, policy: FederalPolicy = CURRENT_LAW): Projected<FederalParams> {
    const [tableYear, v] = latestAtOrBefore(federalTable, year)
    const f = year > tableYear ? priceFactor / (1 + policy.indexingGap) ** (year - tableYear) : 1
    const shift = year >= policy.fromYear ? policy.rateIncrease : 0
    const scaleBrackets = (b: number[][]) =>
      b.map(([lo, r]) => [lo! * f, Math.min(1, Math.max(0, r! + shift))] as [number, number])
    return {
      value: {
        brackets: byStatus((st) => scaleBrackets(v.brackets[st])),
        rateShift: shift,
        standardDeduction: byStatus((st) => v.standardDeduction[st] * f),
        additional65: byStatus((st) => v.additional65[st] * f),
        ltcg: byStatus((st) => [v.ltcg[st][0]! * f, v.ltcg[st][1]! * f] as [number, number]),
        // A higher-tax future raises the 15% and 20% rates with the ordinary ones; the 0% band stays 0.
        ltcgRates: federalJson.unindexed.ltcgRates.map((r) => (r > 0 ? Math.min(1, Math.max(0, r + shift)) : 0)) as [
          number,
          number,
          number,
        ],
        childTaxCredit: {
          perChild: roundDown100(v.childTaxCredit.perChild * f),
          refundableMax: roundDown100(v.childTaxCredit.refundableMax * f),
        },
      },
      tableYear,
      projected: year > tableYear,
    }
  },
  ssTaxation: federalJson.unindexed.ssTaxation as Record<FilingStatus, [number, number]>,
  /** The shares of benefits taxed between the base amounts and above the second (Pub 915). */
  ssInclusion: federalJson.unindexed.ssInclusion,
  /** An HSA's non-medical withdrawal: its additional tax, none from the age (IRC 223(f)(4)). */
  hsaNonMedical: federalJson.unindexed.hsaNonMedical,
  niit: federalJson.unindexed.niit,
  seniorDeduction: federalJson.unindexed.seniorDeduction,
  payroll: federalJson.unindexed.payroll,
  itemized: federalJson.unindexed.itemized,
  childTaxCredit: federalJson.unindexed.childTaxCredit,
}

/** IRC 24(i) rounds the indexed credit down to a multiple of $100. */
function roundDown100(x: number): number {
  return Math.floor(x / 100 + 1e-9) * 100
}

// ---------- working-years federal items ----------

type SliYear = (typeof workingJson.studentLoanInterest.years)['2025']
const sliTable = numKeyed(workingJson.studentLoanInterest.years as Record<string, SliYear>)
type QbiYear = (typeof workingJson.qbi.years)['2026']
const qbiTable = numKeyed(workingJson.qbi.years as Record<string, QbiYear>)

export const workingYearsRules = {
  /** Student loan interest deduction (IRC 221); phase-out amounts are projected by `priceFactor` past the table. */
  studentLoanInterest(
    year: number,
    priceFactor = 1,
  ): Projected<{
    maxDeduction: number
    phaseoutStart: Record<FilingStatus, number>
    phaseoutRange: Record<FilingStatus, number>
  }> {
    const [tableYear, v] = latestAtOrBefore(sliTable, year)
    const f = year > tableYear ? priceFactor : 1
    return {
      value: {
        maxDeduction: workingJson.studentLoanInterest.maxDeduction,
        phaseoutStart: byStatus((st) => v.phaseoutStart[st] * f),
        phaseoutRange: byStatus((st) => v.phaseoutRange[st]),
      },
      tableYear,
      projected: year > tableYear,
    }
  },
  /** Qualified business income deduction (IRC 199A): rate and the threshold above which limits apply. */
  qbi(year: number, priceFactor = 1): Projected<{ rate: number; threshold: Record<FilingStatus, number> }> {
    const [tableYear, v] = latestAtOrBefore(qbiTable, year)
    const f = year > tableYear ? priceFactor : 1
    return {
      value: { rate: workingJson.qbi.rate, threshold: byStatus((st) => v.threshold[st] * f) },
      tableYear,
      projected: year > tableYear,
    }
  },
}

// ---------- contribution limits ----------

type LimitsYear = (typeof limitsJson.years)['2026']
const limitsTable = numKeyed(limitsJson.years as Record<string, LimitsYear>)

/** Rounds a projected limit down to the Code's step (402(g)(4), 414(v)(2)(C), 415(d)(4), 219(b)(5)(C), 223(g)). */
const stepDown = (x: number, step: number) => Math.floor(x / step + 1e-9) * step

export interface ContributionLimits {
  deferral: number
  catchUp: number
  catchUp6063: number
  annualAdditions: number
  /** IRC 401(a)(17): the most compensation a contribution is figured on. */
  compensation: number
  rothCatchUpWages: number
  ira: number
  iraCatchUp: number
  rothIraPhaseout: Record<FilingStatus, [number, number]>
  traditionalIraCovered: Record<FilingStatus, [number, number]>
  traditionalIraSpouseCovered: [number, number]
  hsaSelf: number
  hsaFamily: number
  hsaCatchUp55: number
}

export const limitRules = {
  latestYear: Math.max(...limitsTable.keys()),
  /** The year's limits; past the latest table, indexed by `priceFactor` and rounded down to each limit's step. */
  params(year: number, priceFactor = 1): Projected<ContributionLimits> {
    const [tableYear, v] = latestAtOrBefore(limitsTable, year)
    const r = limitsJson.rounding
    const f = year > tableYear ? priceFactor : 1
    const idx = (x: number, step: number) => (f === 1 ? x : stepDown(x * f, step))
    const range = (p: number[]): [number, number] => [idx(p[0]!, r.phaseout), idx(p[1]!, r.phaseout)]
    return {
      value: {
        deferral: idx(v.deferral, r.deferral),
        catchUp: idx(v.catchUp, r.catchUp),
        catchUp6063: idx(v.catchUp6063, r.catchUp6063),
        annualAdditions: idx(v.annualAdditions, r.annualAdditions),
        compensation: idx(v.compensation, r.compensation),
        rothCatchUpWages: idx(v.rothCatchUpWages, r.rothCatchUpWages),
        ira: idx(v.ira, r.ira),
        iraCatchUp: idx(v.iraCatchUp, r.iraCatchUp),
        rothIraPhaseout: byStatus((st) => range(v.rothIraPhaseout[st])),
        traditionalIraCovered: byStatus((st) => range(v.traditionalIraCovered[st])),
        traditionalIraSpouseCovered: range(v.traditionalIraSpouseCovered),
        hsaSelf: idx(v.hsaSelf, r.hsa),
        hsaFamily: idx(v.hsaFamily, r.hsa),
        hsaCatchUp55: limitsJson.hsaCatchUp55,
      },
      tableYear,
      projected: year > tableYear,
    }
  },
}

// ---------- premium tax credit ----------

type PtcYear = (typeof ptcJson.years)['2026']
const ptcTable = numKeyed(ptcJson.years as Record<string, PtcYear>)

export const premiumTaxCreditRules = {
  /** The poverty line is projected by `priceFactor` past the table; the percentages are not. */
  params(
    year: number,
    priceFactor = 1,
  ): Projected<{
    povertyLine: { base: number; perPerson: number }
    maxPovertyPercent: number
    applicablePercentage: [number, number][]
  }> {
    const [tableYear, v] = latestAtOrBefore(ptcTable, year)
    const f = year > tableYear ? priceFactor : 1
    return {
      value: {
        povertyLine: { base: v.povertyLine.base * f, perPerson: v.povertyLine.perPerson * f },
        maxPovertyPercent: v.maxPovertyPercent,
        applicablePercentage: v.applicablePercentage as [number, number][],
      },
      tableYear,
      projected: year > tableYear,
    }
  },
}

// ---------- Medicare ----------

type MedicareYear = (typeof medicareJson.years)['2026']
const medicareTable = numKeyed(medicareJson.years as Record<string, MedicareYear>)

export type MedicareParams = {
  partBStandardMonthly: number
  partDBaseMonthly: number
  thresholds: Record<FilingStatus, number[]>
  partBMonthlyTotal: number[]
  partDMonthlyAdd: number[]
}

export const medicareRules = {
  latestYear: Math.max(...medicareTable.keys()),
  /**
   * `priceFactor` scales IRMAA thresholds (CPI-U indexed); `premiumFactor` scales premiums, which follow
   * Medicare cost growth rather than CPI.
   */
  params(year: number, priceFactor = 1, premiumFactor = 1): Projected<MedicareParams> {
    const [tableYear, v] = latestAtOrBefore(medicareTable, year)
    const projected = year > tableYear
    const f = projected ? priceFactor : 1
    const p = projected ? premiumFactor : 1
    return {
      value: {
        partBStandardMonthly: v.partBStandardMonthly * p,
        partDBaseMonthly: v.partDBaseMonthly * p,
        thresholds: byStatus((st) => v.irmaa.thresholds[st].map((t) => t * f)),
        partBMonthlyTotal: v.irmaa.partBMonthlyTotal.map((t) => t * p),
        partDMonthlyAdd: v.irmaa.partDMonthlyAdd.map((t) => t * p),
      },
      tableYear,
      projected,
    }
  },
}

// ---------- South Carolina ----------

type ScYear = (typeof scJson.years)['2026']
const scTable = numKeyed(scJson.years as Record<string, ScYear>)

export const scRules = {
  latestYear: Math.max(...scTable.keys()),
  leviesPersonalProperty: scJson.leviesPersonalProperty,
  /** Bracket and SCIAD amounts are indexed (S.C. Code 12-6-520); deduction amounts are fixed in statute. */
  params(year: number, priceFactor = 1): Projected<ScYear> {
    const [tableYear, v] = latestAtOrBefore(scTable, year)
    const f = year > tableYear ? priceFactor : 1
    if (f === 1) return { value: v, tableYear, projected: false }
    const s = v.sciad
    return {
      value: {
        ...v,
        rates: { ...v.rates, bracket: v.rates.bracket * f, highSubtract: v.rates.highSubtract * f },
        sciad: {
          amount: byStatus((st) => s.amount[st] * f),
          phaseoutStart: byStatus((st) => s.phaseoutStart[st] * f),
          phaseoutDenominator: byStatus((st) => s.phaseoutDenominator[st] * f),
        },
      },
      tableYear,
      projected: true,
    }
  },
}

// ---------- RMD and life expectancy ----------

const uniformTable = numKeyed(rmdJson.uniformLifetime)
const singleTable = numKeyed(rmdJson.singleLife)

export const rmdRules = {
  rmdAge(birthYear: number): number {
    for (const r of rmdJson.rmdAgeByBirthYear) if (birthYear <= r.through) return r.age
    return 75
  },
  /** Uniform Lifetime Table divisor (Table III). Ages below the table use the first entry. */
  uniformDivisor(age: number): number {
    const a = Math.min(Math.max(age, 72), 120)
    return uniformTable.get(a)!
  },
  /** Single Life Expectancy (Table I). */
  singleLife(age: number): number {
    const a = Math.min(Math.max(Math.floor(age), 0), 120)
    return singleTable.get(a)!
  },
}

// ---------- SSA period life table ----------

export const lifeTable = {
  effectiveYear: lifeJson.effectiveYear,
  /** Survivors l(x) per 100,000 births. */
  lx(sex: 'male' | 'female'): readonly number[] {
    return sex === 'male' ? lifeJson.male : lifeJson.female
  },
}

// ---------- college costs and 529 plans [FR-GOAL-3, FR-GOAL-12] ----------

export type CollegePreset = keyof typeof collegeJson.presets

export const collegeRules = {
  tableYear: collegeJson.tableYear,
  /** A preset's published yearly cost of attendance (tuition and fees plus room and board), table-year dollars. */
  cost(preset: CollegePreset): number {
    const p = collegeJson.presets[preset]
    return p.tuition + p.roomAndBoard
  },
  label: (preset: CollegePreset): string => collegeJson.presets[preset].label,
}

const edu529Table = numKeyed(edu529Json.years)

export const education529Rules = {
  /** The yearly cap on tax-free 529 withdrawals for K–12 tuition, per beneficiary (not indexed). */
  k12Cap: (year: number): number => latestAtOrBefore(edu529Table, year)[1].k12Cap,
}

// ---------- gift tax annual exclusion [FR-GOAL-15, D: OQ-BLD-24] ----------

const giftTable = numKeyed(giftJson.years)

export const giftRules = {
  latestYear: Math.max(...giftTable.keys()),
  /** The year's annual exclusion per donor and recipient; past the latest table, indexed and rounded down. */
  annualExclusion(year: number, priceFactor = 1): number {
    const [tableYear, v] = latestAtOrBefore(giftTable, year)
    if (year <= tableYear) return v.annualExclusion
    return Math.floor((v.annualExclusion * priceFactor) / giftJson.rounding) * giftJson.rounding
  },
}

// ---------- non-qualified deferred annuities [FR-RET-10, FR-TAX-14] ----------

export const annuityRules = {
  /** The age from which a withdrawal carries no additional tax (IRC 72(q)(2)(A)). */
  earlyAge: annuityJson.earlyAge,
  /** The additional tax on a withdrawal's taxable part before that age (IRC 72(q)(1)). */
  additionalTaxRate: annuityJson.additionalTaxRate,
}

// ---------- early distributions from retirement accounts [FR-TAX-15] ----------

export const earlyDistributionRules = {
  /** The age from which a distribution carries no additional tax (IRC 72(t)(2)(A)(i)). */
  earlyAge: earlyJson.earlyAge,
  /** The additional tax on the part of an early distribution included in income (IRC 72(t)(1)). */
  additionalTaxRate: earlyJson.additionalTaxRate,
  /** Leaving work in or after the year of this age frees that employer's plan of the tax (IRC 72(t)(2)(A)(v)). */
  separationAge: earlyJson.separationAge,
}
