import { describe, expect, test } from 'bun:test'
import { assemblePlan } from '@/engine/model/assemble.ts'
import {
  annuityAttrs,
  annuityExpected,
  annuityFacts,
  assembleIncome,
  planAnnuityRows,
  planStreamRows,
  streamAttrs,
  streamFacts,
} from '@/engine/model/incomeFromLedger.ts'
import { type FactAccount, type LedgerFacts, loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { roleAttrsSchema } from '@/ledger/roles/attributes.ts'
import type { RoleId } from '@/ledger/roles/catalog.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { AnnuityOverride, PlanScenario, type PlanScenarioT, StreamOverride } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.6 [U4, Q8, FR-RET-7, FR-ROLE-4, FR-ROLE-5, FR-ROLE-11]: pensions, annuities and other income from income
// accounts, each fact overridable in a scenario; and planned income with no account.

type Facts = Pick<LedgerFacts, 'accounts' | 'lastYear'>
const acct = (id: string, name: string, role: RoleId, roleAttrs: Record<string, unknown> = {}): FactAccount =>
  ({ id, name, acctType: 'INCOME', role, roleAttrs: roleAttrsSchema(role).parse(roleAttrs) }) as FactAccount
const factsOf = (accounts: FactAccount[], received: Record<string, number> = {}): Facts => ({
  accounts,
  lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map(Object.entries(received)) },
})
const scenario = (income: { annuities?: unknown[]; streams?: unknown[] }): PlanScenarioT =>
  PlanScenario.parse({ id: 's', name: 'Base', income })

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

  test('left out and planned entries', () => {
    const facts = factsOf([acct('p', 'State pension', 'pension', full)])
    expect(assembleIncome(scenario({ annuities: [{ ledgerAcctId: 'p', included: false }] }), facts).annuities).toEqual(
      [],
    )
    const planned = { label: 'Future pension', owner: 'person1', monthly: 1_000, start: '2040-01' }
    expect(assembleIncome(scenario({ annuities: [planned] }), facts).annuities.map((a) => a.label)).toEqual([
      'Future pension',
      'State pension',
    ])
    // A link to an account that's gone drops out.
    expect(
      planAnnuityRows(scenario({ annuities: [{ ledgerAcctId: 'gone' }] }), facts).map((r) => r.ledger?.acctId),
    ).toEqual(['p'])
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

// Save to the account [P15.6]: a linked row's overrides written back as account attributes. Reading an account's
// facts and writing them back as overrides must give the account's attributes unchanged: cents and dollars, months
// and dates, qualified and nonQualified each convert back [test coverage review 2026-12-16, T5].
describe('overrides saved to the account', () => {
  test('an annuity: every fact round-trips', () => {
    const attrs = {
      owner: 'person2',
      monthly: 123_456,
      startDate: '2031-07-01',
      cola: 0.025,
      survivorPercent: 0.75,
      nonQualified: true,
      exclusionRatio: 0.4,
      basis: 9_876_543,
      fundedBy: 'ira',
      amountUsed: 20_000_000,
      quotePremium: 19_950_000,
    }
    const account = acct('a', 'SPIA', 'annuity', attrs)
    const funder = { id: 'ira', name: 'IRA', acctType: 'ASSET', role: 'traditional-ira', roleAttrs: {} } as FactAccount
    const f = annuityFacts(account, factsOf([account, funder]))!
    expect(f).toMatchObject({
      monthly: 1_234.56,
      start: '2031-07',
      qualified: false,
      basis: 98_765.43,
      amountUsed: 200_000,
    })
    const override = AnnuityOverride.parse({
      owner: f.owner,
      monthly: f.monthly,
      start: f.start,
      colaPercent: f.colaPercent,
      survivorPercent: f.survivorPercent,
      qualified: f.qualified,
      exclusionRatio: f.exclusionRatio,
      basis: f.basis,
      fundedBy: f.fundedBy,
      amountUsed: f.amountUsed,
      quotePremium: f.quotePremium,
    })
    expect(annuityAttrs(override)).toEqual(attrs)
    expect(roleAttrsSchema('annuity').parse(annuityAttrs(override))).toEqual(roleAttrsSchema('annuity').parse(attrs))
  })

  test('only the overridden facts are written; a qualified annuity is nonQualified false', () => {
    expect(annuityAttrs({ monthly: 1_000.1 })).toEqual({ monthly: 100_010 })
    expect(annuityAttrs({ qualified: true })).toEqual({ nonQualified: false })
    expect(annuityAttrs({})).toEqual({})
  })

  test('an income stream: every fact round-trips', () => {
    const attrs = {
      owner: 'joint',
      annual: 1_250_050,
      startDate: '2028-03-01',
      endDate: '2035-12-01',
      indexing: 'none',
    }
    const account = acct('s', 'Royalties', 'other-taxable-income', attrs)
    const f = streamFacts(account, factsOf([account]))!
    expect(f).toMatchObject({ annual: 12_500.5, start: '2028-03', end: '2035-12', tax: 'ordinary' })
    const override = StreamOverride.parse({
      owner: f.owner,
      annual: f.annual,
      start: f.start,
      end: f.end,
      indexing: f.indexing,
    })
    expect(streamAttrs(override)).toEqual(attrs)
    expect(streamAttrs({ annual: 99.99 })).toEqual({ annual: 9_999 })
  })
})

describe('planned income streams (no account)', () => {
  test('its own facts, with defaults for owner, indexing and tax; left out, it’s no stream', () => {
    const rows = planStreamRows(
      scenario({
        streams: [
          { label: 'Consulting', annual: 30_000, start: '2030-01', end: '2034-12' },
          {
            label: 'Gift from parents',
            annual: 5_000,
            start: '2027-01',
            owner: 'person2',
            tax: 'tax_free',
            indexing: 'none',
          },
          { label: 'Left out', annual: 1_000, start: '2027-01', included: false },
        ],
      }),
      factsOf([]),
    )
    expect(rows.map((r) => r.stream)).toEqual([
      {
        label: 'Consulting',
        owner: 'joint',
        annual: 30_000,
        start: '2030-01',
        end: '2034-12',
        indexing: 'inflation',
        tax: 'ordinary',
        included: true,
      },
      {
        label: 'Gift from parents',
        owner: 'person2',
        annual: 5_000,
        start: '2027-01',
        indexing: 'none',
        tax: 'tax_free',
        included: true,
      },
      null,
    ])
    expect(rows.map((r) => [r.storedIndex, r.included, r.overridden, r.missing])).toEqual([
      [0, true, [], []],
      [1, true, [], []],
      [2, false, [], []],
    ])
    expect(
      assembleIncome(scenario({ streams: [{ label: 'C', annual: 1, start: '2030-01' }] }), factsOf([])).streams,
    ).toHaveLength(1)
  })
})
