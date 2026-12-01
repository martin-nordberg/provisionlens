import { describe, expect, test } from 'bun:test'
import { prepare } from '@/engine/model/prepare.ts'
import { runDeterministic } from '@/engine/sim/deterministic.ts'
import { buildPlanImport, expenseRole, planAccountRole, suggestMatches } from '@/schema/planImport.ts'
import { parseHouseholdYaml, serializeHouseholdYaml } from '@/schema/yamlio.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'
import { readPlan, writePlan } from '@/store/plan/planDocument.ts'

// FR-MIG-2, FR-STO-9, NFR-TEST-8: importing a household YAML into the .plens file's plan.

const load = async (name: string) => {
  const r = parseHouseholdYaml(await Bun.file(new URL(`../fixtures/${name}`, import.meta.url)).text())
  if (!r.ok) throw new Error(JSON.stringify(r.errors))
  return r.value
}

async function ledgerFile() {
  const f = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Test' })
  const session = new LedgerSession(f.store, f.origId, () => {})
  // An existing Roth IRA for Person 1, which the import should use.
  await session.commandBatch([
    {
      entity: 'accountCategories',
      method: 'createAccountCategory',
      input: {
        id: 'actgretirement00000000000000',
        parentCtgId: 'actgassets000000000000000000',
        acctType: 'ASSET',
        name: 'Retirement',
      },
    },
    {
      entity: 'accounts',
      method: 'createAccount',
      input: {
        id: 'acctroth000000000000000000000'.slice(0, 28),
        parentCtgId: 'actgretirement00000000000000',
        acctType: 'ASSET',
        name: 'Pat Roth',
        role: 'roth-ira',
        roleAttrs: { owner: 'person1' },
      },
    },
  ])
  const ledger = async () => ({
    accounts: await f.store.svcs.accounts.findAccountsAll(),
    categories: await f.store.svcs.accountCategories.findAccountCategoriesAll(),
  })
  return { f, session, ledger }
}

describe('household YAML import', () => {
  test('roles for the plan’s accounts and expense lines', () => {
    expect(planAccountRole({ type: 'traditional_401k' } as never)).toBe('traditional-employer-plan')
    expect(planAccountRole({ type: 'inherited_ira', flavor: 'roth' } as never)).toBe('inherited-roth-ira')
    expect(expenseRole({ label: 'Gifts', deductible: 'charity' } as never, false)).toBe('charitable-giving')
    expect(expenseRole({ label: 'Travel' } as never, true)).toBe('discretionary')
    expect(expenseRole({ label: 'Roof + kitchen' } as never, false)).toBe('home-maintenance')
  })

  test('accounts are matched or created with roles, and the results are unchanged', async () => {
    const yaml = await load('full.yaml')
    const { f, session, ledger } = await ledgerFile()
    const before = await ledger()
    const choices = suggestMatches(yaml, 0, before)
    // The Roth IRA owned by Person 1 is matched; the rest are created.
    expect(choices[0]).toBe(before.accounts.find((a) => a.name === 'Pat Roth')!.id)
    expect(choices.slice(1).every((c) => c === null)).toBe(true)
    const imp = buildPlanImport(yaml, before, choices)
    await session.commandBatch(imp.commands)
    const after = await ledger()
    const ids = new Set(after.accounts.map((a) => a.id as string))
    const s = imp.plan.scenarios[0]!
    expect(s.accounts.every((a) => a.ledgerAcctId && ids.has(a.ledgerAcctId))).toBe(true)
    expect(
      [...s.expenses.items, ...s.expenses.discretionary].every((e) => e.ledgerAcctId && ids.has(e.ledgerAcctId)),
    ).toBe(true)
    const trad = after.accounts.find((a) => a.id === s.accounts[1]!.ledgerAcctId)!
    expect([trad.role, trad.roleAttrs]).toEqual(['traditional-ira', { owner: 'person1' }])
    expect(imp.created.categories).toBe(2) // Imported plan, for assets and for expenses

    // The one-time expense comes in as a goal [FR-GOAL-40].
    expect(s.goals.map((g) => g.name)).toEqual(['Roof + kitchen'])
    expect(s.expenses.items.some((e) => e.oneTime)).toBe(false)

    // Golden results unchanged: the imported plan runs exactly like the YAML file (besides the goal's own outcomes).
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
    const a = prepare(yaml)
    const b = prepare(imp.plan)
    for (const claim of [a.candidates[0]!, a.people[0].age.fraMonth, a.candidates.at(-1)!]) {
      expect(noGoals(runDeterministic(b, claim))).toEqual(noGoals(runDeterministic(a, claim)))
    }

    // It stores in the file, and exports back to YAML.
    await writePlan(f.store.actionLog.driver, f.codec, imp.plan)
    const stored = (await readPlan(f.store.actionLog.driver, f.codec))!.doc
    expect(stored).toEqual(imp.plan)
    const yamlOut = serializeHouseholdYaml(stored)
    const again = parseHouseholdYaml(yamlOut)
    expect(again.ok && again.value).toEqual(stored)
  })
})
