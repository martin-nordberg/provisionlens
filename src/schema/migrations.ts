import { levelPayment } from '../engine/accounts/mortgage.ts'
import { groupLabel } from '../engine/budget/toPlan.ts'
import { parseYM } from '../engine/core/dates.ts'
import { oneTimeToGoals } from '../engine/goals/convert.ts'
import { budgetPlanFor } from '../engine/model/assemble.ts'
import { type LoanFacts, loanFacts } from '../engine/model/debtsFromLedger.ts'
import { goalLedgerViews } from '../engine/model/goalsFromLedger.ts'
import { budgetHomeCosts, homeFacts } from '../engine/model/homeFromLedger.ts'
import { annuityFacts, streamFacts } from '../engine/model/incomeFromLedger.ts'
import type { LedgerFacts } from '../engine/model/ledgerFacts.ts'
import { payFacts } from '../engine/model/payFromLedger.ts'
import { propertyBudget, propertyFacts } from '../engine/model/realEstateFromLedger.ts'
import { centsToDollars } from '../engine/money/index.ts'
import { type RoleId, roleCatalog } from '../ledger/roles/catalog.ts'
import { enteredToSpending, lineAsChange } from './enteredSpending.ts'
import {
  CURRENT_SCHEMA_VERSION,
  ExpenseItem,
  type ExpenseItemT,
  Goal,
  type GoalT,
  SpendingGroup,
  type SpendingGroupT,
  SpendingOverrideGroup,
} from './model.ts'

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
  // v6 [P15.3, U1]: debts and the home's mortgage come from loan accounts. Each plan debt, and the home's mortgage,
  // is matched to a loan account by `ledgerAcctId`, then by kind and balance; a matched entry keeps only its future
  // choices, and any fact that differs from the account (balance and its month, rate, payment, kind) becomes an
  // override, so results don't move. Unmatched entries stay planned (the mortgage as a planned debt of kind
  // 'mortgage'). A loan account the plan didn't model is kept out with `included: false`.
  5: (raw, notes, facts) => {
    if (!facts) throw new MigrationNeedsLedger('Upgrading this plan needs the ledger in its file.')
    const loans = facts.accounts.map((a) => loanFacts(a, facts)).filter((l): l is LoanFacts => l !== null)
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => (isObj(s) ? debtsV6(s, loans, notes) : s)),
    }
  },
  // v7 [P15.4, U2]: the home comes from its account. A scenario's home is linked to the ledger's `primary-home`
  // account: a value or basis that differs from the account's becomes an override, and so does a cost that differs
  // from the budget's when the scenario's spending comes from the budget. The entered costs stay, for spending that
  // isn't from the budget. Without a `primary-home` account, the home stays planned with its own value and basis.
  6: (raw, notes, facts) => {
    if (!facts) throw new MigrationNeedsLedger('Upgrading this plan needs the ledger in its file.')
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => (isObj(s) ? homeV7(s, facts, notes) : s)),
    }
  },
  // v8 [P15.6, U4]: pensions, annuities and income streams come from income accounts. Each of the plan's annuities is
  // linked to a `pension` or `annuity` account, and each stream to an other-income account of the same tax, by owner
  // and label; its facts become overrides, since no account has them yet (Setup › Other income offers Save to the
  // account). Unmatched ones stay planned. An account that would join the plan on its own is left out, so results
  // don't move.
  7: (raw, notes, facts) => {
    if (!facts) throw new MigrationNeedsLedger('Upgrading this plan needs the ledger in its file.')
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => (isObj(s) ? incomeV8(s, facts, notes) : s)),
    }
  },
  // v9 [P15.7, U3]: pay and saving come from paycheck templates. An adult's salary that equals their templates' gross
  // a year is dropped (the plan reads it); one that differs stays as this scenario's. Saving into an account a template
  // line goes to links to that line; a share, amount or Roth share that differs from the line's stays as an override.
  // The match stays. A template line the plan didn't have is left out, so results don't move.
  8: (raw, notes, facts) => {
    if (!facts) throw new MigrationNeedsLedger('Upgrading this plan needs the ledger in its file.')
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    const pays = payFacts(facts)
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => (isObj(s) ? workV9(s, pays, notes) : s)),
    }
  },
  // v10 [P15.8, U6]: a one-time cost is a goal. Every one-time expense item becomes a goal by convert.ts's rules (the
  // same amount, date, growth, survivor scaling, deduction and spending lever), out of the plan when the scenario's
  // spending came from the budget, which didn't use the entered items. A goal whose fixed saving equals the year-1
  // budget's lines into its funding account saves "from the budget"; one that differs keeps its own, with a note.
  9: (raw, notes, facts) => {
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => (isObj(s) ? goalsV10(s, notes, facts) : s)),
    }
  },
  // v11 [P15.10, U5, Q20]: one spending model. `expensesFrom` and the entered lists go: spending is the budget's
  // planning groups with dated changes. A scenario whose spending came from the budget keeps its unused entered lines
  // as spending changes, turned off. A scenario with entered spending keeps it exactly: each group's lines that ran
  // all along (from the base year, no end, growing with inflation, the group's survivor rule, no deduction) become the
  // group's own yearly amount (an override of the budget's, listed beside it), every other line a spending change on
  // its group with its own dates and settings, and a group the budget has but the lines didn't is set to $0. Its home
  // and other real estate had entered costs, so a cost that differs from the budget's becomes an override.
  10: (raw, notes, facts) => {
    const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : []
    const household = isObj(raw.household) ? raw.household : {}
    const baseYear = Number(String(household.baseDate ?? '').slice(0, 4))
    return {
      ...raw,
      scenarios: scenarios.map((s: unknown) => (isObj(s) ? spendingV11(s, baseYear, notes, facts) : s)),
    }
  },
}

