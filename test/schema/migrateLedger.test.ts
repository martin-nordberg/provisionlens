import { describe, expect, test } from 'bun:test'
import { assemblePlan, assembleScenario } from '@/engine/model/assemble.ts'
import { planAnnuityRows, planStreamRows } from '@/engine/model/incomeFromLedger.ts'
import { type LedgerFacts, loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import {
  legacyAssembleV4,
  legacyAssembleV5,
  legacyAssembleV6,
  legacyAssembleV7,
  legacyAssembleV8,
  legacyAssembleV9,
  legacyAssembleV10,
} from '@/engine/model/legacyAssemble.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { genBdlnId } from '@/ledger/budget/BdlnId.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { MigrationNeedsLedger, migrate } from '@/schema/migrations.ts'
import { type EngineHousehold, PlanDocument, PlanRealEstate } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// The ledger-aware migrations [FR-STO-3, FR-STO-8, FR-LED-6, NFR-TEST-12]: link what the plan held as its own copy,
// keep any figure that differs as an override, and the plan's results don't move: the deterministic year table of the
// migrated plan, assembled, equals the old plan's as the engine ran it before.
// - v5 (P15.2): a linked account's balance becomes the ledger's, or an override.
// - v6 (P15.3): debts and the home's mortgage become their loan accounts, with differing facts as overrides.
// - v7 (P15.4): the home becomes its `primary-home` account; a differing value, basis or budget cost is an override.
// - v8 (P15.6): annuities and streams link to income accounts by owner and label; an account the plan didn't have is
//   left out.
// - v9 (P15.7): pay and saving from pay link to the paycheck templates; a differing salary or share is an override.
// - v10 (P15.8): one-time costs become goals; a goal's fixed saving equal to the budget's lines into its account
//   saves from the budget.
// - v11 (P15.10): one spending model; entered spending becomes group amounts and spending changes, and with it the
//   home's and other real estate's entered costs become overrides.
// The reference joins here leave the budget's loan interest out of spending as v6 does (`debtsFromLoans`), so the
// tests isolate the migrations from that deliberate change (tested in toPlan.test.ts).

const TODAY = '2026-11-15'
type Obj = Record<string, unknown>
type Raw = Obj & { scenarios: (Obj & { accounts: Obj[]; debts: Obj[]; home?: Obj })[] }

async function sample(id: string, more: (built: ReturnType<typeof buildSample>) => unknown[] = () => []) {
  const def = SAMPLES.find((s) => s.id === id)!
  const built = buildSample(def, TODAY)
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  await new LedgerSession(f.store, f.origId, () => {}).commandBatch([...built.commands, ...more(built)] as never)
  const facts = await loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
  return { built, facts }
}

/**
 * The plan as version 8 stored it: each adult's salary and saving with their own facts, as the engine reads them,
 * saving naming the plan's account by its id.
 */
function asV8(plan: PlanDocument, facts: LedgerFacts): Raw {
  const raw = structuredClone(plan) as unknown as Raw
  raw.schemaVersion = 8
  raw.scenarios.forEach((s, i) => {
    // Before v11 (P15.10) the samples took their spending from the budget by saying so.
    s.expensesFrom = 'budget'
    const stored = plan.scenarios[i]!
    const work = assembleScenario(stored, facts).work
    const idOf = (ref: string) => stored.accounts.find((a) => a.ledgerAcctId === ref)?.id ?? ref
    s.work = Object.fromEntries(
      (['person1', 'person2'] as const).map((k) => [
        k,
        {
          ...structuredClone(work[k]),
          contributions: work[k].contributions.map((c) => ({ ...structuredClone(c), account: idOf(c.account) })),
        },
      ]),
    )
  })
  return raw
}

/** The plan as version 7 stored it: income with its own facts, as the engine reads them (none for account income). */
function asV7(plan: PlanDocument, facts: LedgerFacts, withAccountIncome: boolean): Raw {
  const raw = asV8(plan, facts)
  raw.schemaVersion = 7
  raw.scenarios.forEach((s, i) => {
    // Pending pension choices (P15.12) came later: a v7 plan had none.
    const { annuities, streams } = assembleScenario(plan.scenarios[i]!, facts).income
    s.income = withAccountIncome ? structuredClone({ annuities, streams }) : { annuities: [], streams: [] }
  })
  return raw
}

/** The plan as version 6 stored it: the home with its own value, basis and costs, as the engine reads them. */
function asV6(plan: PlanDocument, facts: LedgerFacts): Raw {
  const raw = asV7(plan, facts, false)
  raw.schemaVersion = 6
  raw.scenarios.forEach((s, i) => {
    // Other real estate joined the plan in P15.5, with no migration; older plans had none.
    delete s.realEstate
    const home = assembleScenario(plan.scenarios[i]!, facts).home
    if (!home) return
    const { mortgage: _, ...h } = structuredClone(home)
    s.home = h as unknown as Obj
  })
  return raw
}

/** The plan as version 5 stored it: debts and the home's mortgage with their own facts, as the engine reads them. */
function asV5(plan: PlanDocument, facts: LedgerFacts): Raw {
  const raw = asV6(plan, facts)
  raw.schemaVersion = 5
  raw.scenarios.forEach((s, i) => {
    const engine = assembleScenario(plan.scenarios[i]!, facts)
    s.debts = structuredClone(engine.debts) as unknown as Obj[]
    if (engine.home) s.home = structuredClone(engine.home) as unknown as Obj
  })
  return raw
}

/**
 * The generated plan with the costs a migrated home keeps (the ones it had, which were the budget's), without the
 * real estate older plans couldn't hold, and with account income the plan didn't have left out (P15.6).
 */
function expectedPlan(plan: PlanDocument, facts: LedgerFacts): PlanDocument {
  const out = structuredClone(plan)
  out.scenarios.forEach((s, i) => {
    const home = assembleScenario(plan.scenarios[i]!, facts).home
    if (s.home && home) s.home.costs = home.costs
    s.realEstate = []
    s.income.annuities.push(...leftOut(planAnnuityRows(plan.scenarios[i]!, facts), (r) => r.annuity ?? r.choice))
    s.income.streams.push(...leftOut(planStreamRows(plan.scenarios[i]!, facts), (r) => r.stream))
  })
  return out
}

function leftOut<R extends { storedIndex: number | null; ledger?: { acctId: string } }>(
  rows: R[],
  modeled: (r: R) => unknown,
) {
  return rows
    .filter((r) => r.storedIndex === null && modeled(r))
    .map((r) => ({ ledgerAcctId: r.ledger!.acctId, included: false }))
}

/** A migrated plan as the old engine ran it: other real estate (P15.5) left out, as it was then. */
function withoutRealEstate(doc: PlanDocument, facts: LedgerFacts): PlanDocument {
  const out = structuredClone(doc)
  const props = facts.accounts.filter((a) => a.role === 'other-real-estate').map((a) => a.id as string)
  for (const s of out.scenarios)
    s.realEstate = props.map((ledgerAcctId) => PlanRealEstate.parse({ ledgerAcctId, included: false }))
  return out
}

/** The plan as version 4 stored it: linked accounts took the ledger's balance with `balanceFrom: 'ledger'`. */
function asV4(v5: Raw): Raw {
  const raw = structuredClone(v5)
  raw.schemaVersion = 4
  for (const s of raw.scenarios)
    s.accounts = s.accounts.map((a) => (a.ledgerAcctId ? { ...a, balanceFrom: 'ledger', balance: 0 } : a))
  return raw
}

function upgrade(raw: Raw, facts?: LedgerFacts) {
  const notes: string[] = []
  const doc = PlanDocument.parse(migrate(structuredClone(raw), raw.schemaVersion as number, notes, facts))
  return { doc, notes }
}

/** Every row of the deterministic run at full retirement age, for each scenario. */
function yearTables(file: EngineHousehold) {
  return file.scenarios.map((s) => {
    const prep = prepare(file, s.id)
    return runDeterministic(prep, fraKey(prep)).rows
  })
}

describe.each(SAMPLES.map((s) => s.id))('sample %s', (id) => {
  test('migrates from v4, v5 and v6 to the generated plan, with the same year table', async () => {
    const { built, facts } = await sample(id)
    const expected = expectedPlan(built.plan, facts)
    const v6 = asV6(built.plan, facts)
    const from6 = upgrade(v6, facts)
    expect(from6.doc).toEqual(expected)
    const after = yearTables(assemblePlan(withoutRealEstate(from6.doc, facts), facts))
    // A household with other real estate (S5) can't match: before P15.5 a home dropped every housing-role line,
    // the rental's too, and today a left-out property's costs are spending. Its documents still must match.
    const same = (before: EngineHousehold) => {
      if (!SAMPLES.find((d) => d.id === id)!.rental) expect(after).toEqual(yearTables(before))
    }
    same(legacyAssembleV6(v6, facts))
    const v5 = asV5(built.plan, facts)
    const from5 = upgrade(v5, facts)
    expect(from5.doc).toEqual(expected)
    // Only notes that debts and the home now come from their accounts (nothing differed, so nothing is overridden),
    // and that account income the plan didn't have is left out.
    const leftOutNote = (n: string) => n.includes("which the plan didn't have")
    const agreed = (notes: string[]) => notes.every((n) => leftOutNote(n) || n.endsWith('which agreed with the plan.'))
    expect(agreed(from5.notes)).toBe(true)
    const sc = expected.scenarios[0]!
    const hasLeftOut = sc.income.annuities.length + sc.income.streams.length > 0
    // One for each adult paid through a paycheck template (P15.7).
    const paid = SAMPLES.find((d) => d.id === id)!.adults.filter((a) => a.salary).length
    expect(from5.notes.length).toBe((sc.debts.length > 0 ? 1 : 0) + (sc.home ? 1 : 0) + (hasLeftOut ? 1 : 0) + paid)
    same(legacyAssembleV5(v5, facts, true))
    const v4 = asV4(v5)
    const from4 = upgrade(v4, facts)
    expect(from4.doc).toEqual(expected)
    expect(from4.notes).toEqual(from5.notes)
    same(legacyAssembleV4(v4, facts, true))
  }, 30_000)

  test('migrates from v8, taking pay and saving from the paycheck templates, with the same year table', async () => {
    const { built, facts } = await sample(id)
    const v8 = asV8(built.plan, facts)
    const from8 = upgrade(v8, facts)
    // The plan's pay and 401(k) share were the templates': each adult's link, with nothing kept as an override.
    expect(from8.doc).toEqual(built.plan)
    expect(from8.notes.every((n) => n.endsWith('which agreed with the plan.'))).toBe(true)
    expect(yearTables(assemblePlan(from8.doc, facts))).toEqual(yearTables(legacyAssembleV8(v8, facts)))
  }, 30_000)

  test('migrates from v7, linking income to its accounts by label, with the same year table', async () => {
    const { built, facts } = await sample(id)
    const v7 = asV7(built.plan, facts, true)
    const from7 = upgrade(v7, facts)
    // The plan's income was the accounts' (S8's pension): each links, and nothing differs.
    const expected = structuredClone(built.plan)
    expected.scenarios.forEach((s, i) => {
      for (const r of planAnnuityRows(built.plan.scenarios[i]!, facts))
        if (r.storedIndex === null && r.annuity) s.income.annuities.push({ ledgerAcctId: r.ledger!.acctId })
        // A pension with a pending choice (S6's) wasn't in a v7 plan: it's left out.
        else if (r.storedIndex === null && r.choice)
          s.income.annuities.push({ ledgerAcctId: r.ledger!.acctId, included: false })
      for (const r of planStreamRows(built.plan.scenarios[i]!, facts))
        if (r.storedIndex === null && r.stream) s.income.streams.push({ ledgerAcctId: r.ledger!.acctId })
    })
    expect(from7.doc).toEqual(expected)
    expect(yearTables(assemblePlan(from7.doc, facts))).toEqual(yearTables(legacyAssembleV7(v7, facts)))
  }, 30_000)
})

describe('v5 migration with a ledger', () => {
  test('keeps differing balances as overrides, drops matching ones, keeps planned and orphaned accounts', async () => {
    const { built, facts } = await sample('S1')
    const v4 = asV4(asV5(built.plan, facts))
    const accounts = v4.scenarios[0]!.accounts
    const [a, b, c] = accounts as [Obj, Obj, Obj]
    const id = (x: Obj) => x.ledgerAcctId as string
    const ledgerDollars = (x: Obj) => Math.max(0, facts.balances.get(id(x)) ?? 0) / 100
    const name = (x: Obj) => facts.accounts.find((f) => f.id === id(x))!.name
    // Entered, equal to the ledger's; entered, different; and no balanceFrom at all (the old default, entered).
    accounts[0] = { ...a, balanceFrom: 'entered', balance: ledgerDollars(a) }
    accounts[1] = { ...b, balanceFrom: 'entered', balance: 12_345 }
    accounts[2] = { ...c, balanceFrom: undefined, balance: 1_000 }
    accounts.push(
      { type: 'roth_ira', owner: 'person1', id: 'gone', ledgerAcctId: 'acct-gone', balance: 500, return: {} },
      { type: 'taxable', owner: 'joint', id: 'future', label: 'Future brokerage', balance: 777, return: {} },
    )
    const upgraded = upgrade(v4, facts)
    const doc = upgraded.doc
    // The accounts' notes (the student loan's, from v6, says it now comes from its loan account).
    const notes = upgraded.notes.filter((n) => !n.endsWith('which agreed with the plan.'))
    const out = doc.scenarios[0]!.accounts
    expect(out[0]).not.toHaveProperty('override')
    expect(out[0]).not.toHaveProperty('balance')
    expect(out[1]!.override).toEqual({ balance: 12_345 })
    expect(out[1]).not.toHaveProperty('balance')
    expect(out[2]!.override).toEqual({ balance: 1_000 })
    expect(out.find((x) => x.id === 'gone')!.override).toEqual({ balance: 500 })
    expect(out.find((x) => x.id === 'future')).toMatchObject({ balance: 777 })
    expect(out.find((x) => x.id === 'future')).not.toHaveProperty('override')
    expect(out.every((x) => !('balanceFrom' in x))).toBe(true)

    expect(notes).toHaveLength(4)
    expect(notes.find((n) => n.includes(`"${name(b)}"`))).toContain('$12,345, as an override')
    expect(notes.find((n) => n.includes('"gone"'))).toContain('no longer exists')
    expect(notes.find((n) => n.includes('matched'))).toContain(`"${name(a)}"`)

    // The results don't move.
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV4(v4, facts, true)))
  }, 30_000)

  test('stops without the ledger', async () => {
    const { built, facts } = await sample('S1')
    expect(() => upgrade(asV4(asV5(built.plan, facts)))).toThrow(MigrationNeedsLedger)
    expect(() => upgrade(asV5(built.plan, facts))).toThrow(MigrationNeedsLedger)
  })
})

