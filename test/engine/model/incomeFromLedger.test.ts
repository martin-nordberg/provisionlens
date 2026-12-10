import { describe, expect, test } from 'bun:test'
import { assemblePlan } from '@/engine/model/assemble.ts'
import {
  annuityAttrs,
  annuityExpected,
  assembleIncome,
  planAnnuityRows,
  planStreamRows,
  streamAttrs,
} from '@/engine/model/incomeFromLedger.ts'
import { type FactAccount, type LedgerFacts, loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { roleAttrsSchema } from '@/ledger/roles/attributes.ts'
import type { RoleId } from '@/ledger/roles/catalog.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { migrate } from '@/schema/migrations.ts'
import { type PlanAnnuityT, PlanScenario, type PlanScenarioT, type PlanStreamT } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.6 [U4, Q8, FR-RET-7, FR-ROLE-4, FR-ROLE-5, FR-ROLE-11]: pensions, annuities and other income from income
// accounts, each fact overridable in a scenario; planned income with no account; and the v8 migration, which links
// the plan's income to accounts by owner and label and keeps its figures as overrides.

type Facts = Pick<LedgerFacts, 'accounts' | 'lastYear'>
const acct = (id: string, name: string, role: RoleId, roleAttrs: Record<string, unknown> = {}): FactAccount =>
  ({ id, name, acctType: 'INCOME', role, roleAttrs: roleAttrsSchema(role).parse(roleAttrs) }) as FactAccount
const factsOf = (accounts: FactAccount[], received: Record<string, number> = {}): Facts => ({
  accounts,
  lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map(Object.entries(received)) },
})
const scenario = (income: { annuities?: unknown[]; streams?: unknown[] }, linked = false): PlanScenarioT =>
  PlanScenario.parse({ id: 's', name: 'Base', income, ...(linked ? { ledgerAccounts: 'linked' } : {}) })

describe('S8’s pension, from its account', () => {
  const TODAY = '2026-11-15'
  const def = SAMPLES.find((s) => s.id === 'S8')!
  const built = buildSample(def, TODAY)
  const loaded = (async () => {
    const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
    await new LedgerSession(f.store, f.origId, () => {}).commandBatch(built.commands as never)
    return loadLedgerFacts(f.store.svcs, built.plan.household.baseDate)
  })()

  test('the account’s payout facts make it a plan annuity, and the ledger confirms the amount', async () => {
    const facts = await loaded
    const [row] = planAnnuityRows(built.plan.scenarios[0]!, facts)
    expect(row!.ledger).toMatchObject({ name: 'Pension (June)', owner: 'person2', colaPercent: 0.03 })
    expect(row!.annuity).toMatchObject({ label: 'Pension (June)', owner: 'person2', colaPercent: 0.03 })
    // $3,100 a month, as the plan expects from the first payment with its COLA; the ledger runs to today, so it has
    // eleven of the twelve months before the base date.
    expect(row!.ledger!.received).toBe(11 * 3_100)
    expect(Math.abs(annuityExpected(row!.annuity!, facts.lastYear.from) - 37_200)).toBeLessThan(1)
    expect(assemblePlan(built.plan, facts).scenarios[0]!.income.annuities).toEqual([row!.annuity!])
  })
})

describe('annuities from income accounts', () => {
  const full = { owner: 'person2', monthly: 250_000, startDate: '2031-07-01', cola: 0.02, survivorPercent: 0.5 }

  test('an account with its facts joins; one without them waits, unless the scenario gives them', () => {
    const facts = factsOf([acct('p', 'State pension', 'pension', full), acct('a', 'SPIA', 'annuity')])
    const rows = planAnnuityRows(scenario({}), facts)
    expect(rows[0]!.annuity).toEqual({
      label: 'State pension',
      owner: 'person2',
      monthly: 2_500,
      start: '2031-07',
      colaPercent: 0.02,
      survivorPercent: 0.5,
      qualified: true,
      exclusionRatio: 0,
      included: true,
    })
    expect(rows[1]).toMatchObject({ annuity: null, missing: ['monthly', 'start'], included: true })
    const given = planAnnuityRows(
      scenario({ annuities: [{ ledgerAcctId: 'a', override: { monthly: 900, start: '2027-01' } }] }),
      facts,
    )
    expect(given.find((r) => r.ledger?.acctId === 'a')!.annuity).toMatchObject({ monthly: 900, start: '2027-01' })
    expect(given.find((r) => r.ledger?.acctId === 'a')!.overridden).toEqual(['monthly', 'start'])
  })

  test('a non-qualified annuity takes its exclusion ratio and basis from the account (IRS Pub. 939)', () => {
    const facts = factsOf([
      acct('a', 'SPIA', 'annuity', { ...full, nonQualified: true, exclusionRatio: 0.6, basis: 10_000_000 }),
    ])
    expect(planAnnuityRows(scenario({}), facts)[0]!.annuity).toMatchObject({
      qualified: false,
      exclusionRatio: 0.6,
      basis: 100_000,
    })
  })

  test('left out, linked-only and planned entries', () => {
    const facts = factsOf([acct('p', 'State pension', 'pension', full)])
    expect(assembleIncome(scenario({ annuities: [{ ledgerAcctId: 'p', included: false }] }), facts).annuities).toEqual(
      [],
    )
    expect(assembleIncome(scenario({}, true), facts).annuities).toEqual([])
    const planned = { label: 'Future pension', owner: 'person1', monthly: 1_000, start: '2040-01' }
    expect(assembleIncome(scenario({ annuities: [planned] }), facts).annuities.map((a) => a.label)).toEqual([
      'Future pension',
      'State pension',
    ])
    // A link to an account that's gone drops out.
    expect(planAnnuityRows(scenario({ annuities: [{ ledgerAcctId: 'gone' }] }, true), facts)).toEqual([])
  })

  test('the plan expects payments from the first one, with the COLA each year after it', () => {
    const a = { monthly: 1_000, start: '2025-07', colaPercent: 0.1 }
    // 2026: six months at $1,000 (Jan–Jun, the first year), six at $1,100.
    expect(annuityExpected(a, '2026-01-01')).toBe(12_600)
    expect(annuityExpected({ ...a, start: '2026-10' }, '2026-01-01')).toBe(3_000)
    expect(annuityExpected({ ...a, start: '2027-10' }, '2026-01-01')).toBe(0)
  })
})

