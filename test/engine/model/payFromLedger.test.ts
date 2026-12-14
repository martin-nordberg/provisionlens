import { describe, expect, test } from 'bun:test'
import { assemblePlan } from '@/engine/model/assemble.ts'
import { leaveOutUnlisted } from '@/engine/model/leaveOutUnlisted.ts'
import { type FactAccount, type LedgerFacts, loadLedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { assembleWork, matchYearly, payFacts, planWorkView } from '@/engine/model/payFromLedger.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { collectWarnings } from '@/engine/warnings/warnings.ts'
import type { Paycheck } from '@/ledger/paychecks/paycheck.ts'
import { roleAttrsSchema } from '@/ledger/roles/attributes.ts'
import type { RoleId } from '@/ledger/roles/catalog.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { PlanScenario, type PlanScenarioT } from '@/schema/model.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P15.7 [U3, Q6, Q18, Q22, FR-BLD-1, FR-BLD-2, FR-LED-10, FR-SS-2]: salary from the paycheck templates' gross times
// paychecks a year, saving from their lines to retirement and HSA accounts as a share of pay, the Roth share from the
// account's role; the scenario overrides any of them; and the engine holds a growing share at the year's IRS limit.

type Facts = Pick<LedgerFacts, 'accounts' | 'budget'>
const acct = (
  id: string,
  role: RoleId,
  acctType: FactAccount['acctType'],
  roleAttrs: Record<string, unknown> = {},
): FactAccount => ({ id, name: id, acctType, role, roleAttrs: roleAttrsSchema(role).parse(roleAttrs) }) as FactAccount
const template = (p: Partial<Paycheck> & { gross: number }): Paycheck => ({
  deposit: 'chk',
  deductions: [],
  employer: [],
  ...p,
})
const base = [
  acct('chk', 'checking', 'ASSET', { owner: 'joint' }),
  acct('k', 'traditional-employer-plan', 'ASSET', { owner: 'person1', job: 'w' }),
  acct('r', 'roth-employer-plan', 'ASSET', { owner: 'person1', job: 'w' }),
  acct('h', 'hsa', 'ASSET', { owner: 'person1' }),
  acct('b', 'taxable-brokerage', 'ASSET', { owner: 'joint' }),
  acct('fed', 'federal-income-tax', 'EXPENSE'),
  acct('er', 'employer-contributions', 'INCOME', { job: 'w' }),
]
const factsWith = (wages: FactAccount[], budget: Facts['budget'] = null): Facts => ({
  accounts: [...base, ...wages],
  budget,
})
const wages = (id: string, owner: string, paycheck: Paycheck) => acct(id, 'wages', 'INCOME', { owner, paycheck })
const scenario = (work: unknown = {}): PlanScenarioT => PlanScenario.parse({ id: 's', name: 'Base', work })

describe('pay from paycheck templates', () => {
  test('salary is gross times paychecks a year; saving is each line’s share of gross, Roth by role', () => {
    const facts = factsWith([
      wages(
        'w',
        'person1',
        template({
          gross: 400_000,
          frequency: 'biweekly',
          deductions: [
            { acctId: 'k', amount: 24_000 },
            { acctId: 'r', amount: 8_000 },
            { acctId: 'h', amount: 10_000 },
            { acctId: 'b', amount: 5_000 }, // a brokerage isn't saving from pay
            { acctId: 'fed', amount: 50_000 },
          ],
          employer: [{ incomeAcctId: 'er', planAcctId: 'k', amount: 16_000 }],
        }),
      ),
    ])
    const pay = payFacts(facts).person1!
    expect(pay.salary).toBe(4_000 * 26)
    expect(pay.contributions).toEqual([
      { acctId: 'k', name: 'k', percent: 0.06, rothShare: 0, employerYearly: 160 * 26 },
      { acctId: 'r', name: 'r', percent: 0.02, rothShare: 1, employerYearly: 0 },
      { acctId: 'h', name: 'h', percent: 0.025, rothShare: 0, employerYearly: 0 },
    ])
    expect(payFacts(facts).person2).toBeNull()
  })

  test('the account’s contribution rate, when set, is the share; several jobs weigh by yearly pay', () => {
    const k = acct('k', 'traditional-employer-plan', 'ASSET', { owner: 'person1', job: 'w', contributionRate: 0.1 })
    const one = factsWith([
      wages(
        'w',
        'person1',
        template({ gross: 300_000, frequency: 'monthly', deductions: [{ acctId: 'k', amount: 1 }] }),
      ),
    ])
    one.accounts = one.accounts.map((a) => (a.id === 'k' ? k : a))
    expect(payFacts(one).person1!.contributions[0]!.percent).toBe(0.1)
    const two = factsWith([
      wages(
        'w',
        'person1',
        template({ gross: 300_000, frequency: 'monthly', deductions: [{ acctId: 'k', amount: 30_000 }] }),
      ),
      wages('w2', 'person1', template({ gross: 100_000, frequency: 'weekly' })),
    ])
    // $36,000 + $52,000 a year; $3,600 saved: about 4.1% of the whole.
    const p = payFacts(two).person1!
    expect(p.salary).toBe(88_000)
    expect(p.contributions[0]!.percent).toBeCloseTo(3_600 / 88_000, 12)
  })

  test('with no frequency on the template, the budget’s line for the job gives it; with neither, no salary', () => {
    const w = wages('w', 'person1', template({ gross: 250_000 }))
    const line = (pattern: unknown) =>
      ({ year1: { year: 2027, lines: [{ id: 'l', acctId: 'w', pattern }], occurrences: [] } }) as never
    const biweekly = payFacts(
      factsWith([w], line({ kind: 'recurring', amount: 1, frequency: { unit: 'week', every: 2 } })),
    )
    expect(biweekly.person1).toMatchObject({
      salary: 65_000,
      jobs: [{ frequency: 'biweekly', frequencyFromBudget: true }],
    })
    const semi = payFacts(
      factsWith([w], line({ kind: 'recurring', amount: 1, frequency: { unit: 'semimonth', days: [15, 31] } })),
    )
    expect(semi.person1!.salary).toBe(60_000)
    expect(payFacts(factsWith([w])).person1!.salary).toBeUndefined()
  })

  test('the entered match is checked against the paycheck’s employer lines (stacked tiers, as the engine has them)', () => {
    // 100% of the first 3% and 50% of the next 2% on a 6% deferral: 4% of pay.
    expect(
      matchYearly(
        100_000,
        0.06,
        [
          { rate: 1, upTo: 0.03 },
          { rate: 0.5, upTo: 0.02 },
        ],
        0,
      ),
    ).toBe(4_000)
    expect(matchYearly(100_000, 0.02, [{ rate: 1, upTo: 0.03 }], 0.01)).toBe(3_000)
  })
})

describe('the scenario’s work', () => {
  const facts = factsWith([
    wages(
      'w',
      'person1',
      template({ gross: 500_000, frequency: 'semimonthly', deductions: [{ acctId: 'k', amount: 40_000 }] }),
    ),
  ])

  test('from the paychecks unless the scenario sets salary or saving; the match is the scenario’s', () => {
    expect(assembleWork(scenario(), facts).person1).toMatchObject({
      salary: 120_000,
      contributions: [{ account: 'k', percent: 0.08, rothShare: 0, match: [], nonElective: 0 }],
    })
    const s = scenario({
      person1: {
        salary: 130_000,
        contributions: [{ ledgerAcctId: 'k', percent: 0.1, match: [{ rate: 1, upTo: 0.04 }] }],
      },
    })
    const view = planWorkView(s, payFacts(facts), 'person1')
    expect(view).toMatchObject({ salary: 130_000, salaryOverridden: true })
    expect(view.contributions[0]).toMatchObject({ overridden: ['percent'], ledger: { percent: 0.08 } })
    expect(assembleWork(s, facts).person1.contributions).toEqual([
      { account: 'k', percent: 0.1, rothShare: 0, match: [{ rate: 1, upTo: 0.04 }], nonElective: 0 },
    ])
    // A yearly amount replaces the paycheck's share.
    const fixed = scenario({ person1: { contributions: [{ ledgerAcctId: 'k', amount: 6_000 }] } })
    expect(assembleWork(fixed, facts).person1.contributions[0]).toMatchObject({ amount: 6_000 })
    expect(assembleWork(fixed, facts).person1.contributions[0]!.percent).toBeUndefined()
  })

  test('left out, planned saving, and an adult without paychecks', () => {
    const out = scenario({ person1: { contributions: [{ ledgerAcctId: 'k', included: false }] } })
    expect(assembleWork(out, facts).person1.contributions).toEqual([])
    const ira = scenario({ person1: { contributions: [{ account: 'roth', amount: 7_000 }] } })
    expect(assembleWork(ira, facts).person1.contributions.map((c) => c.account)).toEqual(['roth', 'k'])
    expect(assembleWork(scenario({ person2: { salary: 50_000 } }), facts).person2.salary).toBe(50_000)
    expect(assembleWork(scenario(), facts).person2.salary).toBe(0)
  })

  test('the upgrade to schema 13 leaves out a paycheck line the scenario didn’t list [P19.2]', () => {
    const s = scenario()
    const full = {
      asOf: '2026-12-31',
      balances: new Map(),
      lastYear: { from: '', to: '', totals: new Map() },
      ...facts,
    }
    leaveOutUnlisted(s, full as never)
    expect(s.work.person1.contributions.map((c) => [c.ledgerAcctId, c.included])).toEqual([['k', false]])
    expect(assembleWork(s, facts).person1.contributions).toEqual([])
  })
})

describe('the samples', () => {
  const TODAY = '2026-11-15'
  const load = async (id: string) => {
    const def = SAMPLES.find((s) => s.id === id)!
    const built = buildSample(def, TODAY)
    const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
    await new LedgerSession(f.store, f.origId, () => {}).commandBatch(built.commands as never)
    return { def, built, facts: await loadLedgerFacts(f.store.svcs, built.plan.household.baseDate) }
  }

  test.each(SAMPLES.filter((d) => d.adults.some((a) => a.salary)).map((d) => d.id))(
    '%s: pay within cents of its salary, its 401(k) share exact, and its Social Security record unchanged',
    async (id) => {
      const { def, built, facts } = await load(id)
      const file = assemblePlan(built.plan, facts)
      const s = file.scenarios[0]!
      def.adults.forEach((a, i) => {
        if (!a.salary) return
        const w = s.work[i === 0 ? 'person1' : 'person2']
        // Gross per paycheck is in cents, so twenty-four of them can be a few cents off the yearly salary.
        expect(Math.abs(w.salary - a.salary)).toBeLessThan(0.25)
        expect(w.contributions[0]!.percent).toBe(a.contribution ?? 0)
      })
      // The plan as it was entered before P15.7: the definition's salaries exactly.
      const before = structuredClone(file)
      ;(['person1', 'person2'] as const).forEach((k, i) => {
        const a = def.adults[i]
        if (a?.salary) before.scenarios[0]!.work[k].salary = a.salary
      })
      const [p0, p1] = prepare(file, s.id).people
      const [q0, q1] = prepare(before, s.id).people
      for (const [now, then] of [
        [p0, q0],
        [p1, q1],
      ] as const) {
        if (now.ss.kind !== 'not_claiming' || then.ss.kind !== 'not_claiming') continue
        for (let y = 2027; y <= 2075; y++) expect(now.ss.pia.basePia(y)).toBe(then.ss.pia.basePia(y))
      }
    },
    30_000,
  )

  test('a share of pay that outgrows the 402(g) limit stops at it, with the warning (Q22)', async () => {
    const { built, facts } = await load('S1')
    // Alex saves 45% of $52,000 by the 401(k)'s rate: under 2027's limit, but pay grows faster than the limit.
    const accounts = facts.accounts.map((a) =>
      a.role === 'traditional-employer-plan' ? { ...a, roleAttrs: { ...a.roleAttrs, contributionRate: 0.45 } } : a,
    )
    const file = assemblePlan(built.plan, { ...facts, accounts })
    const prep = prepare(file, file.scenarios[0]!.id)
    const rows = runDeterministic(prep, fraKey(prep)).rows!
    const first = rows.findIndex((r) => r.savingWarnings?.length)
    expect(first).toBeGreaterThan(0)
    expect(rows[0]!.savingWarnings).toBeUndefined()
    expect(rows[first]!.savingWarnings![0]).toContain("above this year's limit")
    expect(collectWarnings(prep, rows, null, null).map((w) => w.text)).toContain(
      `Saving from pay reaches the IRS limits in ${rows[first]!.year}: ${rows[first]!.savingWarnings![0]}`,
    )
  })
})