/** The planning group an entered line moves to: its account's, when that's spending on the same lever; else its list's. */
function groupForLine(e: ExpenseItemT, wants: boolean, facts: LedgerFacts | undefined): SpendingGroupT {
  const listGroup: SpendingGroupT = wants ? 'discretionary' : 'essential'
  if (!e.ledgerAcctId || !facts) return listGroup
  const role = facts.budget?.roles.get(e.ledgerAcctId) ?? facts.accounts.find((a) => a.id === e.ledgerAcctId)?.role
  const g = role ? roleCatalog[role as RoleId]?.planningGroup : undefined
  if (!g || !SpendingGroup.options.includes(g as SpendingGroupT)) return listGroup
  return (g === 'discretionary') === wants ? (g as SpendingGroupT) : listGroup
}

function spendingV11(s: Raw, baseYear: number, notes: string[], facts: LedgerFacts | undefined): Raw {
  const scenario = `Scenario "${String(s.name ?? s.id)}"`
  const { expensesFrom, ...rest } = s
  const expenses = isObj(s.expenses) ? s.expenses : {}
  const { items: rawItems, discretionary: rawWants, ...kept } = expenses
  const parse = (list: unknown, wants: boolean) =>
    (Array.isArray(list) ? list : []).flatMap((e) => {
      const r = ExpenseItem.safeParse(e)
      return r.success && !r.data.oneTime ? [{ e: r.data, wants }] : []
    })
  const lines = [...parse(rawItems, false), ...parse(rawWants, true)]
  const changes: Raw[] = Array.isArray(s.spendingChanges) ? [...(s.spendingChanges as Raw[])] : []
  if (expensesFrom === 'budget') {
    for (const { e, wants } of lines) changes.push(lineAsChange(e, groupForLine(e, wants, facts), false))
    if (lines.length > 0)
      notes.push(
        `${scenario}: spending is the budget's, as it was. Its ${lines.length} entered expense line` +
          `${lines.length === 1 ? ' wasn’t' : 's weren’t'} used, and ${lines.length === 1 ? 'is' : 'are'} now ` +
          'spending changes, turned off (Setup › Spending). Turn one on to add it to the budget’s spending, or ' +
          'delete it.',
      )
    return { ...rest, expenses: kept, ...(changes.length > 0 ? { spendingChanges: changes } : {}) }
  }
  // Entered spending: kept exactly, as group amounts and changes on top of the budget's groups.
  const entered = enteredToSpending(lines, baseYear, (e, wants) => groupForLine(e, wants, facts))
  const override: Partial<Record<string, number>> = entered.override
  const moved = entered.moved
  changes.push(...entered.changes)
  // Every group the budget could put spending in (without the home, goals or properties that take lines out) is set,
  // so nothing the entered plan didn't have joins it; the figures listed are the budget's as this scenario sees them.
  const assumptions = { inflation: { mean: 0 } } as never
  const every = facts?.budget ? budgetPlanFor({ assumptions, home: undefined }, facts.budget).baseByGroup : {}
  for (const g of Object.keys(every)) if (SpendingOverrideGroup.options.includes(g as never)) override[g] ??= 0
  const plan = facts?.budget
    ? budgetPlanFor(
        {
          assumptions,
          home: isObj(s.home) ? (s.home as never) : undefined,
          goals: (Array.isArray(s.goals) ? s.goals : []) as never,
          modeledProperties: modeledV11(s, facts),
        },
        facts.budget,
      )
    : null
  const budget = plan?.baseByGroup ?? {}
  const listed = SpendingOverrideGroup.options
    .filter((g) => override[g] !== undefined)
    .map((g) => {
      const b = budget[g]
      return `${groupLabel[g]} ${usd(round2(override[g]!))}${plan ? ` (the budget has ${usd(round2(b ?? 0))})` : ''}`
    })
  if (listed.length > 0 || moved > 0)
    notes.push(
      `${scenario}: spending is the budget's now, with this scenario's own amounts kept so results don't change` +
        (listed.length > 0 ? `: ${listed.join(', ')} a year` : '') +
        (moved > 0
          ? `, and ${moved} entered line${moved === 1 ? '' : 's'} with ${moved === 1 ? 'its' : 'their'} own dates or settings as spending changes`
          : '') +
        '. On Setup › Spending, choose Use the ledger’s on a group to take the budget’s, or keep the amount on purpose.',
    )
  const out: Raw = {
    ...rest,
    expenses: { ...kept, ...(Object.keys(override).length > 0 ? { override } : {}) },
    ...(changes.length > 0 ? { spendingChanges: changes } : {}),
  }
  return costsV11(out, scenario, facts, notes)
}

