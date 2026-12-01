import { describe, expect, test } from 'bun:test'
import { makeBudgetLink } from '@/engine/budget/link.ts'
import { planWithBudget } from '@/engine/budget/toPlan.ts'
import { planWithLedger } from '@/engine/model/fromLedger.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { fraKey } from '@/engine/recommend/claims.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { collectWarnings } from '@/engine/warnings/warnings.ts'
import { validateRoles } from '@/ledger/roles/validate.ts'
import { SAMPLES } from '@/samples/definitions.ts'
import { buildSample } from '@/samples/generate.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// P10.1 [FR-HLP-1, FR-PRD-5, NFR-TEST-12, D: OQ-HLP-3, D: OQ-HLP-4, D: OQ-HLP-7]: each sample regenerates identically
// from its seed, opens with no warnings (no role problems, no plan warnings), and has a golden summary.

const TODAY = '2026-11-15'

async function open(id: (typeof SAMPLES)[number]['id']) {
  const def = SAMPLES.find((s) => s.id === id)!
  const built = buildSample(def, TODAY)
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Samples' })
  const session = new LedgerSession(f.store, f.origId, () => {})
  await session.commandBatch(built.commands as never)
  const s = f.store.svcs
  const accounts = await s.accounts.findAccountsAll()
  const categories = await s.accountCategories.findAccountCategoriesAll()
  const budgets = await s.budgets.findBudgetsAll()
  const lines = await s.budgetLines.findBudgetLinesAll()
  const asOf = `${Number(TODAY.slice(0, 4))}-12-31`
  const balances = new Map<string, number>()
  for (const r of await s.transactions.findAccountBalancesAsOf(asOf as never)) {
    const t = accounts.find((a) => a.id === r.acctId)?.acctType
    balances.set(r.acctId as string, (t === 'LIABILITY' ? -1 : 1) * (r.debit - r.credit))
  }
  const snapshot = { accounts, balances, asOf }
  const joined = planWithLedger(built.plan, snapshot)
  const engineFile = planWithBudget(
    joined,
    makeBudgetLink({ file: joined, snapshot, budgets, lines, categories, accounts }),
  )
  return { def, built, accounts, budgets, lines, balances, engineFile }
}

describe.each(SAMPLES.map((s) => s.id))('sample %s', (id) => {
  test('regenerates identically from its seed', () => {
    const def = SAMPLES.find((s) => s.id === id)!
    const a = buildSample(def, TODAY)
    const b = buildSample(def, TODAY)
    expect(JSON.stringify(a.commands)).toBe(JSON.stringify(b.commands))
    expect(a.plan).toEqual(b.plan)
    // "This year" is today's: the history ends today and the budgets are this year's and next year's.
    const later = buildSample(def, '2027-03-01')
    expect(later.plan.household.baseDate).toBe('2028-01')
  })

  test('opens with no warnings, and its plan runs; golden summary', async () => {
    const o = await open(id)
    const issues = validateRoles(
      o.accounts.map((a) => ({
        id: a.id as string,
        name: a.name as string,
        acctType: a.acctType,
        role: a.role as string,
        attrs: (a.roleAttrs ?? {}) as never,
      })),
      { adults: o.def.adults.length as 1 | 2, stateIncomeTax: o.def.state === 'SC' },
    )
    expect(issues.map((i) => i.message)).toEqual([])
    // Nothing overdrawn: checking never ends a month below zero.
    const asserts = o.built.commands.filter((c) => c.entity === 'balanceAssertions')
    expect(asserts.every((c) => (c.input.balance as number) >= 0)).toBe(true)

    const prep = prepare(o.engineFile)
    const run = runDeterministic(prep, fraKey(prep))
    // Plan warnings, besides IRMAA surcharges decades out (an outcome to note, not a problem with the sample's data).
    const warnings = collectWarnings(prep, run.rows!, null, null).filter(
      (w) => w.level === 'warn' && !w.text.startsWith('IRMAA surcharges'),
    )
    expect(warnings.map((w) => w.text)).toEqual([])
    expect(prep.expenses.length).toBeGreaterThan(0)

    const dollars = (cents: number) => Math.round(cents / 100)
    let netWorth = 0
    for (const a of o.accounts) {
      const v = o.balances.get(a.id as string) ?? 0
      if (a.acctType === 'ASSET') netWorth += v
      else if (a.acctType === 'LIABILITY') netWorth -= v
    }
    const summary = {
      id,
      accounts: o.accounts.length,
      transactions: o.built.commands.filter((c) => c.entity === 'transactions').length,
      budgets: o.budgets.map((b) => b.year),
      budgetLines: o.lines.length,
      netWorth: dollars(netWorth),
      people: prep.people.filter((p) => p.present).map((p) => p.name),
      dependents: prep.dependents.length,
      goals: prep.goals.map((g) => g.name),
      baseDate: o.engineFile.household.baseDate,
      success: run.summary.depletedYear === null,
      mustHavesMet: run.summary.goals?.mustHavesMet ?? true,
      estate: Math.round(run.summary.terminalRealAfterTax / 1000) * 1000,
    }
    const file = Bun.file(new URL(`./golden/${id}.json`, import.meta.url))
    const json = `${JSON.stringify(summary, null, 1)}\n`
    if (process.env.UPDATE_GOLDEN || !(await file.exists())) await Bun.write(file, json)
    else expect(json).toBe(await file.text())
  }, 30_000)
})