describe('v6 migration: debts and the mortgage from loan accounts', () => {
  test('a mortgage whose rate differs keeps it as an override, with its extra principal; results unchanged', async () => {
    const { built, facts } = await sample('S3')
    const v5 = asV5(built.plan, facts)
    const s = v5.scenarios[0]!
    const m = s.home!.mortgage as Obj
    s.home!.mortgage = { ...m, rate: 0.05, extraMonthly: 100 }
    s.debts.push({ label: 'Family loan', kind: 'personal', balance: 5_000, asOf: '2026-12', rate: 0, payment: 250 })
    const { doc, notes } = upgrade(v5, facts)
    const debts = doc.scenarios[0]!.debts
    const mortgage = debts.find((d) => d.id === 'mortgage')!
    expect(mortgage.ledgerAcctId).toBeDefined()
    expect(mortgage.override).toEqual({ rate: 0.05 })
    expect(mortgage.extraMonthly).toBe(100)
    expect(doc.scenarios[0]!.home).not.toHaveProperty('mortgage')
    expect(debts.find((d) => d.label === 'Family loan')).toMatchObject({ kind: 'personal', balance: 5_000 })
    expect(notes.find((n) => n.includes('"Mortgage"'))).toContain('rate 5% (the account has 4.5%)')
    expect(notes.find((n) => n.includes('Family loan'))).toContain('stays a planned debt')
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV5(v5, facts, true)))
  }, 30_000)

  test('a loan account the plan didn’t model is left out of the scenario, with a note', async () => {
    const { built, facts } = await sample('S3')
    const v5 = asV5(built.plan, facts)
    delete v5.scenarios[0]!.home!.mortgage
    const { doc, notes } = upgrade(v5, facts)
    expect(doc.scenarios[0]!.debts).toEqual([
      expect.objectContaining({ ledgerAcctId: expect.any(String), included: false }),
    ])
    expect(notes.join('\n')).toContain("wasn't in the plan, so it's left out of this scenario")
    expect(assemblePlan(doc, facts).scenarios[0]!.home!.mortgage).toBeUndefined()
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV5(v5, facts, true)))
  }, 30_000)

  test('a debt without a link is matched by kind and balance; its differing balance month is an override', async () => {
    const { built, facts } = await sample('S2')
    const v5 = asV5(built.plan, facts)
    const car = v5.scenarios[0]!.debts[0]!
    delete car.ledgerAcctId
    car.asOf = '2026-11'
    car.balance = Number(car.balance) + 410
    const { doc } = upgrade(v5, facts)
    const linked = doc.scenarios[0]!.debts[0]!
    expect(linked.ledgerAcctId).toBeDefined()
    expect(linked.override).toEqual({ balance: car.balance as number, asOf: '2026-11' })
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV5(v5, facts, true)))
  }, 30_000)
})

