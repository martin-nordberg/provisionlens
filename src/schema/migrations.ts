import { levelPayment } from '../engine/accounts/mortgage.ts'
import { parseYM } from '../engine/core/dates.ts'
import type { LedgerFacts } from '../engine/model/ledgerFacts.ts'
import { centsToDollars } from '../engine/money/index.ts'
import { CURRENT_SCHEMA_VERSION } from './model.ts'

type Raw = Record<string, unknown>

/** A migration that needs the ledger ran without it [P15.2, D: OQ-ROLE-11]. */
export class MigrationNeedsLedger extends Error {}

/**
 * Migrations keyed by the version they upgrade *from*. Each takes a raw (unvalidated) object of version n and
 * returns version n + 1 [FR-FILE-3]. A step may push notes for the user about anything it could not carry over.
 * From version 4 on, steps may read the ledger's facts (`docs/unification.md`, "Migrations that need the ledger"):
 * they link what they can, keep any value that differs from the ledger as an override so results don't move, and
 * never change the ledger. Versions up to 4 are also the engine's shape, which the YAML fixtures use.
 */
export const migrations: Record<number, (raw: Raw, notes: string[], facts?: LedgerFacts) => Raw> = {
  // v2: the home's mortgage moved from a linked expense row to the home itself (balance, rate, payoff), with
  // property tax, insurance and maintenance as home costs. The balance and rate cannot be derived from the row,
  // so the link is dropped and the row is left in place (it no longer stops when the home is sold).
  1: (raw, notes) => {
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => {
        if (!isObj(s) || !isObj(s.home) || !('mortgageExpense' in s.home)) return s
        const { mortgageExpense, ...home } = s.home
        notes.push(
          `Scenario "${String(s.name ?? s.id)}": the home is no longer linked to the "${String(mortgageExpense)}" ` +
            'expense. Enter the mortgage balance, rate and payoff month, plus property tax and insurance, on the ' +
            'Home screen, then remove them from Expenses.',
        )
        return { ...s, home }
      }),
    }
  },
  // v3: the mortgage is described by its monthly payment instead of a payoff month, so extra principal payments
  // shorten the loan. The payment is the level payment that retires the balance by the old payoff month.
  2: (raw, notes) => {
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => {
        if (!isObj(s) || !isObj(s.home) || !isObj(s.home.mortgage)) return s
        const { payoff, ...mg } = s.home.mortgage
        const n = parseYM(String(payoff)) - parseYM(String(mg.asOf))
        const balance = Number(mg.balance)
        const payment = Math.ceil(levelPayment(balance, Number(mg.rate), Math.max(1, n)) * 100) / 100
        notes.push(
          `Scenario "${String(s.name ?? s.id)}": the mortgage now uses its monthly payment instead of a payoff ` +
            `month. It was set to $${payment.toFixed(2)}, which pays it off in ${String(payoff)}. On the Home ` +
            'screen, replace it with the principal + interest you actually pay, including any extra principal.',
        )
        return { ...s, home: { ...s.home, mortgage: { ...mg, payment } } }
      }),
    }
  },
  // v4: generic adults [FR-HH-1, FR-HH-3, FR-RET-1]. The Primary becomes Person 1, not yet claiming; the Spouse
  // becomes Person 2, already claiming. Owners, heirs and per-person settings follow; sex was optional and is now
  // required, so the old defaults are written in.
  3: (raw) => {
    const hh = isObj(raw.household) ? raw.household : {}
    const people = isObj(hh.people) ? hh.people : {}
    const p = isObj(people.primary) ? people.primary : {}
    const s = isObj(people.spouse) ? people.spouse : undefined
    const { ss: pss, ...pRest } = p
    const person1 = { sex: 'male', ...pRest, ss: { status: 'not_claiming', ...(isObj(pss) ? pss : {}) } }
    let person2: Raw | undefined
    if (s) {
      const { ss: sss, ...sRest } = s
      person2 = { sex: 'female', ...sRest, ss: { status: 'claiming', ...(isObj(sss) ? sss : {}) } }
    }
    const who = (v: unknown) => (v === 'primary' ? 'person1' : v === 'spouse' ? 'person2' : v)
    const rekey = (o: unknown) =>
      isObj(o)
        ? Object.fromEntries(
            Object.entries(o).map(([k, v]) => [k === 'primary' ? 'person1' : k === 'spouse' ? 'person2' : k, v]),
          )
        : o
    const mapList = (list: unknown, key: string) =>
      Array.isArray(list) ? list.map((x) => (isObj(x) && key in x ? { ...x, [key]: who(x[key]) } : x)) : list
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      household: { ...hh, people: { person1, ...(person2 ? { person2 } : {}) } },
      scenarios: scenarios.map((sc: unknown) => {
        if (!isObj(sc)) return sc
        const out: Raw = { ...sc }
        if (Array.isArray(sc.accounts)) out.accounts = mapList(mapList(sc.accounts, 'owner'), 'beneficiary')
        if (Array.isArray(sc.inheritances)) out.inheritances = mapList(sc.inheritances, 'heir')
        if (isObj(sc.income)) {
          out.income = {
            ...sc.income,
            ...(Array.isArray(sc.income.annuities) ? { annuities: mapList(sc.income.annuities, 'owner') } : {}),
            ...(Array.isArray(sc.income.streams) ? { streams: mapList(sc.income.streams, 'owner') } : {}),
          }
        }
        if (isObj(sc.healthcare) && isObj(sc.healthcare.pre65)) {
          out.healthcare = { ...sc.healthcare, pre65: rekey(sc.healthcare.pre65) }
        }
        if (isObj(sc.assumptions) && isObj(sc.assumptions.mortality)) {
          const m = sc.assumptions.mortality
          out.assumptions = {
            ...sc.assumptions,
            mortality: {
              ...m,
              ...(isObj(m.deathAge) ? { deathAge: rekey(m.deathAge) } : {}),
              ...(isObj(m.ageOffset) ? { ageOffset: rekey(m.ageOffset) } : {}),
            },
          }
        }
        if (Array.isArray(sc.consoleLevers)) {
          out.consoleLevers = sc.consoleLevers.map((l: unknown) =>
            isObj(l) && typeof l.path === 'string'
              ? { ...l, path: l.path.replace(/\.primary\b/g, '.person1').replace(/\.spouse\b/g, '.person2') }
              : l,
          )
        }
        return out
      }),
    }
  },
  // v5 [P15.2]: the plan stores facts of a linked account only as overrides. A linked account's `balanceFrom` and
  // `balance` become nothing when it took the ledger's balance, or when the balance entered in the plan equals the
  // ledger's; otherwise the entered balance becomes `override.balance`. Planned accounts keep their balance.
  4: (raw, notes, facts) => {
    if (!facts) throw new MigrationNeedsLedger('Upgrading this plan needs the ledger in its file.')
    const byId = new Map(facts.accounts.map((a) => [a.id as string, a]))
    const cents = (id: string) => Math.max(0, facts.balances.get(id) ?? 0)
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => {
        if (!isObj(s) || !Array.isArray(s.accounts)) return s
        const scenario = `Scenario "${String(s.name ?? s.id)}"`
        const fromLedger: string[] = []
        const accounts = s.accounts.map((a: unknown) => {
          if (!isObj(a)) return a
          const { balanceFrom, balance, ...rest } = a
          const id = rest.ledgerAcctId
          if (typeof id !== 'string') return balance === undefined ? rest : { ...rest, balance }
          if (balanceFrom === 'ledger') return rest
          const entered = typeof balance === 'number' ? balance : 0
          const acct = byId.get(id)
          const name = acct?.name ?? String(rest.label ?? rest.id ?? id)
          if (!acct) {
            notes.push(
              `${scenario}: "${name}" is linked to a ledger account that no longer exists, so the plan leaves it ` +
                'out, as before. Delete it on Accounts in the plan, or add it again as a planned account.',
            )
            return { ...rest, override: { balance: entered } }
          }
          if (entered === centsToDollars(cents(id))) {
            fromLedger.push(name)
            return rest
          }
          notes.push(
            `${scenario}: "${name}" keeps the starting balance entered in the plan, ${usd(entered)}, as an override ` +
              `in this scenario; the ledger has ${usd(centsToDollars(cents(id)))} on ${facts.asOf}. On Accounts in ` +
              'the plan, choose Use the ledger’s to clear it, or keep it on purpose.',
          )
          return { ...rest, override: { balance: entered } }
        })
        if (fromLedger.length > 0)
          notes.push(
            `${scenario}: the balance entered for ${fromLedger.map((n) => `"${n}"`).join(', ')} matched the ` +
              'ledger’s, so it now comes from the ledger.',
          )
        return { ...s, accounts }
      }),
    }
  },
}

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Migrates `raw` from `fromVersion` up to `to` (the stored plan's current version unless given; the YAML reader stops
 * at the engine's). Steps that need the ledger read `facts`, and throw `MigrationNeedsLedger` without them.
 */
export function migrate(
  raw: Raw,
  fromVersion: number,
  notes: string[] = [],
  facts?: LedgerFacts,
  to: number = CURRENT_SCHEMA_VERSION,
): Raw {
  let current = raw
  for (let v = fromVersion; v < to; v++) {
    const step = migrations[v]
    if (!step) throw new Error(`no migration from schema version ${v}`)
    current = { ...step(current, notes, facts), schemaVersion: v + 1 }
  }
  return current
}
