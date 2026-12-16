// Withdrawal solver [FR-WD-1, FR-SIM-3 step 5, FR-SIM-4]. Given cash inflows that are already fixed for the year
// (benefits, earnings, required distributions, dividends), after-tax spending, and the accounts available, find
// gross withdrawals per account, following the strategy, such that inflows + withdrawals - tax = spending.
// Net cash is increasing in the total withdrawal G (marginal tax < 100%) except at cliffs, where a dollar more income
// loses a benefit (the premium tax credit at 400% of the poverty line): a 1-D root find on G, bracketed regula falsi
// (Illinois) to a $1 tolerance, that checks a step for a cliff and stays before it when that covers the spending. The inner loop works in scratch buffers so Monte Carlo runs
// do not churn the garbage collector.

export type SolverKind =
  | 'cash'
  | 'taxable'
  | 'traditional'
  | 'inherited_traditional'
  | 'roth'
  | 'inherited_roth'
  | 'hsa'
  /** A non-qualified deferred annuity [FR-RET-10]. */
  | 'deferred_annuity'
export type PersonIndex = 0 | 1

export type SolverAccount = {
  kind: SolverKind
  /** Owner index for per-person tax attribution (joint accounts use 0). */
  owner: PersonIndex
  /** Balance available for discretionary withdrawal this year. */
  available: number
  /** Taxable accounts: fraction of a sale that is long-term gain. */
  gainFrac: number
  /** Cash: balance kept in reserve before the reserve itself is used. */
  reserve: number
  /**
   * The additional tax on a withdrawal's taxable part: HSA non-medical withdrawals before 65, 20%; a deferred
   * annuity's taxable part before 59½, 10% (IRC 72(q)); a traditional account's withdrawal or a Roth's earnings
   * before 59½, 10% (IRC 72(t)) [FR-TAX-15].
   */
  penaltyRate: number
  /**
   * A deferred annuity's gain (value less basis), taxed first [FR-TAX-14]. A Roth's earnings when they'd be taxed
   * (before 59½), drawn last: its contributions come out first [FR-TAX-15]. Absent for other kinds.
   */
  gain?: number
}

/**
 * Extra taxable items created by discretionary withdrawals. `annuityGain` is a deferred annuity's taxable part:
 * ordinary income and net investment income, but not retirement income for the state [FR-TAX-14].
 */
export type TaxDelta = { ordinaryByPerson: [number, number]; ltcg: number; penalty: number; annuityGain: number }

/** An empty delta. */
export const noDelta = (): TaxDelta => ({ ordinaryByPerson: [0, 0], ltcg: 0, penalty: 0, annuityGain: 0 })

export type TaxOutcome = {
  /** Total tax for the year (federal + state + payroll + penalties) including the delta. */
  total: number
  /** Ordinary taxable income (federal), for bracket filling. */
  ordinaryTaxable: number
  magi: number
}

/**
 * Tax for the year given the delta. The solver reads the returned numbers immediately and never keeps the
 * object, so implementations may reuse one scratch object across calls.
 */
export type TaxFn = (delta: TaxDelta) => TaxOutcome

export type Strategy =
  | { kind: 'conventional' }
  | { kind: 'bracket_fill'; bracketTop: number; magiCap: number }
  | { kind: 'proportional' }
  | { kind: 'custom'; order: SolverKind[] }

export type SolveInput = {
  accounts: SolverAccount[]
  strategy: Strategy
  /** Cash inflows before discretionary withdrawals and before tax. */
  inflows: number
  /** After-tax spending to fund (expenses, healthcare, premiums). */
  spending: number
  tax: TaxFn
}

export type SolveResult = {
  withdrawals: number[]
  /** Tax outcome at the chosen withdrawals (a copy). */
  tax: TaxOutcome
  /** Inflows + withdrawals - tax. */
  net: number
  /** Unfunded spending (depletion) [FR-SIM-4]. */
  shortfall: number
  /** Cash left over when inflows alone exceed spending plus tax; to be reinvested. */
  surplus: number
}

