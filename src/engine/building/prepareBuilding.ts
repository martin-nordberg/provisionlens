import type { ScenarioT } from '../../schema/model.ts'
import { parseYM, type YM, ymYear } from '../core/dates.ts'
import { DebtBook, type LoanSpec, type LoanYear } from './loans.ts'

// The working years' inputs for the simulation [FR-BLD-2, FR-BLD-3, FR-GOAL-5 to FR-GOAL-7]: saving from pay resolved
// to the engine's accounts, the debts as a book already run to the base date, and the home mortgage's own schedule
// when it has extra principal, lump sums or refinances.

export type ContributionKind = 'plan' | 'ira' | 'hsa' | 'other' | 'sep' | 'solo'

export interface EngineContribution {
  person: 0 | 1
  kind: ContributionKind
  /** Where the traditional (or only) part goes, and where the Roth part goes, by engine account index. */
  account: number
  rothAccount: number
  iraKind: 'traditional' | 'roth'
  percent?: number
  /** Yearly, base-date dollars. */
  amount?: number
  rothShare: number
  match: { rate: number; upTo: number }[]
  nonElective: number
}

type Accounts = ScenarioT['accounts']

const ownerOf = (a: Accounts[number]): 0 | 1 => (('owner' in a ? a.owner : a.beneficiary) === 'person2' ? 1 : 0)

/** Saving from pay for each adult, resolved to account indexes (the scenario's accounts keep their order). */
export function prepareContributions(scenario: ScenarioT): EngineContribution[] {
  const accts = scenario.accounts
  // By id or label, or for saving from a paycheck (P15.7), by the ledger account the plan account is linked to.
  const find = (ref: string) => accts.findIndex((a) => a.id === ref || a.label === ref || a.ledgerAcctId === ref)
  const out: EngineContribution[] = []
  for (const [key, person] of [
    ['person1', 0],
    ['person2', 1],
  ] as const) {
    for (const c of scenario.work[key].contributions) {
      const i = find(c.account)
      if (i < 0) continue
      const acc = accts[i]!
      const sameOwner = (type: string) => accts.findIndex((a) => a.type === type && ownerOf(a) === person)
      let kind: ContributionKind = 'other'
      let account = i
      let rothAccount = i
      let iraKind: 'traditional' | 'roth' = 'traditional'
      let rothShare = c.rothShare
      if (acc.type === 'traditional_401k' || acc.type === 'roth_401k') {
        kind = 'plan'
        const trad = acc.type === 'traditional_401k' ? i : sameOwner('traditional_401k')
        const roth = acc.type === 'roth_401k' ? i : sameOwner('roth_401k')
        account = trad >= 0 ? trad : i
        rothAccount = roth >= 0 ? roth : i
        if (acc.type === 'roth_401k' && c.rothShare === 0) rothShare = 1
      } else if (acc.type === 'traditional_ira' || acc.type === 'roth_ira') {
        kind = 'ira'
        iraKind = acc.type === 'roth_ira' ? 'roth' : 'traditional'
      } else if (acc.type === 'hsa') {
        kind = 'hsa'
      }
      out.push({
        person,
        kind,
        account,
        rothAccount,
        iraKind,
        ...(c.percent !== undefined ? { percent: c.percent } : {}),
        ...(c.amount !== undefined ? { amount: c.amount } : {}),
        rothShare,
        match: c.match,
        nonElective: c.nonElective,
      })
    }
    // A business's SEP IRA or solo 401(k) [FR-BLD-10]: the employer rate rides in `nonElective`.
    for (const b of scenario.work[key].businesses) {
      if (!b.plan) continue
      const i = find(b.plan.account)
      if (i < 0) continue
      const r = b.plan.rothAccount ? find(b.plan.rothAccount) : -1
      out.push({
        person,
        kind: b.plan.kind === 'sep' ? 'sep' : 'solo',
        account: i,
        rothAccount: r >= 0 ? r : i,
        iraKind: 'traditional',
        ...(b.plan.deferralPercent !== undefined ? { percent: b.plan.deferralPercent } : {}),
        ...(b.plan.deferralAmount !== undefined ? { amount: b.plan.deferralAmount } : {}),
        rothShare: b.plan.rothShare,
        match: [],
        nonElective: b.plan.employerRate,
      })
    }
  }
  return out
}

/** Each adult's self-employed health insurance premiums (base-date dollars), for the deduction [FR-BLD-11]. */
export function seHealthPremiums(scenario: ScenarioT): [number, number] {
  const sum = (k: 'person1' | 'person2') => scenario.work[k].businesses.reduce((s, b) => s + b.healthInsurance, 0)
  return [sum('person1'), sum('person2')]
}