/**
 * With entered spending, the home's and other real estate's costs were entered too (the home's own, a property's $0
 * unless overridden); the budget's are used now, so a cost that differs becomes an override.
 */
function costsV11(s: Raw, scenario: string, facts: LedgerFacts | undefined, notes: string[]): Raw {
  if (!facts?.budget) return s
  const differs = (a: number, b: number) => Math.abs(a - b) > 0.005
  const kept: string[] = []
  let out = s
  const home = isObj(s.home) ? s.home : null
  const budgetCosts = home?.ledgerAcctId ? budgetHomeCosts({ goals: s.goals as never }, facts.budget) : null
  if (home && budgetCosts) {
    const costs = isObj(home.costs) ? home.costs : {}
    const override = isObj(home.override) ? home.override : {}
    const over: Raw = { ...(isObj(override.costs) ? override.costs : {}) }
    for (const [k, label] of COSTS) {
      if (over[k] !== undefined) continue
      const c = typeof costs[k] === 'number' ? costs[k] : 0
      if (!differs(c, budgetCosts[k])) continue
      over[k] = c
      kept.push(`the home's ${label} ${usd(c)} a year (the budget has ${usd(budgetCosts[k])})`)
    }
    if (Object.keys(over).length > 0) out = { ...out, home: { ...home, override: { ...override, costs: over } } }
  }
  const entries = (Array.isArray(s.realEstate) ? s.realEstate : []).filter(isObj)
  const linked = new Set(entries.flatMap((e) => (typeof e.ledgerAcctId === 'string' ? [e.ledgerAcctId] : [])))
  const props = propertyFacts(facts)
  const extra: Raw[] =
    s.ledgerAccounts === 'linked'
      ? []
      : props.filter((p) => !linked.has(p.acctId)).map((p) => ({ id: p.acctId, ledgerAcctId: p.acctId }))
  const withZeroCosts = (e: Raw): Raw => {
    if (typeof e.ledgerAcctId !== 'string' || e.included === false) return e
    const b = propertyBudget({ goals: s.goals as never }, facts.budget, e.ledgerAcctId)
    if (!b) return e
    const name = props.find((p) => p.acctId === e.ledgerAcctId)?.name ?? e.ledgerAcctId
    const override: Raw = { ...(isObj(e.override) ? e.override : {}) }
    let changed = false
    for (const [k, label] of PROPERTY_FLOWS) {
      if (override[k] !== undefined || !differs(0, b[k])) continue
      override[k] = 0
      changed = true
      kept.push(`${name}'s ${label} $0 (the budget has ${usd(b[k])})`)
    }
    return changed ? { ...e, override } : e
  }
  const mapped = entries.map(withZeroCosts)
  // A property the scenario didn't mention joins with an entry only to hold its override.
  const added = extra.map(withZeroCosts).filter((e) => isObj(e.override))
  if (added.length > 0 || mapped.some((e, i) => e !== entries[i])) out = { ...out, realEstate: [...mapped, ...added] }
  if (kept.length > 0)
    notes.push(
      `${scenario}: its spending was entered, so its costs were too; it keeps as overrides ${kept.join(', ')}. ` +
        'On Home, choose Use the ledger’s to clear one.',
    )
  return out
}

