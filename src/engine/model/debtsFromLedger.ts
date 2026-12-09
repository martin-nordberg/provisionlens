// The plan's debts and the home's mortgage from loan accounts [P15.3, U1, FR-GOAL-5, FR-GOAL-7, FR-ROLE-5,
// FR-ROLE-11]. Every account in a loan role is a plan debt: its balance is the ledger's the day before the base date,
// and its rate, payment and kind come from its role attributes. The scenario keeps what's about the future
// (refinances, forgiveness, the mortgage's extra principal and lump sums), any overridden facts, and planned debts that
// have no account yet. A credit card is a debt only when its attributes give a rate and a payment (Q2); any other loan
// without them is left out and flagged, rather than modeled at a zero rate. A variable rate is one rate plus dated
// refinances (Q3).
import type { RoleId } from '../../ledger/roles/catalog.ts'
import type { DebtOverrideT, DebtT, PlanDebtKindT, PlanDebtT, PlanScenarioT, ScenarioT } from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'
import type { FactAccount, LedgerFacts } from './ledgerFacts.ts'

type Mortgage = NonNullable<NonNullable<ScenarioT['home']>['mortgage']>

/** The loan roles the plan models, and the debt kind each one is. */
const LOAN_KINDS: Partial<Record<RoleId, PlanDebtKindT>> = {
  mortgage: 'mortgage',
  'home-equity-loan': 'heloc',
  'federal-student-loan': 'federal-student',
  'private-student-loan': 'private-student',
  'auto-loan': 'auto',
  'credit-card': 'credit-card',
  'personal-loan': 'personal',
}

/** What the ledger says about a loan account. */
export type LoanFacts = {
  acctId: string
  name: string
  role: RoleId
  /** In dollars, the day before the base date. */
  balance: number
  /** The month of that balance. */
  asOf: string
  /** The ledger's date for the balance (YYYY-MM-DD). */
  asOfDate: string
  kind: PlanDebtKindT
  rate?: number
  /** Monthly, in dollars. */
  payment?: number
}

/** A plan debt with where it comes from. */
export type PlanDebtRow = {
  /** The debt as the engine sees it; null when it's left out (see `missing` and `included`). */
  debt: DebtT | null
  kind: PlanDebtKindT
  /** The scenario's own entry (its index in `debts`), or null for a loan account it doesn't mention yet. */
  storedIndex: number | null
  /** The loan account behind it; absent for a planned debt. */
  ledger?: LoanFacts
  /** The facts this scenario overrides. */
  overridden: (keyof DebtOverrideT)[]
  /** Facts the plan needs that neither the account nor the scenario gives: the debt is left out until they're entered. */
  missing: ('rate' | 'payment')[]
  /** False when the scenario leaves the loan out. */
  included: boolean
  /** The scenario's entry, for its future choices (extra principal, lump sums, refinances). */
  entry?: PlanDebtT
}

/** The loan facts of a ledger account in a loan role; null for other roles. */
export function loanFacts(
  a: FactAccount,
  facts: Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf'>,
): LoanFacts | null {
  const role = a.role as RoleId
  const base = LOAN_KINDS[role]
  if (!base || a.acctType !== 'LIABILITY') return null
  const attrs = (a.roleAttrs ?? {}) as Record<string, unknown>
  // A mortgage on other real estate isn't the home's; it's modeled as another debt.
  const securedBy = typeof attrs.securedBy === 'string' ? facts.accounts.find((x) => x.id === attrs.securedBy) : null
  const kind = base === 'mortgage' && securedBy?.role === 'other-real-estate' ? 'other' : base
  return {
    acctId: a.id as string,
    name: (a.name as string | undefined) ?? (a.id as string),
    role,
    balance: centsToDollars(Math.max(0, facts.balances.get(a.id as string) ?? 0)),
    asOf: facts.asOf.slice(0, 7),
    asOfDate: facts.asOf,
    kind,
    ...(typeof attrs.rate === 'number' ? { rate: attrs.rate } : {}),
    ...(typeof attrs.payment === 'number' ? { payment: centsToDollars(attrs.payment) } : {}),
  }
}

