import type { ContributionLimits, FilingStatus } from '../rules/tables.ts'
import { deferralLimit, hsaLimit, iraContribution, planContribution } from './contributions.ts'
import type { EngineContribution } from './prepareBuilding.ts'
import { employerLimit, soloContribution } from './selfEmployment.ts'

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
  /** Net profit and the deductible half of SE tax, for SEP IRAs and solo 401(k)s [FR-BLD-10]. */
  seProfit: readonly [number, number]
  halfSe: readonly [number, number]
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
  /** The owner's deductible SEP and solo 401(k) contributions, which reduce qualified business income. */
  seRetirement: [number, number]
  warnings: string[]
  /** What's left under each limit after this saving, for the waterfall [FR-BLD-4]. */
  room: SavingRoom
}

export interface PlanRoom {
  person: 0 | 1
  account: number
  rothAccount: number
  rothShare: number
  pay: number
  deferral: number
  match: readonly { rate: number; upTo: number }[]
}

export interface SavingRoom {
  plans: PlanRoom[]
  /** Elective deferral room left per person (402(g) with catch-up), shared by their plans. */
  deferral: [number, number]
  /** IRA accounts the person saves to, and the room left in the year's IRA limit (shared by their IRAs). */
  iras: { person: 0 | 1; account: number; kind: 'traditional' | 'roth'; room: number }[]
  hsas: { person: 0 | 1; account: number; room: number }[]
  /** Each person's own saving into retirement plans and IRAs this year (for the savings target). */
  own: [number, number]
}

export function savingFromPay(i: SavingInput): SavingResult {
  const out: SavingResult = {
    deposits: new Map(),
    employee: 0,
    employer: 0,
    preTax: [0, 0],
    deductible: 0,
    seRetirement: [0, 0],
    warnings: [],
    room: { plans: [], deferral: [0, 0], iras: [], hsas: [], own: [0, 0] },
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
    out.room.own[p] += r.traditional + r.roth
    out.room.plans.push({
      person: p,
      account: c.account,
      rothAccount: c.rothAccount,
      rothShare: c.rothShare,
      pay,
      deferral: r.traditional + r.roth,
      match: c.match,
    })
    covered[p] = true
    deposit(c.account, r.traditional + r.employer)
    deposit(c.rothAccount, r.roth)
    out.employee += r.traditional + r.roth
    out.employer += r.employer
    out.preTax[p] += r.traditional
    out.warnings.push(...r.warnings)
  }
  // Then a business's SEP IRA or solo 401(k): the solo deferral shares the 402(g) limit with the employer plans.
  for (const c of i.contributions) {
    if (c.kind !== 'sep' && c.kind !== 'solo') continue
    const p = c.person
    const profit = i.seProfit[p]
    if (profit <= 0) continue
    const net = Math.max(0, profit - i.halfSe[p])
    if (c.kind === 'sep') {
      const employer = Math.min(c.nonElective * net, employerLimit(profit, i.halfSe[p], 0.25, i.limits))
      deposit(c.account, employer)
      out.employee += employer
      out.deductible += employer
      out.seRetirement[p] += employer
      out.room.own[p] += employer
    } else {
      const r = soloContribution({
        netProfit: profit,
        halfSe: i.halfSe[p],
        age: i.ages[p],
        otherDeferrals: deferred[p],
        electedDeferral: c.percent !== undefined ? c.percent * net : (c.amount ?? 0) * i.price,
        employerRate: c.nonElective,
        limits: i.limits,
      })
      deferred[p] += r.deferral
      const roth = r.deferral * c.rothShare
      deposit(c.account, r.deferral - roth + r.employer)
      deposit(c.rothAccount, roth)
      out.employee += r.deferral + r.employer
      out.deductible += r.deferral - roth + r.employer
      out.seRetirement[p] += r.deferral - roth + r.employer
      out.room.own[p] += r.deferral
      if (r.capped > 0.5)
        out.warnings.push('The solo 401(k) deferral is above this year’s limit; the excess isn’t contributed.')
    }
    covered[p] = true
  }
  for (const c of i.contributions) {
    if (c.kind === 'plan' || c.kind === 'sep' || c.kind === 'solo') continue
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
      out.room.own[p] += r.contributed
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
      out.room.hsas.push({ person: p, account: c.account, room: 0 })
      deposit(c.account, amt)
      out.employee += amt
      out.deductible += amt
    } else {
      deposit(c.account, want)
      out.employee += want
    }
  }
  // The room left under each limit.
  for (const p of [0, 1] as const) {
    if (out.room.plans.some((x) => x.person === p)) {
      const lim = deferralLimit(i.ages[p], i.limits)
      out.room.deferral[p] = Math.max(0, Math.min(lim.base + lim.catchUp, i.wages[p]) - deferred[p])
    }
  }
  for (const c of i.contributions) {
    const p = c.person
    const compensation = i.wages[p] + Math.max(0, i.selfEmployment[p])
    if (c.kind === 'ira' && compensation > 0) {
      const r = iraContribution({
        elected: Number.MAX_SAFE_INTEGER,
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
      out.room.iras.push({ person: p, account: c.account, kind: c.iraKind, room: r.contributed })
    }
  }
  for (const h of out.room.hsas) {
    h.room = Math.max(0, hsaLimit(i.family, i.ages[h.person], i.hsaMonths[h.person], i.limits) - hsaUsed[h.person])
  }
  return out
}