describe('v7 migration: the home from its account', () => {
  test('a differing value and cost become overrides; results unchanged', async () => {
    const { built, facts } = await sample('S3')
    const v6 = asV6(built.plan, facts)
    const home = v6.scenarios[0]!.home!
    const ledgerValue = Number(home.value)
    home.value = 250_000
    home.costs = { ...(home.costs as Obj), propertyTax: 1_000 }
    const { doc, notes } = upgrade(v6, facts)
    const h = doc.scenarios[0]!.home!
    expect(h.ledgerAcctId).toBe(built.accounts.get('home'))
    expect(h.value).toBeUndefined()
    expect(h.override).toEqual({ value: 250_000, costs: { propertyTax: 1_000 } })
    const note = notes.find((n) => n.includes('the home now comes from its account'))!
    expect(note).toContain(`value $250,000 (the account has $${ledgerValue.toLocaleString('en-US')}`)
    expect(note).toContain('property tax $1,000 a year (the budget has')
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV6(v6, facts)))
  }, 30_000)

  test('without a home account the home stays planned; without a home, a ledger home gets a note', async () => {
    const s1 = await sample('S1')
    const v6 = asV6(s1.built.plan, s1.facts)
    v6.scenarios[0]!.home = { value: 300_000, basis: 200_000 }
    const planned = upgrade(v6, s1.facts).doc.scenarios[0]!.home!
    expect(planned).toMatchObject({ value: 300_000, basis: 200_000 })
    expect(planned.ledgerAcctId).toBeUndefined()

    const s3 = await sample('S3')
    const none = asV6(s3.built.plan, s3.facts)
    delete none.scenarios[0]!.home
    const { doc, notes } = upgrade(none, s3.facts)
    expect(doc.scenarios[0]!.home).toBeUndefined()
    expect(notes.join('\n')).toContain('has no home, though the ledger has "Home"')
  }, 30_000)
})