/** The other real estate a stored scenario models: linked entries it keeps, and the rest unless it lists only its own. */
function modeledV11(s: Raw, facts: LedgerFacts): Set<string> {
  const entries = (Array.isArray(s.realEstate) ? s.realEstate : []).filter(isObj)
  const listed = new Map(entries.flatMap((e) => (typeof e.ledgerAcctId === 'string' ? [[e.ledgerAcctId, e]] : [])))
  return new Set(
    propertyFacts(facts)
      .filter((p) => {
        const e = listed.get(p.acctId)
        return e ? e.included !== false : s.ledgerAccounts !== 'linked'
      })
      .map((p) => p.acctId),
  )
}

const PROPERTY_FLOWS = [
  ['propertyTax', 'property tax'],
  ['otherCosts', 'other costs'],
  ['rent', 'rent'],
] as const

const round2 = (n: number) => Math.round(n * 100) / 100

function goalsV10(s: Raw, notes: string[], facts: LedgerFacts | undefined): Raw {
  const scenario = `Scenario "${String(s.name ?? s.id)}"`
  const expenses = isObj(s.expenses) ? s.expenses : {}
  const list = (k: string) => (Array.isArray(expenses[k]) ? (expenses[k] as unknown[]) : [])
  const parse = (e: unknown): ExpenseItemT | null => {
    const r = ExpenseItem.safeParse(e)
    return r.success ? r.data : null
  }
  const rawGoals = (Array.isArray(s.goals) ? s.goals : []).filter(isObj)
  let goals: Raw[] = rawGoals
  let nextExpenses = expenses
  const items = list('items')
  const discretionary = list('discretionary')
  if ([...items, ...discretionary].some((e) => isObj(e) && e.oneTime === true)) {
    const fromBudget = s.expensesFrom === 'budget'
    // Only one-time lines are rebuilt; the others are kept as stored.
    const oneTime = (l: unknown[]) => l.filter((e) => isObj(e) && e.oneTime === true).map(parse)
    const one = oneTimeToGoals(
      {
        items: oneTime(items).filter((e): e is ExpenseItemT => e !== null),
        discretionary: oneTime(discretionary).filter((e): e is ExpenseItemT => e !== null),
      },
      new Set(rawGoals.map((g) => String(g.id))),
      rawGoals.length,
      !fromBudget,
    )
    goals = [...rawGoals, ...(one.goals as unknown as Raw[])]
    nextExpenses = {
      ...expenses,
      items: items.filter((e) => !(isObj(e) && e.oneTime === true)),
      discretionary: discretionary.filter((e) => !(isObj(e) && e.oneTime === true)),
    }
    notes.push(
      `${scenario}: one-time costs are goals now: ${one.converted.join(', ')}.${
        fromBudget
          ? ' They’re out of the plan, as the entered costs were while spending comes from the budget; turn one on in Goals to plan for it.'
          : ' Results don’t change.'
      }`,
    )
  }
  if (facts) goals = budgetSavingV10(scenario, s, goals, facts, notes)
  return { ...s, expenses: nextExpenses, goals }
}

/** A goal's fixed saving per year, or null when it isn't fixed. */
function fixedYearly(g: GoalT): number | null {
  const c = g.contribution
  return c.plan === 'fixed' ? (c.amount ?? 0) * (c.period === 'month' ? 12 : 1) : null
}

