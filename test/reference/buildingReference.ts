// Reference implementations for the working years [NFR-TEST-13]: deliberately plain, slow and independent of the
// production modules in src/engine/building. They share only the rule data (read here straight from the JSON, not
// through limitRules) and are re-derived from the requirements and the IRS rules: wages month by month, contribution
// limits, loans one month at a time, and the waterfall with a brute-force search for each deductible step's cost.

import limits from '../../data/rules/irs/limits.json'

// ---------- wages (FR-BLD-1) ----------

export type RefWork = {
  salary: number
  changes: { date: string; salary?: number; raise?: number }[]
  bonuses: { amount: number; date: string; yearly: boolean; until?: string }[]
  retireAt?: string
}

const monthIndex = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1

/** Pay by year: the salary in force each month (base-date dollars) grown by `growth` a year, plus bonuses. */
export function refWages(
  w: RefWork,
  base: string,
  lastYear: number,
  growth: number,
): { year: number; wages: number }[] {
  const b = monthIndex(base)
  const stop = w.retireAt ? monthIndex(w.retireAt) : Infinity
  const out: { year: number; wages: number }[] = []
  for (let year = Number(base.slice(0, 4)); year <= lastYear; year++) {
    let total = 0
    for (let month = 0; month < 12; month++) {
      const m = year * 12 + month
      if (m < b || m >= stop) continue
      // The salary in force: replay every change dated on or before this month, oldest first.
      let salary = w.salary
      for (const c of [...w.changes].sort((x, y) => monthIndex(x.date) - monthIndex(y.date))) {
        if (monthIndex(c.date) > m) break
        salary = c.salary !== undefined ? c.salary : salary * (1 + (c.raise ?? 0))
      }
      const scale = (1 + growth) ** ((m - b) / 12)
      total += (salary / 12) * scale
      for (const bonus of w.bonuses) {
        const bm = monthIndex(bonus.date)
        const ok = bonus.yearly
          ? m >= bm && m % 12 === bm % 12 && (!bonus.until || m <= monthIndex(bonus.until))
          : m === bm
        if (ok) total += bonus.amount * scale
      }
    }
    out.push({ year, wages: total })
  }
  return out
}

// ---------- contribution limits (FR-BLD-2) ----------

type Y = (typeof limits.years)['2026']
const table = limits.years as Record<string, Y>

/** The year's limits from the table (the latest year at or before it), unindexed. */
export function refLimits(year: number): Y {
  const years = Object.keys(table)
    .map(Number)
    .filter((y) => y <= year)
  return table[String(years.length ? Math.max(...years) : 2025)]!
}

/** An employer plan: deferral, its Roth part, and the employer's money (match and non-elective). */
export function refPlan(i: {
  pay: number
  elected: number
  rothShare: number
  match: { rate: number; upTo: number }[]
  nonElective: number
  age: number
  otherDeferrals: number
  priorYearWages: number
  year: number
}): { traditional: number; roth: number; employer: number } {
  const L = refLimits(i.year)
  let catchUpLimit = 0
  if (i.age >= 50) catchUpLimit = L.catchUp
  if (i.age >= 60 && i.age <= 63) catchUpLimit = L.catchUp6063
  const total = L.deferral + catchUpLimit
  const deferral = Math.max(0, Math.min(i.elected, total - i.otherDeferrals, i.pay))
  // The part of this plan's deferral beyond the base limit (after the other plans) is catch-up.
  const before = i.otherDeferrals
  const after = i.otherDeferrals + deferral
  const catchUp = Math.max(0, after - L.deferral) - Math.max(0, before - L.deferral)
  let roth = deferral * i.rothShare
  if (i.year >= 2026 && catchUp > 0 && i.priorYearWages > L.rothCatchUpWages)
    roth = Math.max(roth, Math.min(deferral, catchUp))
  // Match: walk the deferral's share of pay through the tiers.
  let left = deferral / i.pay
  let match = 0
  for (const t of i.match) {
    const take = Math.max(0, Math.min(left, t.upTo))
    match += t.rate * take * i.pay
    left -= take
  }
  let employer = match + i.nonElective * i.pay
  const cap = Math.min(L.annualAdditions, i.pay)
  if (deferral - catchUp + employer > cap) employer = Math.max(0, cap - (deferral - catchUp))
  return { traditional: deferral - roth, roth, employer }
}

