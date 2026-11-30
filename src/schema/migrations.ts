import { levelPayment } from '../engine/accounts/mortgage.ts'
import { parseYM } from '../engine/core/dates.ts'
import { CURRENT_SCHEMA_VERSION } from './model.ts'

type Raw = Record<string, unknown>

/**
 * Migrations keyed by the version they upgrade *from*. Each takes a raw (unvalidated) object of version n and
 * returns version n + 1 [FR-FILE-3]. A step may push notes for the user about anything it could not carry over.
 */
export const migrations: Record<number, (raw: Raw, notes: string[]) => Raw> = {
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
}

const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)

export function migrate(raw: Raw, fromVersion: number, notes: string[] = []): Raw {
  let current = raw
  for (let v = fromVersion; v < CURRENT_SCHEMA_VERSION; v++) {
    const step = migrations[v]
    if (!step) throw new Error(`no migration from schema version ${v}`)
    current = { ...step(current, notes), schemaVersion: v + 1 }
  }
  return current
}