/** Goals whose fixed saving equals the budget's lines into their account save from the budget (P15.8). */
function budgetSavingV10(scenario: string, s: Raw, goals: Raw[], facts: LedgerFacts, notes: string[]): Raw[] {
  if (!facts.budget) return goals
  const parsed = goals.map((g) => Goal.safeParse(g))
  if (parsed.some((p) => !p.success)) return goals
  const typed = parsed.map((p) => p.data as GoalT)
  const accounts = (Array.isArray(s.accounts) ? s.accounts : []).filter(isObj) as never
  const same = (a: number, b: number) => Math.abs(a - b) < 0.005
  const views = goalLedgerViews({ accounts, goals: typed }, facts)
  let chosen = new Set(
    typed
      .filter((g) => {
        const v = views.get(g.id)
        const fixed = fixedYearly(g)
        return g.included && v && v.lines.length > 0 && fixed !== null && same(fixed, (v.budgetYearly ?? 0) / 100)
      })
      .map((g) => g.id),
  )
  // Goals that share an account split its lines; keep only those whose share still equals their saving.
  for (let round = 0; round < 5 && chosen.size > 0; round++) {
    const trial = typed.map((g) =>
      chosen.has(g.id) ? { ...g, contribution: { ...g.contribution, plan: 'budget' as const } } : g,
    )
    const after = goalLedgerViews({ accounts, goals: trial }, facts)
    const keep = new Set(
      [...chosen].filter((id) => {
        const g = typed.find((x) => x.id === id)!
        return same(fixedYearly(g) ?? 0, (after.get(id)?.budgetYearly ?? 0) / 100)
      }),
    )
    if (keep.size === chosen.size) break
    chosen = keep
  }
  const year = facts.budget.year1.year
  const out = goals.map((raw, i) => {
    const g = typed[i]!
    const v = views.get(g.id)
    if (chosen.has(g.id)) {
      const c = isObj(raw.contribution) ? raw.contribution : {}
      return { ...raw, contribution: { ...c, plan: 'budget', amount: undefined, period: undefined } }
    }
    if (g.included && v && v.lines.length > 0 && v.budgetYearly !== null) {
      const own = fixedYearly(g)
      notes.push(
        `${scenario}: goal "${g.name}": the ${year} budget saves ${usd(v.budgetYearly / 100)} a year into its account; the plan’s own saving (${
          own !== null
            ? `${usd(own)} a year`
            : g.contribution.plan === 'percent'
              ? 'a share of pay'
              : g.contribution.plan === 'none'
                ? 'none'
                : 'what it takes'
        }) was kept. Choose “From the budget” on the goal to use the budget’s.`,
      )
    }
    return raw
  })
  return out.map((g) => {
    if (!isObj(g.contribution)) return g
    const c = Object.fromEntries(Object.entries(g.contribution).filter(([, v]) => v !== undefined))
    return { ...g, contribution: c }
  })
}

function workV9(s: Raw, pays: ReturnType<typeof payFacts>, notes: string[]): Raw {
  const scenario = `Scenario "${String(s.name ?? s.id)}"`
  const work = isObj(s.work) ? s.work : {}
  const accounts = (Array.isArray(s.accounts) ? s.accounts : []).filter(isObj)
  const next: Raw = { ...work }
  for (const person of ['person1', 'person2'] as const) {
    const pay = pays[person]
    const w = isObj(work[person]) ? work[person] : undefined
    if (!w) continue
    // Without paychecks, pay stays entered; none is the same as nothing stored.
    if (!pay) {
      if (w.salary === 0) {
        const { salary: _, ...rest } = w
        next[person] = rest
      }
      continue
    }
    const kept: string[] = []
    const out: Raw = { ...w }
    const salary = typeof w.salary === 'number' ? w.salary : 0
    if (pay.salary === undefined)
      notes.push(
        `${scenario}: ${person === 'person1' ? 'Person 1' : 'Person 2'}'s pay stays as entered until each paycheck ` +
          'template has its frequency (Paychecks).',
      )
    else if (Math.abs(salary - pay.salary) < 0.005) delete out.salary
    else kept.push(`pay ${usd(salary)} a year (the paychecks give ${usd(pay.salary)})`)
    const lines = new Map(pay.contributions.map((c) => [c.acctId, c]))
    const used = new Set<string>()
    const contributions = (Array.isArray(w.contributions) ? w.contributions : []).filter(isObj).map((c) => {
      const acct = accounts.find((a) => a.id === c.account || a.label === c.account)
      const ledgerAcctId = typeof acct?.ledgerAcctId === 'string' ? acct.ledgerAcctId : undefined
      const line = ledgerAcctId ? lines.get(ledgerAcctId) : undefined
      if (!ledgerAcctId || !line || used.has(ledgerAcctId)) return c
      used.add(ledgerAcctId)
      const { account: _, percent, amount, rothShare, ...rest } = c
      const override: Raw = {}
      if (typeof percent === 'number') {
        if (percent !== line.percent) override.percent = percent
      } else if (typeof amount === 'number') override.amount = amount
      // The engine treats a Roth 401(k) with no Roth share as all Roth.
      const roth = typeof rothShare === 'number' ? rothShare : 0
      const effective = acct?.type === 'roth_401k' && roth === 0 ? 1 : roth
      if (effective !== line.rothShare) override.rothShare = effective
      for (const [k, v] of Object.entries(override))
        kept.push(
          `${k === 'rothShare' ? 'Roth share' : k === 'percent' ? 'saving' : 'yearly saving'} into "${line.name}" ` +
            `${k === 'amount' ? usd(v as number) : pct(v as number)}` +
            (k === 'amount' ? '' : ` (the paycheck shows ${pct(k === 'percent' ? line.percent : line.rothShare)})`),
        )
      return { ledgerAcctId, ...override, ...rest }
    })
    if (s.ledgerAccounts !== 'linked')
      for (const l of lines.values())
        if (!used.has(l.acctId)) {
          contributions.push({ ledgerAcctId: l.acctId, included: false })
          kept.push(`saving into "${l.name}" left out, as the plan didn't have it`)
        }
    out.contributions = contributions
    next[person] = out
    notes.push(
      `${scenario}: ${person === 'person1' ? 'Person 1' : 'Person 2'}'s pay and saving now come from the paychecks` +
        (kept.length > 0
          ? `, keeping in this scenario the ${kept.join(', ')}. On Work and pay, choose Use the ledger’s to clear ` +
            'one, or keep it on purpose.'
          : ', which agreed with the plan.'),
    )
  }
  return { ...s, work: next }
}

