import type { ContributionLimits, FilingStatus } from '../rules/tables.ts'
import { hsaLimit, iraContribution, planContribution } from './contributions.ts'
import type { EngineContribution } from './prepareBuilding.ts'

// One year's saving from pay [FR-BLD-2, FR-BLD-3]: each adult's contributions in list order, employer plans first so
// IRA deductibility knows who is covered, capped by the year's limits. Traditional deferrals leave income-tax wages
// (FICA still applies); deductible IRA and HSA contributions come off ordinary income; employer contributions are
// deposited without passing through the household's cash. Dollars, nominal.

export interface SavingInput {
  contributions: readonly EngineContribution[]
  year: number
  price: number
  ages: readonly [number, number]
  wages: readonly [number, number]
  /** Net self-employment earnings, which count as compensation for an IRA. */
  selfEmployment: readonly [number, number]
  priorWages: readonly [number, number]
  /** Months each adult is alive and before Medicare this year (for the HSA limit). */
  hsaMonths: readonly [number, number]
  family: boolean
  magiEstimate: number
  status: FilingStatus
  limits: ContributionLimits
}

export interface SavingResult {
  /** Deposits by engine account index. */
  deposits: Map<number, number>
  /** The household's own contributions (cash out of pay). */
  employee: number
  employer: number
  /** Traditional deferrals per person (not income-tax wages). */
  preTax: [number, number]
  /** Deductible IRA and HSA contributions (off ordinary income). */
  deductible: number
  warnings: string[]
}

export function savingFromPay(i: SavingInput): SavingResult {
  const out: SavingResult = {
    deposits: new Map(),
    employee: 0,
    employer: 0,
    preTax: [0, 0],
    deductible: 0,
    warnings: [],
  }
  const deposit = (account: number, amount: number) => {
    if (amount > 0) out.deposits.set(account, (out.deposits.get(account) ?? 0) + amount)
  }
  const deferred: [number, number] = [0, 0]
  const covered: [boolean, boolean] = [false, false]
  const iraUsed: [number, number] = [0, 0]
  const hsaUsed: [number, number] = [0, 0]
  const elected = (c: EngineContribution, pay: number) =>
    c.percent !== undefined ? c.percent * pay : (c.amount ?? 0) * i.price
  // Employer plans first.
  for (const c of i.contributions) {
    if (c.kind !== 'plan') continue
    const p = c.person
    const pay = i.wages[p]
    if (pay <= 0) continue
    const r = planContribution({
      pay,
      elected: elected(c, pay),
      rothShare: c.rothShare,
      match: c.match,
      nonElective: c.nonElective,
      age: i.ages[p],
      otherDeferrals: deferred[p],
      priorYearWages: i.priorWages[p],
      rothCatchUpRuleInForce: i.year >= 2026,
      limits: i.limits,
    })
    deferred[p] += r.traditional + r.roth
    covered[p] = true
    deposit(c.account, r.traditional + r.employer)
    deposit(c.rothAccount, r.roth)
    out.employee += r.traditional + r.roth
    out.employer += r.employer
    out.preTax[p] += r.traditional
    out.warnings.push(...r.warnings)
  }
  for (const c of i.contributions) {
    if (c.kind === 'plan') continue
    const p = c.person
    const compensation = i.wages[p] + Math.max(0, i.selfEmployment[p])
    if (compensation <= 0) continue
    const want = elected(c, compensation)
    if (c.kind === 'ira') {
      const r = iraContribution({
        elected: want,
        kind: c.iraKind,
        age: i.ages[p],
        compensation,
        magi: i.magiEstimate,
        status: i.status,
        covered: covered[p],
        spouseCovered: covered[p === 0 ? 1 : 0],
        otherIra: iraUsed[p],
        limits: i.limits,
      })
      iraUsed[p] += r.contributed
      deposit(c.account, r.contributed)
      out.employee += r.contributed
      out.deductible += r.deductible
      out.warnings.push(...r.warnings)
    } else if (c.kind === 'hsa') {
      const room = Math.max(0, hsaLimit(i.family, i.ages[p], i.hsaMonths[p], i.limits) - hsaUsed[p])
      const amt = Math.min(want, room)
      if (want - amt > 0.5)
        out.warnings.push('The HSA contribution is above this year’s limit; the excess isn’t contributed.')
      hsaUsed[p] += amt
      deposit(c.account, amt)
      out.employee += amt
      out.deductible += amt
    } else {
      deposit(c.account, want)
      out.employee += want
    }
  }
  return out
}
