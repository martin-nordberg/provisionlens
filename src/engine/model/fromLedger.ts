// The plan's accounts from the ledger [FR-LED-5, FR-LED-6, FR-ROLE-7, FR-ROLE-11, FR-HH-7]. There is one account
// concept: the engine's accounts are the ledger accounts whose roles the retirement engine models, described by their
// roles and role attributes, never their names or categories. Each scenario keeps only assumptions about them (return,
// fees) and any balance override (`override.balance`, P15.2), keyed by the ledger account's ID (D: OQ-ROLE-7).
// Starting balances are ledger balances as of the day before the base date, converted from cents at the money
// boundary (NFR-ARCH-12). Plan entries without a ledger account are planned accounts (FR-ROLE-11): they exist in the
// plan only.
import { type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import type { AccountT, PlanAccountT, PlanScenarioT } from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'
import type { LedgerFacts } from './ledgerFacts.ts'

export { balanceDate } from './ledgerFacts.ts'

/** The part of the ledger's facts the plan's accounts need. */
export type LedgerSnapshot = Pick<LedgerFacts, 'accounts' | 'balances' | 'asOf'>

type Owner = 'person1' | 'person2' | 'joint'

/** The plan account for a ledger account, by its role; null when the engine doesn't model the role. */
export function engineAccountFor(a: LedgerSnapshot['accounts'][number], balance: number): Partial<AccountT> | null {
  const role = roleCatalog[a.role as RoleId]
  if (!role || role.generic || a.acctType !== 'ASSET') return null
  const attrs = (a.roleAttrs ?? {}) as Record<string, unknown>
  const owner = (attrs.owner as Owner | undefined) ?? 'joint'
  const person = owner === 'person2' ? 'person2' : 'person1'
  const base = { ledgerAcctId: a.id as string, balance }
  // A 529 plan pays only the goals it funds [FR-GOAL-3].
  if (a.role === 'plan-529') {
    const beneficiary = typeof attrs.beneficiary === 'string' ? { beneficiary: attrs.beneficiary } : {}
    return { type: 'education_529', owner, ...base, ...beneficiary } as never
  }
  switch (role.engine.accountType) {
    case 'cash':
      return { type: 'cash', owner, ...base, rate: 0.03, targetMonths: 0 } as never
    case 'taxable':
      return { type: 'taxable', owner, ...base, dividendYield: 0.015 } as never
    case 'traditional':
      return a.role === 'traditional-employer-plan'
        ? ({ type: 'traditional_401k', owner: person, ...base, currentEmployer: false } as never)
        : ({ type: 'traditional_ira', owner: person, ...base } as never)
    case 'roth':
      return a.role === 'roth-employer-plan' || a.role === 'solo-401k-roth'
        ? ({ type: 'roth_401k', owner: person, ...base } as never)
        : ({ type: 'roth_ira', owner: person, ...base } as never)
    case 'hsa':
      return { type: 'hsa', owner: person, ...base, annualContribution: 0, payMedicalFirst: true } as never
    case 'deferred_annuity': {
      // A contract's investment in the contract is a ledger fact (cents); its yearly fee seeds the scenario's [FR-RET-10].
      const basis = ledgerBasis(attrs)
      const fee = typeof attrs.fee === 'number' ? { fee: Math.min(0.05, attrs.fee) } : {}
      return {
        type: 'deferred_annuity',
        owner: person,
        ...base,
        ...(basis === undefined ? {} : { basis }),
        ...fee,
      } as never
    }
    case 'inherited_traditional':
    case 'inherited_roth': {
      // The engine needs the original owner's dates; without them the account waits until they're entered.
      if (typeof attrs.decedentBirthDate !== 'string' || typeof attrs.decedentDeathDate !== 'string') return null
      return {
        type: 'inherited_ira',
        flavor: role.engine.accountType === 'inherited_roth' ? 'roth' : 'traditional',
        beneficiary: person,
        ...base,
        decedentBirthDate: attrs.decedentBirthDate,
        decedentDeathDate: attrs.decedentDeathDate,
        beneficiaryClass: (attrs.beneficiaryClass as 'designated' | 'eligible_designated') ?? 'designated',
      } as never
    }
    default:
      return null
  }
}

/** A deferred annuity's investment in the contract from its role attributes, in dollars [FR-RET-10]. */
export function ledgerBasis(attrs: Record<string, unknown>): number | undefined {
  return typeof attrs.basis === 'number' ? centsToDollars(attrs.basis) : undefined
}

/** A plan account with where it comes from: the ledger account behind it, if any, and whether the scenario stores it. */
export type PlanAccountRow = {
  /** The account as the engine sees it: the ledger's balance unless the scenario overrides it. */
  account: AccountT
  /** The scenario's own entry (its index in `accounts`), or null for a ledger account it doesn't mention yet. */
  storedIndex: number | null
  /** The ledger account behind it; absent for a planned account (FR-ROLE-11). */
  ledger?: {
    acctId: string
    name: string
    /** The ledger's balance the day before the base date, in dollars. */
    balance: number
    asOf: string
    /** A deferred annuity's investment in the contract from its role, in dollars [FR-RET-10]. */
    basis?: number
  }
  /** The scenario's balance replaces the ledger's [P15.1, U8]. */
  overridden: boolean
  /** False when the scenario leaves this ledger account out [FR-LED-5, P19.2]: shown, but not in the engine's accounts. */
  included: boolean
  /** The scenario's basis replaces a deferred annuity's [FR-RET-10]. */
  basisOverridden?: boolean
  /**
   * The account's role changed in the ledger since the scenario stored its entry [FR-LED-5]: the row is the role's
   * kind, with the entry's return and fee; `from` is the kind the entry was stored as.
   */
  roleChanged?: { from: AccountT['type'] }
}

/** Facts the role gives an account of the same kind, over whatever the scenario's entry stored [FR-LED-5]. */
const ROLE_FACTS = [
  'owner',
  'beneficiary',
  'flavor',
  'decedentBirthDate',
  'decedentDeathDate',
  'beneficiaryClass',
] as const

/**
 * A linked entry as its ledger account's role makes it now [FR-LED-5]: the role's kind and owner, always. The same
 * kind keeps the entry's settings; another kind is the role's account with the entry's return and fee. Null when the
 * role isn't one the plan models (any more).
 */
function followRole(
  entry: PlanAccountT,
  a: LedgerSnapshot['accounts'][number],
  balance: number,
): { account: AccountT; from?: AccountT['type'] } | null {
  const derived = engineAccountFor(a, balance) as (Partial<AccountT> & { type: AccountT['type'] }) | null
  if (!derived) return null
  const sameKind =
    derived.type === entry.type &&
    (derived.type !== 'inherited_ira' ||
      (derived as { flavor?: string }).flavor === (entry as { flavor?: string }).flavor)
  if (sameKind) {
    const account = engineAccount(entry, balance) as Record<string, unknown>
    for (const k of ROLE_FACTS) if (k in derived) account[k] = (derived as Record<string, unknown>)[k]
    return { account: account as AccountT }
  }
  // Not every kind has a return or a fee (a cash reserve has a rate): the role's defaults fill in.
  const kept = entry as { return?: unknown; fee?: number }
  const fee = (derived as { fee?: number }).fee ?? kept.fee ?? 0
  return {
    account: {
      ...derived,
      ...(entry.id ? { id: entry.id } : {}),
      return: kept.return ?? { preset: 'moderate' },
      fee,
    } as AccountT,
    from: entry.type,
  }
}

/** A stored entry as the engine sees it, with its balance. */
function engineAccount(entry: PlanAccountT, balance: number): AccountT {
  const { override: _, included: _i, ...rest } = entry
  return { ...rest, balance } as AccountT
}

/**
 * The scenario's accounts with the ledger's, each with its source: linked entries take the ledger's balance unless
 * `override.balance` replaces it; ledger accounts in modeled roles that the scenario doesn't mention join with default
 * assumptions; unlinked entries stay as planned accounts. Accounts whose ledger account is gone are dropped.
 */
export function planAccountRows(s: Pick<PlanScenarioT, 'accounts'>, ledger: LedgerSnapshot): PlanAccountRow[] {
  const byId = new Map(ledger.accounts.map((a) => [a.id as string, a]))
  const dollars = (id: string) => centsToDollars(Math.max(0, ledger.balances.get(id) ?? 0))
  const source = (id: string) => {
    const basis = ledgerBasis((byId.get(id)?.roleAttrs ?? {}) as Record<string, unknown>)
    return {
      acctId: id,
      name: byId.get(id)?.name ?? id,
      balance: dollars(id),
      asOf: ledger.asOf,
      ...(basis === undefined ? {} : { basis }),
    }
  }
  const out: PlanAccountRow[] = []
  const linked = new Set<string>()
  s.accounts.forEach((entry, i) => {
    if (!entry.ledgerAcctId) {
      // planned
      out.push({ account: engineAccount(entry, entry.balance ?? 0), storedIndex: i, overridden: false, included: true })
      return
    }
    const ledgerAccount = byId.get(entry.ledgerAcctId)
    if (!ledgerAccount) return
    const override = entry.override?.balance
    const followed = followRole(entry, ledgerAccount, override ?? dollars(entry.ledgerAcctId))
    // A role the plan doesn't model (any more): the account isn't in the plan, as if it were gone.
    if (!followed) return
    linked.add(entry.ledgerAcctId)
    const ledgerSource = source(entry.ledgerAcctId)
    let account = followed.account
    // A deferred annuity's basis is the ledger's unless the scenario overrides it.
    const basisOverride = entry.override?.basis
    if (account.type === 'deferred_annuity') {
      const basis = basisOverride ?? ledgerSource.basis
      const { basis: _, ...rest } = account
      account = (basis === undefined ? rest : { ...rest, basis }) as AccountT
    }
    out.push({
      account,
      storedIndex: i,
      ledger: ledgerSource,
      overridden: override !== undefined,
      included: entry.included !== false,
      ...(basisOverride !== undefined ? { basisOverridden: true } : {}),
      ...(followed.from ? { roleChanged: { from: followed.from } } : {}),
    })
  })
  for (const a of ledger.accounts) {
    if (linked.has(a.id)) continue
    const derived = engineAccountFor(a, dollars(a.id))
    if (derived)
      out.push({
        account: { return: { preset: 'moderate' }, fee: 0, ...derived } as AccountT,
        storedIndex: null,
        ledger: source(a.id),
        overridden: false,
        included: true,
      })
  }
  return out
}

/** The scenario's accounts as the engine sees them (see `planAccountRows`). */
export function scenarioAccountsFromLedger(s: Pick<PlanScenarioT, 'accounts'>, ledger: LedgerSnapshot): AccountT[] {
  return planAccountRows(s, ledger).flatMap((r) => (r.included ? [r.account] : []))
}

/**
 * The default base date [FR-HH-7]: the month after the latest ledger data, and never before the engine's first
 * month (2027-01). A budget for next year moves it to that January (P7).
 */
export function defaultBaseDate(latestLedgerDate: string | null): string {
  if (!latestLedgerDate) return '2027-01'
  const y = Number(latestLedgerDate.slice(0, 4))
  const m = Number(latestLedgerDate.slice(5, 7))
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return next < '2027-01' ? '2027-01' : next
}