// A deferred annuity after taxable accounts and before traditional ones [FR-RET-10].
const ORDER_CONVENTIONAL: SolverKind[] = [
  'cash',
  'taxable',
  'deferred_annuity',
  'inherited_traditional',
  'traditional',
  'inherited_roth',
  'roth',
  'hsa',
]
// After the bracket is full: taxable and Roth before any more traditional income [FR-WD-1]; a deferred annuity's basis
// (its gains used up) right after cash, and its remaining gains with traditional income [FR-RET-10].
const ORDER_AFTER_BRACKET: SolverKind[] = [
  'taxable',
  'inherited_roth',
  'roth',
  'deferred_annuity',
  'inherited_traditional',
  'traditional',
  'hsa',
]
// The bracket pass: traditional withdrawals and a deferred annuity's gains, all ordinary income.
const TRADITIONAL: SolverKind[] = ['inherited_traditional', 'traditional', 'deferred_annuity']
const CASH: SolverKind[] = ['cash']

/**
 * A custom order with the kinds it leaves out after it, in the conventional order; a deferred annuity it leaves out
 * goes right after taxable accounts instead, so orders saved before the kind existed draw it there [FR-RET-10].
 */
export function completeOrder(order: readonly SolverKind[]): SolverKind[] {
  const out = [...order, ...ORDER_CONVENTIONAL.filter((k) => !order.includes(k) && k !== 'deferred_annuity')]
  if (!order.includes('deferred_annuity')) out.splice(out.indexOf('taxable') + 1, 0, 'deferred_annuity')
  return out
}

/** Taxable items created by withdrawals `w` (a fresh object). */
export function taxDelta(accounts: SolverAccount[], w: ArrayLike<number>): TaxDelta {
  return fillDelta(accounts, w, noDelta())
}

/** Fills `d` with the taxable items created by withdrawals `w`. */
function fillDelta(accounts: SolverAccount[], w: ArrayLike<number>, d: TaxDelta): TaxDelta {
  d.ordinaryByPerson[0] = 0
  d.ordinaryByPerson[1] = 0
  d.ltcg = 0
  d.penalty = 0
  d.annuityGain = 0
  for (let i = 0; i < accounts.length; i++) {
    const x = w[i]!
    if (x <= 0) continue
    const a = accounts[i]!
    switch (a.kind) {
      case 'traditional':
      case 'inherited_traditional':
        d.ordinaryByPerson[a.owner] += x
        d.penalty += x * a.penaltyRate
        break
      case 'roth': {
        // Contributions first (IRC 408A(d)(4)(B)); earnings beyond them are income, with the additional tax.
        const earned = Math.max(0, x - rothBasis(a))
        d.ordinaryByPerson[a.owner] += earned
        d.penalty += earned * a.penaltyRate
        break
      }
      case 'taxable':
        d.ltcg += x * a.gainFrac
        break
      case 'hsa':
        d.ordinaryByPerson[a.owner] += x
        d.penalty += x * a.penaltyRate
        break
      case 'deferred_annuity': {
        // Gains first (IRC 72(e)(2)(B)); the 10% additional tax is on the taxable part (IRC 72(q)(1)).
        const g = Math.min(x, a.gain ?? 0)
        d.annuityGain += g
        d.penalty += g * a.penaltyRate
        break
      }
      default:
        break
    }
  }
  return d
}

/** A Roth's contributions still in it: what comes out before its earnings [FR-TAX-15]. */
function rothBasis(a: SolverAccount): number {
  return Math.max(0, a.available - (a.gain ?? 0))
}

/**
 * What can be drawn from `a` without the additional tax: all of it when it has none, a Roth's contributions, and
 * nothing from other accounts with the tax [FR-TAX-15].
 */
function penaltyFree(a: SolverAccount): number {
  if (a.penaltyRate <= 0) return Number.POSITIVE_INFINITY
  return a.kind === 'roth' ? rothBasis(a) : 0
}

/**
 * Withdraw `amount` from accounts of the given kinds in order; mutates `w`, returns the amount not covered. With
 * `annuity` 'gain', a deferred annuity gives only its gain; with 'basis', only what's left once its gain is drawn.
 * Money without the additional tax goes first: the order once without it, then once more for the rest (unless
 * `freeOnly`) [FR-TAX-15].
 */