describe('income streams from income accounts', () => {
  test('an other-income account with a yearly amount is a stream, its tax from the role; one-off income isn’t', () => {
    const facts = factsOf([
      acct('c', 'Consulting', 'other-taxable-income', { owner: 'person1', annual: 2_000_000, startDate: '2027-01-01' }),
      acct('g', 'Trust distributions', 'other-non-taxable-income', { annual: 500_000, startDate: '2026-01-01' }),
      acct('x', 'Jury duty', 'other-taxable-income'),
    ])
    const rows = planStreamRows(scenario({}), facts)
    expect(rows.map((r) => r.stream)).toEqual([
      {
        label: 'Consulting',
        owner: 'person1',
        annual: 20_000,
        start: '2027-01',
        indexing: 'inflation',
        tax: 'ordinary',
        included: true,
      },
      {
        label: 'Trust distributions',
        owner: 'joint',
        annual: 5_000,
        start: '2026-01',
        indexing: 'inflation',
        tax: 'tax_free',
        included: true,
      },
    ])
  })
})

describe('the v8 migration', () => {
  const v7 = (annuities: unknown[], streams: unknown[] = []) => ({
    schemaVersion: 7,
    scenarios: [{ id: 's', name: 'Base', income: { annuities, streams } }],
  })
  const pension = {
    label: 'County pension',
    owner: 'person1',
    monthly: 2_000,
    start: '2030-01',
    colaPercent: 0.02,
    survivorPercent: 0,
    qualified: true,
    exclusionRatio: 0,
    included: true,
  } as const
  const consulting = {
    label: 'Consulting',
    owner: 'person1',
    annual: 15_000,
    start: '2027-01',
    end: '2032-12',
    indexing: 'inflation',
    tax: 'ordinary',
    included: true,
  } as const
  const run = (raw: unknown, facts: Facts) => {
    const notes: string[] = []
    const out = migrate(structuredClone(raw) as never, 7, notes, facts as LedgerFacts) as {
      scenarios: { income: { annuities: PlanAnnuityT[]; streams: PlanStreamT[] } }[]
    }
    return { income: out.scenarios[0]!.income, notes }
  }

  test('links by label, keeps the figures the account lacks as overrides, and the income doesn’t move', () => {
    const facts = factsOf([
      acct('p', 'County Pension', 'pension'),
      // Named differently, but the only person1 account of its tax for the only person1 stream.
      acct('c', 'Consulting income', 'other-taxable-income', { owner: 'person1' }),
      acct('n', 'Gifts', 'other-non-taxable-income', { owner: 'person1' }),
    ])
    const { income, notes } = run(v7([pension], [consulting]), facts)
    expect(income.annuities).toEqual([
      { ledgerAcctId: 'p', override: { monthly: 2_000, start: '2030-01', colaPercent: 0.02 } },
    ])
    expect(income.streams).toEqual([
      { ledgerAcctId: 'c', label: 'Consulting', override: { annual: 15_000, start: '2027-01', end: '2032-12' } },
    ])
    expect(notes[0]).toContain('linking "County pension" to "County Pension", "Consulting" to "Consulting income"')
    const s = scenario(income)
    expect(assembleIncome(s, facts).annuities).toEqual([{ ...pension, label: 'County Pension' }])
    expect(assembleIncome(s, facts).streams).toEqual([consulting])
  })

  test('after Save to the account for each, no override is left and the income is the same', () => {
    const facts = factsOf([
      acct('p', 'County pension', 'pension'),
      acct('c', 'Consulting', 'other-taxable-income', { owner: 'person1' }),
    ])
    const { income } = run(v7([{ ...pension, owner: 'person2' }], [consulting]), facts)
    const before = assembleIncome(scenario(income), facts)
    // What Setup › Other income writes: each override as the role's attribute, valid for the role.
    const saved = factsOf([
      acct('p', 'County pension', 'pension', annuityAttrs(income.annuities[0]!.override!)),
      acct('c', 'Consulting', 'other-taxable-income', {
        owner: 'person1',
        ...streamAttrs(income.streams[0]!.override!),
      }),
    ])
    const cleared = scenario({
      annuities: income.annuities.map(({ override: _, ...e }) => e),
      streams: income.streams.map(({ override: _, ...e }) => e),
    })
    expect(assembleIncome(cleared, saved)).toEqual(before)
  })

  test('unmatched income stays planned; account income the plan didn’t have is left out', () => {
    const facts = factsOf([
      acct('p', 'Union pension', 'pension', { monthly: 100_000, startDate: '2029-01-01' }),
      acct('x', 'Old annuity', 'annuity'), // no facts: it wouldn't join, so nothing to leave out
    ])
    const tax_free = { ...consulting, tax: 'tax_free' } as const
    const { income, notes } = run(v7([pension], [tax_free]), facts)
    const { included: _a, ...plannedPension } = pension
    const { included: _b, ...plannedStream } = tax_free
    expect(income.annuities).toEqual([plannedPension, { ledgerAcctId: 'p', included: false }])
    expect(income.streams).toEqual([plannedStream])
    expect(notes).toEqual([
      'Scenario "Base" leaves out "Union pension", which the plan didn\'t have. Turn it on in Other income to plan with it.',
    ])
    expect(assembleIncome(scenario(income), facts).annuities).toEqual([pension])
  })
})

