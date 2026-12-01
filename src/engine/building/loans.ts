// Loan amortization, shared by the budget (loan-payment lines, FR-BUD-6) and the Building Years engine (P8). A level
// monthly payment pays the month's interest (the balance times the monthly rate) first and the rest goes to principal;
// any extra payment is all principal; the last payment is only what is owed. Unit-agnostic: the budget passes integer
// cents and rounds each month's interest to the cent, as lenders do; the planning engine passes dollars unrounded.

export interface AmortizationRow {
  /** 1-based payment number. */
  n: number
  interest: number
  principal: number
  /** Balance after this payment. */
  balance: number
}

export interface AmortizationInput {
  balance: number
  /** Annual rate as a fraction. */
  annualRate: number
  /** Level payment (interest and principal). */
  payment: number
  /** Regular extra principal with each payment. */
  extra?: number
  /** Rounds each month's interest (Math.round for cents); none by default. */
  round?: (x: number) => number
}

/** The next `count` payments, stopping when the loan is paid off. A payment that doesn't cover interest never pays off. */
export function amortize(input: AmortizationInput, count: number): AmortizationRow[] {
  const i = input.annualRate / 12
  const round = input.round ?? ((x: number) => x)
  const rows: AmortizationRow[] = []
  let balance = input.balance
  for (let n = 1; n <= count && balance > 0; n++) {
    const interest = round(balance * i)
    const principal = Math.min(balance, Math.max(0, input.payment - interest) + (input.extra ?? 0))
    balance -= principal
    rows.push({ n, interest, principal, balance })
  }
  return rows
}

/** The level payment that retires `balance` in `n` monthly payments. */
export function levelPayment(balance: number, annualRate: number, n: number): number {
  const i = annualRate / 12
  return i === 0 ? balance / n : (balance * i) / (1 - (1 + i) ** -n)
}

// ---- Debts and payoff strategies [FR-GOAL-5, FR-GOAL-6, FR-GOAL-7, D: OQ-BLD-7, D: OQ-BLD-9] ----
// Each loan amortizes monthly: interest on the balance, then the required payment. A monthly extra, plus the payments
// of loans already paid off, goes to one loan at a time in the strategy's order: the highest rate first (avalanche),
// the smallest balance first (snowball), or a chosen loan first (targeted). "Minimum" pays only what's required. A
// loan's own extra principal and lump sums (the mortgage's, FR-GOAL-6) go to it directly. A refinance changes the rate
// and the payment from its month, with closing costs paid then; a forgiveness removes its amount (or the rest).

export interface LoanSpec {
  id: string
  /** The balance after the payment of `asOf`, the statement month (a month index, year × 12 + month − 1). */
  balance: number
  asOf: number
  annualRate: number
  payment: number
  extraMonthly?: number
  lumpSums?: readonly { month: number; amount: number }[]
  refinances?: readonly { month: number; rate: number; termMonths?: number; payment?: number; closingCosts: number }[]
  forgiveness?: { month: number; amount?: number }
}

export interface DebtPlan {
  kind: 'minimum' | 'avalanche' | 'snowball' | 'targeted'
  extraMonthly: number
  target?: string
}

export interface LoanYear {
  interest: number
  principal: number
  /** Interest and principal paid (closing costs and forgiveness are separate). */
  paid: number
  closingCosts: number
  forgiven: number
  /** The balance at the year's end. */
  balance: number
}

export interface LoanOutcome {
  id: string
  /** The month of the last payment; null if still owed at the schedule's end. */
  payoff: number | null
  totalInterest: number
  totalPaid: number
  forgiven: number
}

export interface DebtSchedule {
  outcomes: Map<string, LoanOutcome>
  /** Per calendar year, per loan. */
  years: Map<number, Map<string, LoanYear>>
  /** The strategy's extra that found no loan to pay (all paid off), per year. */
  unusedExtra: Map<number, number>
}

const EPS = 1e-6