/** Year rows without the per-goal entries, which new goals add (convert.test.ts does the same). */
const noGoals = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(noGoals)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.entries(x)
            .filter(([k]) => k !== 'goals')
            .map(([k, v]) => [k, noGoals(v)]),
        )
      : x

describe('v10 migration: goals and the budget', () => {
  const roof = { label: 'New roof', annual: 15_000, start: '2029-05', oneTime: true, indexing: 'inflation' }
  const trip = { label: 'Big trip', annual: 8_000, start: '2031-07', oneTime: true, indexing: 'inflation' }
  const asV9 = (plan: PlanDocument, edit: (s: Raw['scenarios'][number]) => void): Raw => {
    const raw = structuredClone(plan) as unknown as Raw
    raw.schemaVersion = 9
    for (const s of raw.scenarios) {
      s.expensesFrom = 'budget'
      edit(s)
    }
    return raw
  }

  test('a one-time cost becomes a goal paid when it falls due; results unchanged', async () => {
    const { built, facts } = await sample('S3')
    const v9 = asV9(built.plan, (s) => {
      delete s.expensesFrom
      s.expenses = {
        items: [{ label: 'Living', annual: 40_000, start: '2027-01', perPerson: true }, roof],
        discretionary: [{ label: 'Fun', annual: 6_000, start: '2027-01' }, trip],
      }
    })
    const { doc, notes } = upgrade(v9, facts)
    const sc = doc.scenarios[0]!
    // Since v11 (P15.10) the entered lines that remain are a group's own amount (Living, a need scaled for a survivor
    // like the group) or a spending change (Fun, which isn't).
    expect(sc.expenses.override).toMatchObject({ essential: 40_000, discretionary: 0 })
    expect(sc.spendingChanges).toEqual([
      { label: 'Fun', group: 'discretionary', annual: 6_000, start: '2027-01', perPerson: false, included: true },
    ])
    const added = sc.goals.slice(built.plan.scenarios[0]!.goals.length)
    expect(added.map((g) => [g.name, g.kind, g.importance, g.included])).toEqual([
      ['New roof', 'home-project', 'must', true],
      ['Big trip', 'major-purchase', 'nice', true],
    ])
    expect(
      notes.some((n) => n.includes('one-time costs are goals now: New roof, Big trip. Results don’t change.')),
    ).toBe(true)
    expect(noGoals(yearTables(assemblePlan(doc, facts)))).toEqual(noGoals(yearTables(legacyAssembleV9(v9, facts))))
  }, 30_000)

  test('with spending from the budget, a one-time cost becomes a goal out of the plan, as it was', async () => {
    const { built, facts } = await sample('S3')
    const v9 = asV9(built.plan, (s) => {
      s.expenses = { items: [roof], discretionary: [] }
    })
    const { doc, notes } = upgrade(v9, facts)
    const added = doc.scenarios[0]!.goals.slice(built.plan.scenarios[0]!.goals.length)
    expect(added.map((g) => [g.name, g.included])).toEqual([['New roof', false]])
    expect(notes.some((n) => n.includes('They’re out of the plan'))).toBe(true)
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV9(v9, facts)))
  }, 30_000)

  test('a goal whose saving equals the budget’s line into its account saves from the budget; one that differs keeps its own', async () => {
    // Year 1's budget saves $400 a month into Savings.
    const { built, facts } = await sample('S3', (b) => {
      const year = Number(b.plan.household.baseDate.slice(0, 4))
      const bdgtId = (b.commands as unknown as { method: string; input: { id: string; year: number } }[]).find(
        (c) => c.method === 'createBudget' && c.input.year === year,
      )!.input.id
      return [
        {
          entity: 'budgetLines',
          method: 'createBudgetLine',
          input: {
            id: genBdlnId(),
            bdgtId,
            acctId: b.accounts.get('savings'),
            description: 'To savings',
            pattern: {
              kind: 'recurring',
              amount: 40_000,
              frequency: { unit: 'month', every: 1, day: 5 },
              anchor: `${year}-01-05`,
            },
          },
        },
      ]
    })
    const goal = (id: string, monthly: number) => ({
      id,
      kind: 'major-purchase',
      name: id,
      amount: 30_000,
      date: '2031-06',
      funding: ['savings'],
      contribution: { plan: 'fixed', amount: monthly, period: 'month' },
    })
    const one = asV9(built.plan, (s) => {
      s.goals = [goal('Car', 400)]
    })
    const a = upgrade(one, facts)
    expect(a.doc.scenarios[0]!.goals[0]!.contribution).toEqual({ plan: 'budget', period: 'month' })
    expect(yearTables(assemblePlan(a.doc, facts))).toEqual(yearTables(legacyAssembleV9(one, facts)))
    const two = asV9(built.plan, (s) => {
      s.goals = [goal('Car', 300)]
    })
    const b = upgrade(two, facts)
    expect(b.doc.scenarios[0]!.goals[0]!.contribution).toMatchObject({ plan: 'fixed', amount: 300 })
    expect(b.notes.some((n) => n.includes('goal "Car": the') && n.includes('$4,800 a year into its account'))).toBe(
      true,
    )
  }, 30_000)
})

