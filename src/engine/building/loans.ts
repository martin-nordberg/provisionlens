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

type LoanState = {
  s: LoanSpec
  balance: number
  rate: number
  payment: number
  paidOff: boolean
  out: LoanOutcome
}

/**
 * The household's debts as they run, month by month: the simulation advances it a year at a time, with any extra
 * the year adds (the waterfall's debt step, P8.4) spread over the year's months on top of the plan's own extra.
 */
export class DebtBook {
  private loans: LoanState[]
  private readonly plan: DebtPlan
  private freed = 0
  /** The last month run. */
  month: number
  readonly years = new Map<number, Map<string, LoanYear>>()
  readonly unusedExtra = new Map<number, number>()

  constructor(specs: readonly LoanSpec[], plan: DebtPlan) {
    this.plan = plan
    this.loans = specs.map((s) => ({
      s,
      balance: s.balance,
      rate: s.annualRate,
      payment: s.payment,
      paidOff: s.balance <= EPS,
      out: { id: s.id, payoff: s.balance <= EPS ? s.asOf : null, totalInterest: 0, totalPaid: 0, forgiven: 0 },
    }))
    // With no loans there's nothing to run.
    this.month = specs.length > 0 ? Math.min(...specs.map((s) => s.asOf)) : Number.POSITIVE_INFINITY
  }

  /** A copy to run one simulated path on. */
  clone(): DebtBook {
    const c = new DebtBook([], this.plan)
    c.loans = this.loans.map((l) => ({ ...l, out: { ...l.out } }))
    c.freed = this.freed
    c.month = this.month
    return c
  }

  get outcomes(): Map<string, LoanOutcome> {
    return new Map(this.loans.map((l) => [l.s.id, l.out]))
  }

  /** The balance owed on every loan now. */
  totalBalance(): number {
    return this.loans.reduce((s, l) => (this.started(l) ? s + l.balance : s), 0)
  }

  /** A loan taken out after the month run so far (a planned vehicle loan) isn't owed yet. */
  private started(l: LoanState): boolean {
    return l.s.asOf <= this.month
  }

  /** What's owed on loans whose rate is above `rate`. */
  balanceAbove(rate: number): number {
    return this.loans.reduce((s, l) => (l.rate > rate && this.started(l) ? s + l.balance : s), 0)
  }

  /**
   * Pays `amount` toward loans whose rate is above `rate`, highest rate first, now (the waterfall's debt step at the
   * year's end); returns what was paid. A loan paid off this way frees its payment for the strategy.
   */
  prepay(amount: number, rate: number): number {
    let left = amount
    const order = this.loans
      .filter((l) => !l.paidOff && l.rate > rate && this.started(l))
      .sort((a, b) => b.rate - a.rate)
    for (const l of order) {
      if (left <= EPS) break
      const pay = Math.min(left, l.balance)
      l.balance -= pay
      left -= pay
      l.out.totalPaid += pay
      const b = this.years.get(Math.floor(this.month / 12))?.get(l.s.id)
      if (b) {
        b.paid += pay
        b.principal += pay
        b.balance = l.balance
      }
      if (l.balance <= EPS) {
        l.balance = 0
        l.paidOff = true
        l.out.payoff = this.month
        if (this.plan.kind !== 'minimum') this.freed += l.payment
      }
    }
    return amount - left
  }

  /** Runs every month through `through`, adding `extraPerMonth` to the strategy's extra. */
  runThrough(through: number, extraPerMonth = 0): void {
    for (let m = this.month + 1; m <= through; m++) this.runMonth(m, extraPerMonth)
    this.month = Math.max(this.month, through)
  }

  /** Runs a calendar year (months not yet run), with `extra` spread evenly over its months; returns its totals. */
  runYear(year: number, extra = 0): Map<string, LoanYear> {
    const last = year * 12 + 11
    const months = Math.max(0, last - Math.max(this.month, year * 12 - 1))
    this.runThrough(last, months > 0 ? extra / months : 0)
    return this.years.get(year) ?? new Map()
  }

  private bucket(m: number, id: string): LoanYear {
    const y = Math.floor(m / 12)
    let ym = this.years.get(y)
    if (!ym) {
      ym = new Map()
      this.years.set(y, ym)
    }
    let b = ym.get(id)
    if (!b) {
      b = { interest: 0, principal: 0, paid: 0, closingCosts: 0, forgiven: 0, balance: 0 }
      ym.set(id, b)
    }
    return b
  }

  private runMonth(m: number, extraPerMonth: number): void {
    const plan = this.plan
    const owed = new Map<LoanState, number>()
    for (const l of this.loans) {
      if (l.paidOff || m <= l.s.asOf) continue
      const b = this.bucket(m, l.s.id)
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
    let pool = (plan.kind === 'minimum' ? 0 : plan.extraMonthly + this.freed) + extraPerMonth
    const order = [...owed.keys()].filter((l) => owed.get(l)! > EPS)
    if (plan.kind === 'snowball') order.sort((a, b) => owed.get(a)! - owed.get(b)! || b.rate - a.rate)
    else order.sort((a, b) => b.rate - a.rate || owed.get(a)! - owed.get(b)!)
    if (plan.kind === 'targeted' && plan.target !== undefined) {
      const t = order.findIndex((l) => l.s.id === plan.target)
      if (t > 0) order.unshift(...order.splice(t, 1))
    }
    for (const l of order) {
      if (pool <= EPS) break
      const add = Math.min(pool, owed.get(l)!)
      owed.set(l, owed.get(l)! - add)
      pool -= add
      this.bucket(m, l.s.id).paid += add
      l.out.totalPaid += add
    }
    const y = Math.floor(m / 12)
    if (pool > EPS && (plan.kind !== 'minimum' || extraPerMonth > 0)) {
      this.unusedExtra.set(y, (this.unusedExtra.get(y) ?? 0) + pool)
    }
    for (const [l, due] of owed) {
      l.balance = Math.max(0, due)
      if (l.balance <= EPS) {
        l.balance = 0
        l.paidOff = true
        l.out.payoff = m
        // Its payment joins the extra from next month (the snowball or avalanche rolls over).
        if (plan.kind !== 'minimum') this.freed += l.payment
      }
    }
    for (const l of this.loans) {
      const b = this.years.get(y)?.get(l.s.id)
      if (b) {
        b.balance = l.balance
        b.principal = b.paid - b.interest
      }
    }
  }
}

/** Runs every loan month by month from the month after its statement through `through` (a month index). */
export function scheduleDebts(specs: readonly LoanSpec[], plan: DebtPlan, through: number): DebtSchedule {
  const book = new DebtBook(specs, plan)
  book.runThrough(through)
  return { outcomes: book.outcomes, years: book.years, unusedExtra: book.unusedExtra }
}