/** Runs every loan month by month from the month after its statement through `through` (a month index). */
export function scheduleDebts(specs: readonly LoanSpec[], plan: DebtPlan, through: number): DebtSchedule {
  const loans = specs.map((s) => ({
    s,
    balance: s.balance,
    rate: s.annualRate,
    payment: s.payment,
    paidOff: s.balance <= EPS,
    out: {
      id: s.id,
      payoff: s.balance <= EPS ? s.asOf : null,
      totalInterest: 0,
      totalPaid: 0,
      forgiven: 0,
    } as LoanOutcome,
  }))
  const years = new Map<number, Map<string, LoanYear>>()
  const unusedExtra = new Map<number, number>()
  const yearOf = (m: number) => Math.floor(m / 12)
  const bucket = (m: number, id: string): LoanYear => {
    const y = yearOf(m)
    let ym = years.get(y)
    if (!ym) {
      ym = new Map()
      years.set(y, ym)
    }
    let b = ym.get(id)
    if (!b) {
      b = { interest: 0, principal: 0, paid: 0, closingCosts: 0, forgiven: 0, balance: 0 }
      ym.set(id, b)
    }
    return b
  }
  const start = Math.min(...specs.map((s) => s.asOf + 1))
  let freed = 0
  for (let m = start; m <= through; m++) {
    const active = loans.filter((l) => !l.paidOff && m > l.s.asOf)
    const owed = new Map<(typeof loans)[number], number>()
    for (const l of active) {
      const b = bucket(m, l.s.id)
      for (const r of l.s.refinances ?? []) {
        if (r.month !== m) continue
        l.rate = r.rate
        l.payment = r.payment ?? (r.termMonths ? levelPayment(l.balance, r.rate, r.termMonths) : l.payment)
        b.closingCosts += r.closingCosts
      }
      if (l.s.forgiveness?.month === m) {
        const f = Math.min(l.balance, l.s.forgiveness.amount ?? l.balance)
        l.balance -= f
        b.forgiven += f
        l.out.forgiven += f
      }
      const interest = l.balance * (l.rate / 12)
      b.interest += interest
      l.out.totalInterest += interest
      let due = l.balance + interest
      // The required payment, then the loan's own extra principal and lump sums.
      let pay = Math.min(due, l.payment)
      for (const ls of l.s.lumpSums ?? []) if (ls.month === m) pay += ls.amount
      pay = Math.min(due, pay + (l.s.extraMonthly ?? 0))
      due -= pay
      b.paid += pay
      l.out.totalPaid += pay
      owed.set(l, due)
    }
    // The strategy's extra, in its order.
    let pool = plan.kind === 'minimum' ? 0 : plan.extraMonthly + freed
    const order = [...owed.keys()].filter((l) => owed.get(l)! > EPS)
    const byRate = (a: (typeof loans)[number], b: (typeof loans)[number]) =>
      b.rate - a.rate || owed.get(a)! - owed.get(b)!
    if (plan.kind === 'snowball') order.sort((a, b) => owed.get(a)! - owed.get(b)! || b.rate - a.rate)
    else order.sort(byRate)
    if (plan.kind === 'targeted' && plan.target !== undefined) {
      const t = order.findIndex((l) => l.s.id === plan.target)
      if (t > 0) order.unshift(...order.splice(t, 1))
    }
    for (const l of order) {
      if (pool <= EPS) break
      const add = Math.min(pool, owed.get(l)!)
      owed.set(l, owed.get(l)! - add)
      pool -= add
      bucket(m, l.s.id).paid += add
      l.out.totalPaid += add
    }
    if (pool > EPS && plan.kind !== 'minimum') unusedExtra.set(yearOf(m), (unusedExtra.get(yearOf(m)) ?? 0) + pool)
    for (const [l, due] of owed) {
      l.balance = Math.max(0, due)
      if (l.balance <= EPS) {
        l.balance = 0
        l.paidOff = true
        l.out.payoff = m
        // Its payment joins the extra from next month (the snowball or avalanche rolls over).
        if (plan.kind !== 'minimum') freed += l.payment
      }
    }
    for (const l of loans) if (m > l.s.asOf && years.get(yearOf(m))?.get(l.s.id)) bucket(m, l.s.id).balance = l.balance
  }
  // Principal is what was paid less interest, per year.
  for (const ym of years.values()) for (const b of ym.values()) b.principal = b.paid - b.interest
  return { outcomes: new Map(loans.map((l) => [l.s.id, l.out])), years, unusedExtra }
}