describe('a pension with a pending choice [P15.12]', () => {
  const choice = {
    options: [
      { kind: 'annuity', monthly: 300_000, startDate: '2028-07-01', survivorPercent: 0 },
      { kind: 'annuity', monthly: 270_000, startDate: '2028-07-01', survivorPercent: 0.5 },
      { kind: 'lump-sum', amount: 45_000_000, date: '2028-07-01' },
    ],
  }
  const pension = (c: unknown) => acct('p', 'Pension (Chris)', 'pension', { owner: 'person1', cola: 0.02, choice: c })

  test('is a choice in the plan, not an annuity, with the options in dollars and the first one picked', () => {
    const facts = factsOf([pension(choice)])
    const [row] = planAnnuityRows(scenario({}), facts)
    expect(row!.annuity).toBeNull()
    expect(row!.missing).toEqual([])
    const income = assembleIncome(scenario({}), facts)
    expect(income.annuities).toEqual([])
    expect(income.choices).toEqual([
      {
        label: 'Pension (Chris)',
        owner: 'person1',
        colaPercent: 0.02,
        options: [
          { kind: 'annuity', monthly: 3_000, start: '2028-07', survivorPercent: 0 },
          { kind: 'annuity', monthly: 2_700, start: '2028-07', survivorPercent: 0.5 },
          { kind: 'lump-sum', amount: 450_000, date: '2028-07' },
        ],
        picked: 0,
        decided: false,
        ledgerAcctId: 'p',
      },
    ])
  })

  test('a chosen lump sum stays in the plan, decided; a scenario can leave the pension out', () => {
    const facts = factsOf([pension({ ...choice, chosen: 2 })])
    expect(assembleIncome(scenario({}), facts).choices[0]).toMatchObject({ picked: 2, decided: true })
    const out = scenario({ annuities: [{ ledgerAcctId: 'p', included: false }] })
    expect(assembleIncome(out, facts).choices).toEqual([])
  })

  test('choosing writes the option to the account: an annuity replaces the choice, a lump sum is marked chosen', async () => {
    const { attrsChoosing } = await import('@/ledger/pensions/choice.ts')
    const attrs = { owner: 'person1', cola: 0.02, choice }
    expect(attrsChoosing(attrs, 1)).toEqual({
      owner: 'person1',
      cola: 0.02,
      monthly: 270_000,
      startDate: '2028-07-01',
      survivorPercent: 0.5,
    })
    expect(roleAttrsSchema('pension').parse(attrsChoosing(attrs, 2))).toEqual({
      owner: 'person1',
      cola: 0.02,
      choice: { ...choice, chosen: 2 },
    })
    const [row] = planAnnuityRows(
      scenario({}),
      factsOf([pension(undefined)].map((a) => ({ ...a, roleAttrs: attrsChoosing(attrs, 1) }))),
    )
    expect(row!.annuity).toMatchObject({ monthly: 2_700, start: '2028-07', survivorPercent: 0.5, colaPercent: 0.02 })
  })

  test('the role refuses a choice with one option or a chosen index out of range', () => {
    expect(() => roleAttrsSchema('pension').parse({ choice: { options: [choice.options[0]] } })).toThrow()
    expect(() => roleAttrsSchema('pension').parse({ choice: { ...choice, chosen: 3 } })).toThrow()
  })
})