/** The Pub 590-A phase-out: the limit's share of the range left, up to $10, at least $200 if not zero. */
export function refPhase(limit: number, magi: number, lo: number, hi: number): number {
  if (magi <= lo) return limit
  if (magi >= hi) return 0
  let x = (limit * (hi - magi)) / (hi - lo)
  x = Math.ceil(x / 10) * 10
  if (x < 200) x = 200
  return Math.min(limit, x)
}

// ---------- loans (FR-GOAL-5) ----------

export type RefLoan = { id: string; balance: number; rate: number; payment: number }

/** Months until every loan is paid, with a monthly extra toward one loan at a time; payoff month and interest. */
export function refLoans(
  loans: RefLoan[],
  kind: 'minimum' | 'avalanche' | 'snowball',
  extra: number,
  months: number,
): Map<string, { payoff: number | null; interest: number }> {
  const bal = new Map(loans.map((l) => [l.id, l.balance]))
  const out = new Map(loans.map((l) => [l.id, { payoff: l.balance <= 0 ? 0 : (null as number | null), interest: 0 }]))
  let rolled = 0
  for (let m = 1; m <= months; m++) {
    const owe = new Map<string, number>()
    for (const l of loans) {
      const b = bal.get(l.id)!
      if (b <= 1e-6) continue
      const interest = (b * l.rate) / 12
      out.get(l.id)!.interest += interest
      owe.set(l.id, b + interest - Math.min(b + interest, l.payment))
    }
    if (kind !== 'minimum') {
      let pool = extra + rolled
      const ids = [...owe.keys()].filter((id) => owe.get(id)! > 1e-6)
      ids.sort((a, b) => {
        const la = loans.find((l) => l.id === a)!
        const lb = loans.find((l) => l.id === b)!
        return kind === 'snowball'
          ? owe.get(a)! - owe.get(b)! || lb.rate - la.rate
          : lb.rate - la.rate || owe.get(a)! - owe.get(b)!
      })
      for (const id of ids) {
        const pay = Math.min(pool, owe.get(id)!)
        owe.set(id, owe.get(id)! - pay)
        pool -= pay
      }
    }
    for (const [id, o] of owe) {
      bal.set(id, Math.max(0, o))
      if (o <= 1e-6 && out.get(id)!.payoff === null) {
        out.get(id)!.payoff = m
        if (kind !== 'minimum') rolled += loans.find((l) => l.id === id)!.payment
      }
    }
  }
  return out
}

// ---------- the waterfall (FR-BLD-4) ----------

export type RefStep = { room: number; deductible: boolean }

/**
 * Fills the steps in order with the cash given. A deductible step's cost is its amount less the tax it saves; the
 * amount it takes is found by stepping down from its room in small decrements and then halving (slow and plain).
 */
export function refWaterfall(cash: number, steps: RefStep[], taxSaved: (deducted: number) => number): number[] {
  const amounts: number[] = []
  let deducted = 0
  for (const s of steps) {
    if (!s.deductible) {
      const a = Math.max(0, Math.min(s.room, cash))
      amounts.push(a)
      cash -= a
      continue
    }
    const cost = (a: number) => a - (taxSaved(deducted + a) - taxSaved(deducted))
    let lo = 0
    let hi = s.room
    if (cost(hi) <= cash) lo = hi
    else
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2
        if (cost(mid) <= cash) lo = mid
        else hi = mid
      }
    const c = cost(lo)
    amounts.push(lo)
    cash -= c
    deducted += lo
  }
  return amounts
}