function drawInOrder(
  accounts: SolverAccount[],
  w: Float64Array,
  order: SolverKind[],
  amount: number,
  useReserve: boolean,
  annuity: 'all' | 'gain' | 'basis' = 'all',
  freeOnly = false,
): number {
  let left = amount
  for (let pass = 0; pass < (freeOnly ? 1 : 2) && left > 0; pass++) {
    for (const kind of order) {
      for (let i = 0; i < accounts.length && left > 0; i++) {
        const a = accounts[i]!
        if (a.kind !== kind) continue
        if (pass === 1 && a.penaltyRate <= 0) continue
        let cap = a.available - (kind === 'cash' && !useReserve ? a.reserve : 0) - w[i]!
        if (kind === 'deferred_annuity' && annuity !== 'all') {
          const gain = Math.min(a.gain ?? 0, a.available)
          if (annuity === 'gain') cap = Math.min(cap, gain - w[i]!)
          else if (w[i]! < gain) cap = 0
        }
        if (pass === 0) cap = Math.min(cap, penaltyFree(a) - w[i]!)
        if (cap <= 0) continue
        const take = Math.min(cap, left)
        w[i]! += take
        left -= take
      }
      if (left <= 0) break
    }
  }
  return left
}

export function totalAvailable(accounts: SolverAccount[]): number {
  let s = 0
  for (const a of accounts) s += Math.max(0, a.available)
  return s
}

/**
 * Allocation of a gross total G across accounts for a strategy, written into `w`. For bracket-fill,
 * `traditionalRoom` is the traditional withdrawal that fills the target bracket (computed once per year).
 */
function allocate(
  accounts: SolverAccount[],
  strategy: Strategy,
  order: SolverKind[],
  g: number,
  traditionalRoom: number,
  w: Float64Array,
) {
  w.fill(0)
  if (g <= 0) return
  switch (strategy.kind) {
    case 'bracket_fill': {
      let left = g
      const firstTrad = Math.min(traditionalRoom, g)
      left -= firstTrad - drawInOrder(accounts, w, TRADITIONAL, firstTrad, false, 'gain', true)
      left = drawInOrder(accounts, w, CASH, left, false)
      left = drawInOrder(accounts, w, ['deferred_annuity'], left, false, 'basis')
      left = drawInOrder(accounts, w, ORDER_AFTER_BRACKET, left, false)
      if (left > 0) drawInOrder(accounts, w, CASH, left, true)
      return
    }
    case 'proportional': {
      const total = totalAvailable(accounts)
      if (total <= 0) return
      const frac = Math.min(1, g / total)
      for (let i = 0; i < accounts.length; i++) w[i] = Math.max(0, accounts[i]!.available) * frac
      return
    }
    default: {
      const left = drawInOrder(accounts, w, order, g, false)
      if (left > 0) drawInOrder(accounts, w, CASH, left, true)
      return
    }
  }
}

/**
 * The room searches stop within $0.50 of a limit, on either side. Going over a bracket top by that much costs cents,
 * but IRMAA is a cliff: MAGI $0.10 over a threshold raises two years of Medicare premiums by a tier. So the MAGI cap is
 * aimed this far under, and the search always ends below it [test coverage review 2026-12-16, T3].
 */
const MAGI_MARGIN = 1

/**
 * Largest traditional withdrawal keeping ordinary taxable income <= bracketTop and MAGI < magiCap. Both are
 * increasing, piecewise-linear functions of the withdrawal, so a bracketed secant search (Illinois variant)
 * converges in a few tax evaluations.
 */