const norm = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * Pairs plan entries with accounts: the same label first (an account with no owner matches any owner), then an entry
 * and an account that are each the only unmatched one for an owner the account names.
 */
function pair<A extends { acctId: string; name: string; owner?: string }>(
  entries: Raw[],
  accounts: A[],
  fits: (e: Raw, a: A) => boolean,
): Map<number, A> {
  const out = new Map<number, A>()
  const used = new Set<string>()
  const ownerFits = (e: Raw, a: A) => a.owner === undefined || a.owner === e.owner
  entries.forEach((e, i) => {
    const a = accounts.find(
      (a) => !used.has(a.acctId) && fits(e, a) && ownerFits(e, a) && norm(a.name) === norm(e.label),
    )
    if (a) {
      out.set(i, a)
      used.add(a.acctId)
    }
  })
  entries.forEach((e, i) => {
    if (out.has(i)) return
    const free = accounts.filter(
      (a) => !used.has(a.acctId) && fits(e, a) && a.owner !== undefined && a.owner === e.owner,
    )
    const rivals = entries.filter((f, j) => !out.has(j) && f.owner === e.owner && free.some((a) => fits(f, a)))
    if (free.length === 1 && rivals.length === 1) {
      out.set(i, free[0]!)
      used.add(free[0]!.acctId)
    }
  })
  return out
}

/** Each fact a linked entry can override, with the value assembly uses when the account leaves it empty. */
const ANNUITY_FACTS: Record<string, unknown> = {
  owner: 'person1',
  monthly: undefined,
  start: undefined,
  colaPercent: 0,
  survivorPercent: 0,
  qualified: true,
  exclusionRatio: 0,
  basis: undefined,
}
const STREAM_FACTS: Record<string, unknown> = {
  owner: 'joint',
  annual: undefined,
  start: undefined,
  end: undefined,
  indexing: 'inflation',
}

function incomeV8(s: Raw, facts: LedgerFacts, notes: string[]): Raw {
  const scenario = `Scenario "${String(s.name ?? s.id)}"`
  const income = isObj(s.income) ? s.income : {}
  const annuities = (Array.isArray(income.annuities) ? income.annuities : []).filter(isObj)
  const streams = (Array.isArray(income.streams) ? income.streams : []).filter(isObj)
  const pensions = facts.accounts.flatMap((a) => annuityFacts(a, facts) ?? [])
  const others = facts.accounts.flatMap((a) => streamFacts(a, facts) ?? [])
  const linked: string[] = []

  const toEntry = <A extends { acctId: string; name: string }>(
    e: Raw,
    a: A | undefined,
    defaults: Record<string, unknown>,
  ): Raw => {
    const { included, label, ...fields } = e
    const kept = {
      ...(included === false ? { included: false } : {}),
      ...(a && norm(label) === norm(a.name) ? {} : { label }),
    }
    if (!a) return { ...kept, ...fields }
    const override: Raw = {}
    for (const [k, d] of Object.entries(defaults)) {
      const v = fields[k]
      const l = (a as unknown as Raw)[k] ?? d
      if (v !== undefined && JSON.stringify(v) !== JSON.stringify(l)) override[k] = v
    }
    linked.push(`"${String(label)}" to "${a.name}"`)
    return { ledgerAcctId: a.acctId, ...kept, ...(Object.keys(override).length > 0 ? { override } : {}) }
  }

  const annuityPairs = pair(annuities, pensions, () => true)
  const streamPairs = pair(streams, others, (e, a) => (e.tax ?? 'ordinary') === a.tax)
  const nextAnnuities = annuities.map((e, i) => toEntry(e, annuityPairs.get(i), ANNUITY_FACTS))
  const nextStreams = streams.map((e, i) => toEntry(e, streamPairs.get(i), STREAM_FACTS))
  // Accounts that would now join on their own, which the plan didn't have.
  const left: string[] = []
  if (s.ledgerAccounts !== 'linked') {
    const usedA = new Set([...annuityPairs.values()].map((a) => a.acctId))
    // A pension with a pending choice (P15.12) joins too, as its first option.
    for (const a of pensions)
      if (!usedA.has(a.acctId) && ((a.monthly !== undefined && a.start !== undefined) || a.choice !== undefined)) {
        nextAnnuities.push({ ledgerAcctId: a.acctId, included: false })
        left.push(a.name)
      }
    const usedS = new Set([...streamPairs.values()].map((a) => a.acctId))
    for (const a of others)
      if (!usedS.has(a.acctId) && a.annual !== undefined && a.start !== undefined) {
        nextStreams.push({ ledgerAcctId: a.acctId, included: false })
        left.push(a.name)
      }
  }
  if (linked.length > 0)
    notes.push(
      `${scenario}: income now comes from income accounts, linking ${linked.join(', ')}. Figures the accounts don't ` +
        'have yet are overrides until they’re saved to the accounts on Other income.',
    )
  if (left.length > 0)
    notes.push(
      `${scenario} leaves out ${left.map((n) => `"${n}"`).join(', ')}, which the plan didn't have. Turn it on in ` +
        'Other income to plan with it.',
    )
  if (annuities.length === 0 && streams.length === 0 && left.length === 0) return s
  return { ...s, income: { ...income, annuities: nextAnnuities, streams: nextStreams } }
}

