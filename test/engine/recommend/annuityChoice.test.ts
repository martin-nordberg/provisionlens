import { describe, expect, test } from 'bun:test'
import { planAnnuityRows } from '@/engine/model/incomeFromLedger.ts'
import type { LedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { prepare } from '@/engine/model/prepare.ts'
import type { CandidateMetrics } from '@/engine/recommend/metrics.ts'
import { explainOption, optionLabel, recommendOption, withOption } from '@/engine/recommend/pension.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { attrsChoosing, pensionChoiceSchema } from '@/ledger/pensions/choice.ts'
import { validateRoles } from '@/ledger/roles/validate.ts'
import { Account, type EngineHousehold, PensionChoice, type PensionChoiceT } from '@/schema/model.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'

// P17.4, FR-RET-12: an annuity paid for by an account, with the decision still open: keep the account invested, or
// annuitize it on one of the quotes. The Console runs each option as a variant on the same paths, as it does a
// pension's options (P15.12), and Explain gives the age each quote's payments pay back the amount used.

const file = await (async () => {
  const r = parseHouseholdYaml(await Bun.file(new URL('../../fixtures/full.yaml', import.meta.url)).text())
  if (!r.ok) throw new Error('fixture')
  return r.value
})()

const DA = Account.parse({
  type: 'deferred_annuity',
  id: 'fidelity',
  owner: 'person1',
  label: 'Fidelity annuity',
  balance: 200_000,
  basis: 120_000,
  return: { mean: 0, sd: 0 },
})

const choice: PensionChoiceT = PensionChoice.parse({
  label: 'Income annuity',
  owner: 'person1',
  options: [
    { kind: 'keep' },
    { kind: 'annuity', monthly: 1_000, start: '2030-01', survivorPercent: 0, quotePremium: 200_000 },
    { kind: 'annuity', monthly: 900, start: '2030-01', survivorPercent: 1, quotePremium: 200_000 },
  ],
  fundedBy: 'fidelity',
  exclusionRatio: 0.5,
})

function household(): EngineHousehold {
  const f: EngineHousehold = structuredClone(file)
  const s = f.scenarios[0]!
  s.accounts.push(DA)
  s.income.annuities = []
  s.income.choices = [choice]
  return f
}

function run(option: number) {
  const f = withOption(household(), household().scenarios[0]!.id, 0, option)
  const p = prepare(f, f.scenarios[0]!.id)
  const rows = runDeterministic(p, p.people[0].age.fraMonth, true).rows!
  const at = p.accounts.findIndex((a) => a.label === 'Fidelity annuity')
  return { prep: p, row: (y: number) => rows.find((r) => r.year === y)!, at }
}

describe('an annuity decision', () => {
  test('keep leaves the account invested; a quote annuitizes it in the first payment’s year', () => {
    const keep = run(0)
    expect(keep.prep.annuities).toHaveLength(0)
    expect(keep.row(2030).endBalances[keep.at]).toBeGreaterThan(0)
    const single = run(1)
    expect(single.prep.annuities[0]).toMatchObject({ qualified: false })
    expect(single.prep.annuities[0]!.funding).toBeDefined()
    expect(single.row(2029).endBalances[single.at]).toBeGreaterThan(0)
    expect(single.row(2030).endBalances[single.at]).toBe(0)
    expect(single.row(2030).annuitized?.[0]).toMatchObject({ amount: 200_000, monthly: 1_000 })
    // The joint option on the same quote pays less each month.
    expect(run(2).row(2030).annuitized?.[0]).toMatchObject({ monthly: 900 })
  })

  test('Explain says when each quote pays back the amount used, and what keeping means', () => {
    const m = (successProb: number, p50: number) => ({ successProb, terminal: { p50 } }) as unknown as CandidateMetrics
    const rec = recommendOption([m(0.92, 1.1e6), m(0.94, 1.2e6), m(0.94, 1.15e6)], {
      successFloor: 0.85,
      bequestFloor: 0,
    } as never)!
    expect(rec.best).toBe(1)
    const lines = explainOption(rec, choice, {
      name: optionLabel,
      money: (x) => `$${Math.round(x).toLocaleString('en-US')}`,
      when: (mm) => String(mm),
      until: 2030 * 12 + 600,
      owner: 'Chris',
      amountUsed: 200_000,
    })
    expect(lines).toContain('Keep the account: $1,100,000 (−$100,000), success 92%.')
    // 200,000 / 1,000 = 200 payments: the 200th is 199 months after the first.
    expect(lines).toContain(`Single life pays back the $200,000 it uses, before inflation, by ${2030 * 12 + 199}.`)
    expect(lines.some((l) => l.startsWith('Joint and 100% survivor pays back the $200,000'))).toBe(true)
    const keepRec = recommendOption([m(0.95, 1.3e6), m(0.94, 1.2e6), m(0.94, 1.15e6)], {
      successFloor: 0.85,
      bequestFloor: 0,
    } as never)!
    const keepLines = explainOption(keepRec, choice, {
      name: optionLabel,
      money: String,
      when: String,
      until: 2030 * 12 + 600,
      owner: 'Chris',
    })
    expect(keepLines.some((l) => l.startsWith('Keeping the account leaves it invested'))).toBe(true)
  })
})

describe('the choice in the ledger', () => {
  const attrs = {
    owner: 'person1',
    fundedBy: 'fid',
    nonQualified: true,
    exclusionRatio: 0.4,
    choice: {
      options: [
        { kind: 'keep' },
        { kind: 'annuity', monthly: 100_000, startDate: '2030-01-01', survivorPercent: 0, quotePremium: 20_000_000 },
      ],
    },
  }

  test('one keep option at most', () => {
    expect(pensionChoiceSchema.safeParse(attrs.choice).success).toBe(true)
    expect(pensionChoiceSchema.safeParse({ options: [{ kind: 'keep' }, { kind: 'keep' }] }).success).toBe(false)
  })

  test('choosing a quote writes its payout and premium; choosing keep marks the choice and writes no payout', () => {
    expect(attrsChoosing(attrs, 1)).toEqual({
      owner: 'person1',
      fundedBy: 'fid',
      nonQualified: true,
      exclusionRatio: 0.4,
      monthly: 100_000,
      startDate: '2030-01-01',
      survivorPercent: 0,
      quotePremium: 20_000_000,
    })
    const kept = attrsChoosing({ ...attrs, monthly: 1, quotePremium: 5 }, 0)
    expect(kept.monthly).toBeUndefined()
    expect(kept.quotePremium).toBeUndefined()
    expect((kept.choice as { chosen: number }).chosen).toBe(0)
  })

  test('a pending choice is in the plan with its link; keep chosen is no annuity and nothing missing', () => {
    const facts = (roleAttrs: object) =>
      ({
        accounts: [
          { id: 'fid', name: 'Fidelity', role: 'deferred-annuity', roleAttrs: { owner: 'person1' }, acctType: 'ASSET' },
          { id: 'spia', name: 'Income annuity', role: 'annuity', roleAttrs, acctType: 'INCOME' },
        ],
        lastYear: { from: '2026-01-01', to: '2026-12-31', totals: new Map() },
      }) as unknown as Pick<LedgerFacts, 'accounts' | 'lastYear'>
    const scenario = { income: { annuities: [], streams: [] }, ledgerAccounts: 'all' } as never
    const [pending] = planAnnuityRows(scenario, facts(attrs))
    expect(pending!.choice).toMatchObject({ fundedBy: 'fid', exclusionRatio: 0.4, decided: false })
    expect(pending!.choice!.options.map((o) => o.kind)).toEqual(['keep', 'annuity'])
    const [kept] = planAnnuityRows(scenario, facts({ ...attrs, choice: { ...attrs.choice, chosen: 0 } }))
    expect(kept).toMatchObject({ annuity: null, kept: true, missing: [] })
  })

  test('a choice that doesn’t fit its account is a role-map problem', () => {
    const LUMP = { kind: 'lump-sum', amount: 10_000_000, date: '2030-01-01' }
    const QUOTE = { kind: 'annuity', monthly: 100_000, startDate: '2030-01-01', survivorPercent: 0 }
    const issues = validateRoles([
      { id: 'fid', name: 'Fidelity', acctType: 'ASSET', role: 'deferred-annuity', attrs: { owner: 'person1' } },
      {
        id: 'p',
        name: 'Pension',
        acctType: 'INCOME',
        role: 'pension',
        attrs: { choice: { options: [{ kind: 'keep' }, LUMP] } },
      },
      {
        id: 'a',
        name: 'Annuity',
        acctType: 'INCOME',
        role: 'annuity',
        attrs: { fundedBy: 'fid', exclusionRatio: 0.5, choice: { options: [{ kind: 'keep' }, LUMP] } },
      },
      {
        id: 'b',
        name: 'Unlinked',
        acctType: 'INCOME',
        role: 'annuity',
        attrs: { choice: { options: [{ kind: 'keep' }, QUOTE] } },
      },
    ]).filter((i) => i.attr === 'choice' && /keep an account|not a lump sum|Paid for by/.test(i.message))
    expect(issues.map((i) => i.acctIds[0])).toEqual(['p', 'a', 'b'])
    expect(issues[0]!.message).toContain('can’t keep an account')
    expect(issues[1]!.message).toContain('not a lump sum')
    expect(issues[2]!.message).toContain('Set Paid for by')
  })
})
