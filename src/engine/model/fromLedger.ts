// The plan's accounts from the ledger [FR-LED-5, FR-LED-6, FR-ROLE-7, FR-ROLE-11, FR-HH-7]. There is one account
// concept: the engine's accounts are the ledger accounts whose roles the retirement engine models, described by their
// roles and role attributes, never their names or categories. Each scenario keeps only assumptions about them (return,
// fees) and any balance override, keyed by the ledger account's ID (D: OQ-ROLE-7). Starting balances are ledger
// balances as of the day before the base date, converted from cents at the money boundary (NFR-ARCH-12). Plan
// entries without a ledger account are planned accounts (FR-ROLE-11): they exist in the plan only.
import type { Account } from '../../ledger/accounts/Account.ts'
import { type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import type { AccountT, HouseholdFile, ScenarioT } from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'

export type LedgerSnapshot = {
  accounts: readonly (Pick<Account, 'id' | 'acctType' | 'role' | 'roleAttrs'> & { name?: string })[]
  /** Each account's balance in its normal direction, in cents, at the end of `asOf`. */
  balances: ReadonlyMap<string, number>
  /** The day before the base date. */
  asOf: string
}

type Owner = 'person1' | 'person2' | 'joint'

/** The plan account for a ledger account, by its role; null when the engine doesn't model the role. */
export function engineAccountFor(a: LedgerSnapshot['accounts'][number], balance: number): Partial<AccountT> | null {
  const role = roleCatalog[a.role as RoleId]
  if (!role || role.generic || a.acctType !== 'ASSET') return null
  const attrs = (a.roleAttrs ?? {}) as Record<string, unknown>
  const owner = (attrs.owner as Owner | undefined) ?? 'joint'
  const person = owner === 'person2' ? 'person2' : 'person1'
  const base = { ledgerAcctId: a.id as string, balanceFrom: 'ledger' as const, balance }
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
  }
  /** The scenario's balance replaces the ledger's [P15.1, U8]. */
  overridden: boolean
}

/**
 * The scenario's accounts with the ledger's, each with its source: linked entries take the ledger's balance when
 * `balanceFrom` is 'ledger' (otherwise the entered balance is an override); ledger accounts in modeled roles that the
 * scenario doesn't mention join with default assumptions; unlinked entries stay as planned accounts. Accounts whose
 * ledger account is gone are dropped.
 */
export function planAccountRows(s: ScenarioT, ledger: LedgerSnapshot): PlanAccountRow[] {
  const byId = new Map(ledger.accounts.map((a) => [a.id as string, a]))
  const dollars = (id: string) => centsToDollars(Math.max(0, ledger.balances.get(id) ?? 0))
  const source = (id: string) => ({
    acctId: id,
    name: byId.get(id)?.name ?? id,
    balance: dollars(id),
    asOf: ledger.asOf,
  })
  const out: PlanAccountRow[] = []
  const linked = new Set<string>()
  s.accounts.forEach((entry, i) => {
    if (!entry.ledgerAcctId) {
      out.push({ account: entry, storedIndex: i, overridden: false }) // a planned account
      return
    }
    if (!byId.has(entry.ledgerAcctId)) return
    linked.add(entry.ledgerAcctId)
    const fromLedger = entry.balanceFrom === 'ledger'
    out.push({
      account: fromLedger ? ({ ...entry, balance: dollars(entry.ledgerAcctId) } as AccountT) : entry,
      storedIndex: i,
      ledger: source(entry.ledgerAcctId),
      overridden: !fromLedger,
    })
  })
  for (const a of ledger.accounts) {
    if (linked.has(a.id) || s.ledgerAccounts === 'linked') continue
    const derived = engineAccountFor(a, dollars(a.id))
    if (derived)
      out.push({
        account: { return: { preset: 'moderate' }, fee: 0, ...derived } as AccountT,
        storedIndex: null,
        ledger: source(a.id),
        overridden: false,
      })
  }
  return out
}

/** The scenario's accounts as the engine sees them (see `planAccountRows`). */
export function scenarioAccountsFromLedger(s: ScenarioT, ledger: LedgerSnapshot): AccountT[] {
  return planAccountRows(s, ledger).map((r) => r.account)
}

/** The household file the engine runs: every scenario's accounts built from the ledger. */
export function planWithLedger(file: HouseholdFile, ledger: LedgerSnapshot): HouseholdFile {
  return { ...file, scenarios: file.scenarios.map((s) => ({ ...s, accounts: scenarioAccountsFromLedger(s, ledger) })) }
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

/** The day before the base date, for ledger balances. */
export function balanceDate(baseDate: string): string {
  const d = new Date(`${baseDate}-01T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