export function traditionalRoom(accounts: SolverAccount[], tax: TaxFn, bracketTop: number, magiCap: number): number {
  let maxTrad = 0
  // Filling the bracket uses only withdrawals without the additional tax [FR-TAX-15].
  for (const a of accounts) {
    if (a.penaltyRate > 0) continue
    if (a.kind === 'traditional' || a.kind === 'inherited_traditional') maxTrad += a.available
    else if (a.kind === 'deferred_annuity') maxTrad += Math.min(a.available, a.gain ?? 0)
  }
  if (maxTrad <= 0) return 0
  const w = new Float64Array(accounts.length)
  const d = noDelta()
  const excess = (t: number) => {
    w.fill(0)
    drawInOrder(accounts, w, TRADITIONAL, t, false, 'gain', true)
    const r = tax(fillDelta(accounts, w, d))
    return Math.max(r.ordinaryTaxable - bracketTop, r.magi - (magiCap - MAGI_MARGIN))
  }
  let lo = 0
  let flo = excess(0)
  if (flo > 0.5) return 0
  let hi = maxTrad
  let fhi = excess(hi)
  if (fhi <= 0.5) return maxTrad
  let side = 0
  for (let it = 0; it < 40 && hi - lo > 1; it++) {
    let t = hi - (fhi * (hi - lo)) / (fhi - flo)
    if (!(t > lo && t < hi)) t = (lo + hi) / 2
    const f = excess(t)
    if (f <= 0.5) {
      lo = t
      flo = f
      if (f > -0.5) break
      if (side === -1) fhi /= 2
      side = -1
    } else {
      hi = t
      fhi = f
      if (side === 1) flo /= 2
      side = 1
    }
  }
  return lo
}

export function solveWithdrawals(input: SolveInput): SolveResult {
  const { accounts, strategy, inflows, spending, tax } = input
  const n = accounts.length
  const w = new Float64Array(n)
  const d = noDelta()
  const order = strategy.kind === 'custom' ? completeOrder(strategy.order) : ORDER_CONVENTIONAL
  let room = 0
  /** Net cash after tax at gross withdrawal g (allocation left in `w`). */
  const netAt = (g: number) => {
    allocate(accounts, strategy, order, g, room, w)
    let drawn = 0
    for (let i = 0; i < n; i++) drawn += w[i]!
    return inflows + drawn - tax(fillDelta(accounts, w, d)).total
  }
  const finish = (g: number, shortfall: number): SolveResult => {
    allocate(accounts, strategy, order, g, room, w)
    let drawn = 0
    for (let i = 0; i < n; i++) drawn += w[i]!
    const t = tax(fillDelta(accounts, w, d))
    const net = inflows + drawn - t.total
    return {
      withdrawals: Array.from(w),
      tax: { total: t.total, ordinaryTaxable: t.ordinaryTaxable, magi: t.magi },
      net,
      shortfall,
      surplus: shortfall > 0 ? 0 : Math.max(0, net - spending),
    }
  }

  const f = (g: number) => netAt(g) - spending
  const f0 = f(0)
  if (f0 >= 0) return finish(0, 0)
  // The bracket room only matters once withdrawals are needed.
  if (strategy.kind === 'bracket_fill') room = traditionalRoom(accounts, tax, strategy.bracketTop, strategy.magiCap)
  const maxG = totalAvailable(accounts)

  // Bracket the root of f(G) = net(G) - spending, starting from the untaxed need and stepping up.
  let lo = 0
  let flo = f0
  let g = Math.min(maxG, -f0)
  let fg = f(g)
  // Net cash rises by 1 less the marginal tax per dollar drawn. The first step's rate is the baseline; a later step
  // that gains much less may hide a cliff, where one more dollar costs a benefit (the premium tax credit at 400% of
  // the poverty line) [code review 2026-12-15, C3].
  let baseline = (fg - f0) / Math.max(g, 1)
  for (;;) {
    if (fg >= 0) {
      const before =
        (fg - flo) / Math.max(g - lo, 1) < Math.min(baseline, 1) - CLIFF_SLOPE_DROP || baseline < CLIFF_SLOPE_MIN
      const early = before ? beforeCliff(f, lo, flo, g, baseline) : null
      if (early !== null) return finish(early, 0)
      break
    }
    if (g >= maxG) return finish(maxG, -fg)
    const step = (fg - flo) / Math.max(g - lo, 1)
    if (lo > 0 && step < baseline - CLIFF_SLOPE_DROP) {
      const early = beforeCliff(f, lo, flo, g, baseline)
      if (early !== null) return finish(early, 0)
    }
    if (lo === 0) baseline = step
    lo = g
    flo = fg
    g = Math.min(maxG, g + 1.6 * -fg + 1)
    fg = f(g)
  }
  return finish(illinois(f, lo, flo, g, fg), 0)
}