const COSTS = [
  ['propertyTax', 'property tax'],
  ['insurance', 'insurance'],
  ['maintenance', 'upkeep'],
] as const

function homeV7(s: Raw, facts: LedgerFacts, notes: string[]): Raw {
  const scenario = `Scenario "${String(s.name ?? s.id)}"`
  const ledger = homeFacts(facts)
  if (!isObj(s.home)) {
    if (ledger)
      notes.push(
        `${scenario} has no home, though the ledger has "${ledger.name}". To plan with it, turn on We own a home ` +
          'on Home.',
      )
    return s
  }
  if (!ledger) return s
  const { value, basis, ...home } = s.home
  const override: Raw = {}
  const kept: string[] = []
  const differs = (a: number, b: number) => Math.abs(a - b) > 0.005
  if (typeof value === 'number' && differs(value, ledger.value)) {
    override.value = value
    kept.push(`value ${usd(value)} (the account has ${usd(ledger.value)} on ${facts.asOf})`)
  }
  const entered = typeof basis === 'number' ? basis : 0
  if (differs(entered, ledger.basis ?? 0)) {
    override.basis = entered
    kept.push(`basis ${usd(entered)} (the account has ${ledger.basis === undefined ? 'none' : usd(ledger.basis)})`)
  }
  const budget = budgetHomeCosts({ expensesFrom: s.expensesFrom as never }, facts.budget)
  if (budget) {
    const costs = isObj(home.costs) ? home.costs : {}
    const over: Raw = {}
    for (const [k, label] of COSTS) {
      const c = typeof costs[k] === 'number' ? costs[k] : 0
      if (!differs(c, budget[k])) continue
      over[k] = c
      kept.push(`${label} ${usd(c)} a year (the budget has ${usd(budget[k])})`)
    }
    if (Object.keys(over).length > 0) override.costs = over
  }
  notes.push(
    `${scenario}: the home now comes from its account "${ledger.name}"` +
      (kept.length > 0
        ? `, keeping as overrides in this scenario its ${kept.join(', ')}. On Home, choose Use the ledger’s to clear ` +
          'one, or keep it on purpose.'
        : ', which agreed with the plan.'),
  )
  return {
    ...s,
    home: { ...home, ledgerAcctId: ledger.acctId, ...(Object.keys(override).length > 0 ? { override } : {}) },
  }
}

/** Whether a loan account, left alone, would be modeled in a scenario (see debtsFromLedger.ts). */
function modeledByDefault(l: LoanFacts, hasHome: boolean): boolean {
  if (l.rate === undefined || l.payment === undefined) return false
  return l.kind !== 'mortgage' || hasHome
}