export interface PreparedDebts {
  /** Run through the month before the base date; each path runs a clone. */
  book: DebtBook
  /** Loans whose interest is student loan interest (deductible, IRC 221). */
  studentLoans: Set<string>
  labels: Map<string, string>
}

/** The scenario's debts as loans for the loan engine. */
export function debtSpecs(scenario: Pick<ScenarioT, 'debts'>): LoanSpec[] {
  return scenario.debts.map((d) => ({
    id: d.id ?? d.label,
    balance: d.balance,
    asOf: parseYM(d.asOf),
    annualRate: d.rate,
    payment: d.payment,
    refinances: d.refinances.map((r) => ({
      month: parseYM(r.date),
      rate: r.rate,
      ...(r.termMonths !== undefined ? { termMonths: r.termMonths } : {}),
      ...(r.payment !== undefined ? { payment: r.payment } : {}),
      closingCosts: r.closingCosts,
    })),
    ...(d.forgiveness
      ? {
          forgiveness: {
            month: parseYM(d.forgiveness.date),
            ...(d.forgiveness.amount !== undefined ? { amount: d.forgiveness.amount } : {}),
          },
        }
      : {}),
  }))
}

/** The scenario's debts and payoff strategy as a book, run to the base date. */
export function prepareDebts(scenario: ScenarioT, baseYM: YM): PreparedDebts {
  const specs = debtSpecs(scenario)
  const st = scenario.debtStrategy
  const target = st.target ? scenario.debts.find((d) => d.id === st.target || d.label === st.target) : undefined
  const book = new DebtBook(specs, {
    kind: st.kind,
    extraMonthly: st.extraMonthly,
    ...(target ? { target: target.id ?? target.label } : {}),
  })
  // A book whose loans all start later (planned vehicle loans) still begins at the base date.
  if (book.month > baseYM - 1) book.month = baseYM - 1
  book.runThrough(baseYM - 1)
  // Only the simulated years' payments count.
  book.years.clear()
  return {
    book,
    studentLoans: new Set(
      scenario.debts
        .filter((d) => d.kind === 'federal-student' || d.kind === 'private-student')
        .map((d) => d.id ?? d.label),
    ),
    labels: new Map(scenario.debts.map((d) => [d.id ?? d.label, d.label])),
  }
}

/**
 * The mortgage's yearly totals when it has extra principal, lump sums or refinances (its payments then aren't level),
 * from the base date through `endYear`; null for a plain mortgage, which keeps ssmodel's closed form [FR-GOAL-6].
 */
export function mortgageSchedule(
  m: NonNullable<NonNullable<ScenarioT['home']>['mortgage']>,
  baseYM: YM,
  endYear: number,
): Map<number, LoanYear> | null {
  const extras = (m.extraMonthly ?? 0) > 0 || (m.lumpSums?.length ?? 0) > 0 || (m.refinances?.length ?? 0) > 0
  if (!extras) return null
  const book = new DebtBook([mortgageSpec(m)], { kind: 'minimum', extraMonthly: 0 })
  book.runThrough(baseYM - 1)
  book.years.clear()
  const before = book.totalBalance()
  book.runThrough(endYear * 12 + 11)
  const out = new Map<number, LoanYear>()
  for (const [y, ym] of book.years) {
    if (y < ymYear(baseYM)) continue
    const b = ym.get('mortgage')
    if (b) out.set(y, b)
  }
  // The balance at the base date, for the year before the first simulated one.
  out.set(ymYear(baseYM) - 1, { interest: 0, principal: 0, paid: 0, closingCosts: 0, forgiven: 0, balance: before })
  return out
}

/** The home's mortgage as a loan for the loan engine, with its extra principal, lump sums and refinances. */
export function mortgageSpec(m: NonNullable<NonNullable<ScenarioT['home']>['mortgage']>, id = 'mortgage'): LoanSpec {
  return {
    id,
    balance: m.balance,
    asOf: parseYM(m.asOf),
    annualRate: m.rate,
    payment: m.payment,
    extraMonthly: m.extraMonthly ?? 0,
    lumpSums: (m.lumpSums ?? []).map((l) => ({ month: parseYM(l.date), amount: l.amount })),
    refinances: (m.refinances ?? []).map((r) => ({
      month: parseYM(r.date),
      rate: r.rate,
      ...(r.termMonths !== undefined ? { termMonths: r.termMonths } : {}),
      ...(r.payment !== undefined ? { payment: r.payment } : {}),
      closingCosts: r.closingCosts,
    })),
  }
}