/** A step's gain in net cash per dollar this far below the first step's suggests a cliff in it. */
const CLIFF_SLOPE_DROP = 0.3
/** Or a first step that gains this little (an average tax above 65%). */
const CLIFF_SLOPE_MIN = 0.35

/**
 * Illinois regula falsi on [lo, hi] with f(lo) < 0 <= f(hi), to a $1 tolerance; returns the funded side. Net cash is
 * increasing in G (marginal tax < 100%) apart from cliffs, which beforeCliff handles.
 */
function illinois(f: (g: number) => number, lo: number, flo: number, hi: number, fhi: number): number {
  let side = 0
  for (let it = 0; it < 60 && fhi >= 1 && hi - lo > 0.01; it++) {
    let t = hi - (fhi * (hi - lo)) / (fhi - flo)
    if (!(t > lo && t < hi)) t = (lo + hi) / 2
    const ft = f(t)
    if (ft < 0) {
      lo = t
      flo = ft
      if (side === -1) fhi /= 2
      side = -1
    } else {
      hi = t
      fhi = ft
      if (side === 1) flo /= 2
      side = 1
    }
  }
  return hi
}

/**
 * A cliff in (a, b): where net cash, rising at the step's local rate from a, falls short of it by a jump. If net cash
 * just before the cliff already covers the spending, the smaller withdrawal before it is the answer: drawing past
 * the cliff only pays for what it loses. Returns that withdrawal, or null when there's no cliff or nothing funded
 * before it [code review 2026-12-15, C3].
 */
function beforeCliff(f: (g: number) => number, a: number, fa: number, b: number, baseline: number): number | null {
  const slope = Math.max(0, Math.min(1, f(a + 1) - fa, baseline > 0 ? baseline : 1))
  const shortfall = (x: number, fx: number) => fa + slope * (x - a) - fx
  const total = shortfall(b, f(b))
  if (total < 100) return null
  // The first point whose shortfall passes a quarter of the whole: the cliff, to within a dollar.
  const threshold = Math.max(100, total / 4)
  let lo = a
  let hi = b
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2
    if (shortfall(mid, f(mid)) > threshold) hi = mid
    else lo = mid
  }
  // A cliff falls; smoothly rising tax rates don't.
  const fLo = f(lo)
  if (!(fLo > f(hi) + 1)) return null
  if (fLo < 0) return null
  if (fa >= 0) return a
  return illinois(f, a, fa, lo, fLo)
}

/**
 * Largest extra ordinary income X (up to `max`) such that ordinary taxable income stays <= bracketTop and MAGI
 * < magiCap, given the year's withdrawals `base` [FR-WD-2 bracket-aware, FR-WD-4]. `owner` receives the income.
 */
export function ordinaryRoom(
  tax: TaxFn,
  base: TaxDelta,
  owner: PersonIndex,
  bracketTop: number,
  magiCap: number,
  max: number,
): number {
  if (max <= 0) return 0
  const d: TaxDelta = {
    ordinaryByPerson: [base.ordinaryByPerson[0], base.ordinaryByPerson[1]],
    ltcg: base.ltcg,
    penalty: base.penalty,
    annuityGain: base.annuityGain,
  }
  const excess = (x: number) => {
    d.ordinaryByPerson[0] = base.ordinaryByPerson[0] + (owner === 0 ? x : 0)
    d.ordinaryByPerson[1] = base.ordinaryByPerson[1] + (owner === 1 ? x : 0)
    const r = tax(d)
    return Math.max(r.ordinaryTaxable - bracketTop, r.magi - (magiCap - MAGI_MARGIN))
  }
  if (excess(0) > 0.5) return 0
  if (excess(max) <= 0.5) return max
  let lo = 0
  let hi = max
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2
    if (excess(mid) <= 0.5) lo = mid
    else hi = mid
  }
  return lo
}