describe('v11 migration: one spending model', () => {
  const asV10 = (plan: PlanDocument, edit: (s: Raw['scenarios'][number]) => void): Raw => {
    const raw = structuredClone(plan) as unknown as Raw
    raw.schemaVersion = 10
    for (const s of raw.scenarios) {
      s.expensesFrom = 'budget'
      edit(s)
    }
    return raw
  }
  const line = (label: string, annual: number, more: Obj = {}) => ({ label, annual, start: '2020-01', ...more })

  test('entered spending is kept exactly: group amounts, changes, and the home’s and rental’s entered costs', async () => {
    // S5 has a home and a rental condo whose costs and rent the budget has.
    const { built, facts } = await sample('S5')
    const v10 = asV10(built.plan, (s) => {
      delete s.expensesFrom
      s.home = { ...s.home, costs: { propertyTax: 1_234, insurance: 900, maintenance: 4_000 } }
      s.expenses = {
        items: [
          line('Living', 50_000, { perPerson: true }),
          line('Childcare', 12_000, { start: '2027-01', end: '2032-12', perPerson: true }),
          line('Car payment', 4_800, { indexing: 'none' }),
          line('Church', 3_000, { deductible: 'charity' }),
          line('Old plan', 9_999, { included: false }),
        ],
        discretionary: [
          line('Fun', 8_000, { perPerson: true }),
          line('Travel', 10_000, { start: '2035-01', perPerson: true }),
        ],
      }
    })
    const { doc, notes } = upgrade(v10, facts)
    const sc = doc.scenarios[0]!
    expect(sc.expenses.override).toMatchObject({ essential: 50_000, discretionary: 8_000, housing: 0 })
    expect(sc.spendingChanges!.map((c) => [c.label, c.group, c.included])).toEqual([
      ['Childcare', 'essential', true],
      ['Car payment', 'essential', true],
      ['Church', 'essential', true],
      ['Old plan', 'essential', false],
      ['Travel', 'discretionary', true],
    ])
    expect(sc.spendingChanges![1]).toMatchObject({ indexing: 'none', perPerson: false })
    expect(sc.spendingChanges![2]).toMatchObject({ deductible: 'charity' })
    // The home's entered costs and the rental's (none, then) are overrides of the budget's.
    expect(sc.home!.override?.costs).toMatchObject({ propertyTax: 1_234, insurance: 900, maintenance: 4_000 })
    expect(sc.realEstate[0]!.override).toMatchObject({ propertyTax: 0, otherCosts: 0, rent: 0 })
    const all = notes.join('\n')
    expect(all).toMatch(/Needs \$50,000 \(the budget has \$[\d,.]+\)/)
    expect(all).toContain('and 5 entered lines with their own dates or settings as spending changes')
    expect(all).toContain("the home's property tax $1,234 a year")
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV10(v10, facts)))
  }, 30_000)

  test('spending from the budget stays the budget’s; unused entered lines become changes, turned off', async () => {
    const { built, facts } = await sample('S5')
    const v10 = asV10(built.plan, (s) => {
      s.expenses = { items: [line('Living', 50_000)], discretionary: [] }
    })
    const { doc, notes } = upgrade(v10, facts)
    const sc = doc.scenarios[0]!
    expect(sc.expenses.override).toBeUndefined()
    expect(sc.spendingChanges).toEqual([
      { label: 'Living', group: 'essential', annual: 50_000, start: '2020-01', perPerson: false, included: false },
    ])
    expect(notes.some((n) => n.includes('Its 1 entered expense line wasn’t used'))).toBe(true)
    expect(yearTables(assemblePlan(doc, facts))).toEqual(yearTables(legacyAssembleV10(v10, facts)))
  }, 30_000)
})