function row(entry: PlanDebtT | undefined, storedIndex: number | null, ledger: LoanFacts): PlanDebtRow {
  const o = entry?.override ?? {}
  const overridden = (Object.keys(o) as (keyof DebtOverrideT)[]).filter((k) => o[k] !== undefined)
  const kind = o.kind ?? ledger.kind
  const rate = o.rate ?? ledger.rate
  const payment = o.payment ?? ledger.payment
  // A card paid in full each month is spending, not a debt (Q2): it's left out quietly, without a flag.
  const card = kind === 'credit-card' && (ledger.rate === undefined || ledger.payment === undefined)
  const missing = card
    ? []
    : ([rate === undefined ? 'rate' : null, payment === undefined ? 'payment' : null].filter(Boolean) as (
        | 'rate'
        | 'payment'
      )[])
  const included = entry?.included !== false && !(card && (rate === undefined || payment === undefined))
  const debt: DebtT | null =
    included && missing.length === 0
      ? {
          id: entry?.id ?? ledger.acctId,
          label: entry?.label ?? ledger.name,
          kind: kind === 'mortgage' ? 'other' : kind,
          ledgerAcctId: ledger.acctId,
          balance: o.balance ?? ledger.balance,
          asOf: o.asOf ?? ledger.asOf,
          rate: rate!,
          payment: payment!,
          ...(entry?.forgiveness ? { forgiveness: entry.forgiveness } : {}),
          refinances: entry?.refinances ?? [],
        }
      : null
  return { debt, kind, storedIndex, ledger, overridden, missing, included, ...(entry ? { entry } : {}) }
}

/**
 * The scenario's debts with the ledger's loan accounts, each with its source: linked entries take the ledger's facts
 * unless overridden; loan accounts the scenario doesn't mention join; planned debts stay. Entries whose account is
 * gone are dropped, as with accounts.
 */
export function planDebtRows(
  s: Pick<PlanScenarioT, 'debts' | 'ledgerAccounts'>,
  facts: Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf'>,
): PlanDebtRow[] {
  const loans = new Map<string, LoanFacts>()
  for (const a of facts.accounts) {
    const l = loanFacts(a, facts)
    if (l) loans.set(l.acctId, l)
  }
  const out: PlanDebtRow[] = []
  const linked = new Set<string>()
  s.debts.forEach((entry, i) => {
    if (!entry.ledgerAcctId) {
      const kind = entry.kind ?? 'other'
      out.push({
        debt: {
          ...(entry.id ? { id: entry.id } : {}),
          label: entry.label!,
          kind: kind === 'mortgage' ? 'other' : kind,
          balance: entry.balance!,
          asOf: entry.asOf!,
          rate: entry.rate!,
          payment: entry.payment!,
          ...(entry.forgiveness ? { forgiveness: entry.forgiveness } : {}),
          refinances: entry.refinances,
        },
        kind,
        storedIndex: i,
        overridden: [],
        missing: [],
        included: true,
        entry,
      })
      return
    }
    const l = loans.get(entry.ledgerAcctId)
    if (!l) return
    linked.add(l.acctId)
    out.push(row(entry, i, l))
  })
  if (s.ledgerAccounts !== 'linked')
    for (const l of loans.values()) if (!linked.has(l.acctId)) out.push(row(undefined, null, l))
  return out
}

/** The engine's mortgage from the home's mortgage row. */
function mortgageOf(r: PlanDebtRow): Mortgage {
  const d = r.debt!
  return {
    balance: d.balance,
    asOf: d.asOf,
    rate: d.rate,
    payment: d.payment,
    ...(r.entry?.extraMonthly ? { extraMonthly: r.entry.extraMonthly } : {}),
    ...(r.entry?.lumpSums?.length ? { lumpSums: r.entry.lumpSums } : {}),
    ...(d.refinances.length ? { refinances: d.refinances } : {}),
  }
}

/**
 * The scenario's debts and home as the engine sees them: the first included mortgage is the home's (with no home,
 * a mortgage isn't modeled, as before); every other modeled loan is a debt.
 */
export function assembleDebts(
  s: Pick<PlanScenarioT, 'debts' | 'ledgerAccounts' | 'home'>,
  facts: Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf'>,
): Pick<ScenarioT, 'debts' | 'home'> {
  const rows = planDebtRows(s, facts).filter((r) => r.debt !== null)
  const mortgage = s.home ? rows.find((r) => r.kind === 'mortgage') : undefined
  const debts = rows.filter((r) => r !== mortgage && r.kind !== 'mortgage').map((r) => r.debt!)
  // A second mortgage on the home is still a loan to pay.
  const others = s.home ? rows.filter((r) => r !== mortgage && r.kind === 'mortgage').map((r) => r.debt!) : []
  return {
    debts: [...debts, ...others],
    home: s.home ? { ...s.home, ...(mortgage ? { mortgage: mortgageOf(mortgage) } : {}) } : undefined,
  }
}