function debtsV6(s: Raw, loans: LoanFacts[], notes: string[]): Raw {
  const scenario = `Scenario "${String(s.name ?? s.id)}"`
  const debts = (Array.isArray(s.debts) ? s.debts : []).filter(isObj)
  const home = isObj(s.home) ? s.home : undefined
  const mortgage = home && isObj(home.mortgage) ? home.mortgage : undefined
  const taken = new Set<string>()
  const pick = (byId: unknown, kind: string, balance: number): LoanFacts | undefined => {
    const linked = typeof byId === 'string' ? loans.find((l) => l.acctId === byId && !taken.has(l.acctId)) : undefined
    if (linked) return linked
    const near = loans
      .filter((l) => !taken.has(l.acctId) && l.kind === kind)
      .filter((l) => Math.abs(l.balance - balance) <= Math.max(1000, 0.2 * Math.max(l.balance, balance)))
      .sort((a, b) => Math.abs(a.balance - balance) - Math.abs(b.balance - balance))
    return near[0]
  }
  const fromLedger: string[] = []
  const link = (d: Raw, kind: string, l: LoanFacts, extra: Raw): Raw => {
    taken.add(l.acctId)
    const name = String(d.label ?? 'Mortgage')
    const override: Raw = {}
    const said: string[] = []
    const balance = Number(d.balance)
    if (balance !== l.balance || d.asOf !== l.asOf) {
      override.balance = balance
      override.asOf = d.asOf
      said.push(`balance ${usd(balance)} as of ${String(d.asOf)} (the ledger has ${usd(l.balance)} on ${l.asOfDate})`)
    }
    if (d.rate !== l.rate) {
      override.rate = d.rate
      said.push(
        `rate ${pct(Number(d.rate))} (${l.rate === undefined ? 'the account has none' : `the account has ${pct(l.rate)}`})`,
      )
    }
    if (d.payment !== l.payment) {
      override.payment = d.payment
      said.push(
        `payment ${usd(Number(d.payment))} (${l.payment === undefined ? 'the account has none' : `the account has ${usd(l.payment)}`})`,
      )
    }
    if (kind !== l.kind) override.kind = kind
    if (said.length === 0) fromLedger.push(name)
    else
      notes.push(
        `${scenario}: "${name}" is now the loan account "${l.name}" and keeps the plan's ${said.join(', ')} as ` +
          'overrides in this scenario. On Debts, choose Use the ledger’s to clear one, or Save to the account.',
      )
    const refinances = Array.isArray(d.refinances) ? d.refinances : []
    return {
      id: d.id ?? d.label ?? l.acctId,
      ledgerAcctId: l.acctId,
      ...(d.forgiveness !== undefined ? { forgiveness: d.forgiveness } : {}),
      refinances,
      ...extra,
      ...(Object.keys(override).length > 0 ? { override } : {}),
    }
  }
  const out: Raw[] = debts.map((d) => {
    const kind = String(d.kind ?? 'other')
    const l = pick(d.ledgerAcctId, kind, Number(d.balance))
    if (l) return link(d, kind, l, {})
    notes.push(`${scenario}: "${String(d.label)}" matches no loan account, so it stays a planned debt.`)
    const { ledgerAcctId: _, ...planned } = d
    return planned
  })
  if (mortgage) {
    const extra: Raw = {
      ...(mortgage.extraMonthly !== undefined ? { extraMonthly: mortgage.extraMonthly } : {}),
      ...(Array.isArray(mortgage.lumpSums) ? { lumpSums: mortgage.lumpSums } : {}),
    }
    const l = pick(undefined, 'mortgage', Number(mortgage.balance))
    if (l) out.push(link({ ...mortgage, id: 'mortgage', label: 'Mortgage' }, 'mortgage', l, extra))
    else {
      notes.push(`${scenario}: the home's mortgage matches no loan account, so it stays a planned debt on Debts.`)
      const { extraMonthly: _e, lumpSums: _l, refinances, ...facts } = mortgage
      out.push({
        id: 'mortgage',
        label: 'Mortgage',
        kind: 'mortgage',
        ...facts,
        refinances: Array.isArray(refinances) ? refinances : [],
        ...extra,
      })
    }
  }
  for (const l of loans) {
    if (taken.has(l.acctId) || !modeledByDefault(l, home !== undefined)) continue
    out.push({ ledgerAcctId: l.acctId, included: false, refinances: [] })
    notes.push(
      `${scenario}: the loan account "${l.name}" wasn't in the plan, so it's left out of this scenario. ` +
        'Include it on Debts.',
    )
  }
  if (fromLedger.length > 0)
    notes.push(
      `${scenario}: ${fromLedger.map((n) => `"${n}"`).join(', ')} now ${fromLedger.length === 1 ? 'comes' : 'come'} ` +
        'from ' +
        (fromLedger.length === 1 ? 'its loan account' : 'their loan accounts') +
        ', which agreed with the plan.',
    )
  const rest: Raw = { ...s, debts: out }
  if (home) {
    const { mortgage: _m, ...h } = home
    rest.home = h
  }
  return rest
}

const pct = (r: number) => `${Number((r * 100).toFixed(3))}%`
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
