import { expect, type Page } from '@playwright/test'
import { parse } from 'yaml'
import { oneTimeToGoals } from '../../src/engine/goals/convert.ts'
import {
  type EnteredGroup,
  type EnteredLine,
  enteredToSpending,
  lineAsChange,
} from '../../src/schema/enteredSpending.ts'
import type { ExpenseItemT, GoalT } from '../../src/schema/model.ts'
import { setPickers } from './fsaMock.ts'

// Shared steps for the .plens e2e tests.

/** The stored plan's schema version (`CURRENT_SCHEMA_VERSION`), for fixtures written as plan documents. */
export const PLAN_SCHEMA = 11

export const category = {
  id: 'actge2ecategory0000000000001',
  parentCtgId: 'actgassets000000000000000000',
  acctType: 'ASSET',
  name: 'Bank',
}

export async function plensMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** Creates Household.plens; with a password, confirms the recovery key and returns its words. */
export async function createFile(page: Page, password: string | undefined): Promise<string[]> {
  await setPickers(page, { save: 'Household.plens' })
  await plensMenu(page, 'New file…')
  if (password === undefined) {
    await page.getByRole('button', { name: 'Create without encryption…' }).click()
  } else {
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByLabel('Confirm password').fill(password)
  }
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  let words: string[] = []
  if (password !== undefined) {
    // The recovery key is shown once, and can't be dismissed until the user says it's saved [FR-STO-5].
    const list = page.getByTestId('recovery-words')
    await expect(list.locator('li')).toHaveCount(24)
    words = (await list.locator('li').allTextContents()).map((t) => t.replace(/^\d+\.\s*/, '').trim())
    await expect(page.getByRole('button', { name: 'Done' })).toBeDisabled()
    await page.getByLabel('I have saved the recovery key').check()
    await page.getByRole('button', { name: 'Done' }).click()
  }
  await expect(page.getByTestId('status-plens')).toHaveText(
    `Household.plens • Saved${password === undefined ? ' • not encrypted' : ''}`,
  )
  return words
}

/** Opens Household.plens from the File menu, answering the password prompt if `password` is given. */
export async function openFile(page: Page, password?: string): Promise<void> {
  await setPickers(page, { open: 'Household.plens' })
  await plensMenu(page, 'Open file…')
  if (password !== undefined) {
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Open' }).click()
  }
}

/** Runs a store command or query in the page. */
export function store<T>(page: Page, fn: string, ...args: unknown[]): Promise<T> {
  return page.evaluate(
    ([f, a]) => {
      const client = (window as unknown as { provisionlensStore: Record<string, (...x: unknown[]) => unknown> })
        .provisionlensStore
      return client[f as string]!(...(a as unknown[])) as Promise<T>
    },
    [fn, args] as const,
  )
}

/**
 * Opens the app (`/?e2e`, plus `params`) with a new, unencrypted Household.plens whose plan is `yaml`, a fixture
 * plan written as YAML, then goes to the page at `at` (a route). Install the file-system mock first.
 */
/**
 * An engine fixture (schema version 4, no ledger) as a stored plan [P15.2, P15.3, P15.8]: its accounts and debts are
 * planned entries with their facts (accounts lose the unused `balanceFrom`), the home's mortgage is a planned debt of
 * kind `mortgage`, one-time costs are goals and entered spending is each group's own amount, as migration makes them.
 */
function asPlanDocument(doc: Record<string, unknown>): Record<string, unknown> {
  if (doc.schemaVersion !== 4) return withSpending(withGoalsForOneTimeCosts(doc))
  const scenarios = (doc.scenarios as Record<string, unknown>[] | undefined) ?? []
  return withSpending(
    withGoalsForOneTimeCosts({
      ...doc,
      schemaVersion: PLAN_SCHEMA,
      scenarios: scenarios.map((s) => {
        const home = s.home as Record<string, unknown> | undefined
        const { mortgage, ...rest } = home ?? {}
        const debts = (s.debts as Record<string, unknown>[] | undefined) ?? []
        return {
          ...s,
          accounts: ((s.accounts as Record<string, unknown>[] | undefined) ?? []).map(({ balanceFrom: _, ...a }) => a),
          debts: mortgage
            ? [...debts, { id: 'mortgage', label: 'Mortgage', kind: 'mortgage', ...(mortgage as object) }]
            : debts,
          ...(home ? { home: rest } : {}),
        }
      }),
    }),
  )
}

/**
 * Entered expense lists as each planning group's own amount and spending changes, and `expensesFrom` gone, as
 * migration step 10 makes them without a ledger (P15.10). A fixture already in today's shape passes through.
 */
function withSpending(doc: Record<string, unknown>): Record<string, unknown> {
  const year = Number(String((doc.household as Record<string, unknown> | undefined)?.baseDate ?? '').slice(0, 4))
  const scenarios = (doc.scenarios as Record<string, unknown>[] | undefined) ?? []
  return {
    ...doc,
    scenarios: scenarios.map((s) => {
      const { expensesFrom, ...rest } = s
      const { items, discretionary, ...kept } = (s.expenses as Record<string, unknown> | undefined) ?? {}
      const line = (e: Record<string, unknown>): EnteredLine =>
        ({
          indexing: 'inflation',
          oneTime: false,
          perPerson: false,
          included: true,
          ...e,
        }) as EnteredLine
      const lines = [
        ...((items as Record<string, unknown>[] | undefined) ?? []).map((e) => ({ e: line(e), wants: false })),
        ...((discretionary as Record<string, unknown>[] | undefined) ?? []).map((e) => ({ e: line(e), wants: true })),
      ]
      const group = (_: EnteredLine, wants: boolean) => (wants ? 'discretionary' : 'essential') as EnteredGroup
      if (expensesFrom === 'budget') {
        const off = lines.map(({ e, wants }) => lineAsChange(e, group(e, wants), false))
        return { ...rest, expenses: kept, ...(off.length > 0 ? { spendingChanges: off } : {}) }
      }
      const { override, changes } = enteredToSpending(lines, year, group)
      return {
        ...rest,
        expenses: { ...kept, ...(Object.keys(override).length > 0 ? { override } : {}) },
        ...(changes.length > 0 ? { spendingChanges: changes } : {}),
      }
    }),
  }
}

/** One-time expense items as goals, as migration step 9 makes them (P15.8): the stored plan refuses them. */
function withGoalsForOneTimeCosts(doc: Record<string, unknown>): Record<string, unknown> {
  const scenarios = (doc.scenarios as Record<string, unknown>[] | undefined) ?? []
  return {
    ...doc,
    scenarios: scenarios.map((s) => {
      const expenses = (s.expenses as Record<string, unknown> | undefined) ?? {}
      const goals = (s.goals as GoalT[] | undefined) ?? []
      const one = oneTimeToGoals(
        {
          items: (expenses.items as ExpenseItemT[] | undefined) ?? [],
          discretionary: (expenses.discretionary as ExpenseItemT[] | undefined) ?? [],
        },
        new Set(goals.map((g) => g.id)),
        goals.length,
      )
      if (one.converted.length === 0) return s
      return {
        ...s,
        goals: [...goals, ...one.goals],
        expenses: { ...expenses, items: one.items, discretionary: one.discretionary },
      }
    }),
  }
}

export async function openPlan(page: Page, yaml: string, { params = '', at }: { params?: string; at?: string } = {}) {
  // The store worker validates the plan (and fills in defaults) as it stores it.
  const doc = asPlanDocument(parse(yaml) as Record<string, unknown>)
  await page.goto(`/?e2e${params ? `&${params}` : ''}`)
  await createFile(page, undefined)
  await page.evaluate(async (doc) => {
    const w = window as unknown as {
      provisionlensStore: { request(command: string, req: unknown): Promise<unknown> }
      provisionlensLoadPlan(): Promise<boolean>
    }
    await w.provisionlensStore.request('planPut', { doc })
    await w.provisionlensLoadPlan()
  }, doc)
  if (at) await page.evaluate((route) => window.location.assign(`#${route}`), at)
}

/** The plan stored in the open file. */
export async function storedPlan(page: Page): Promise<Record<string, unknown> | null> {
  return page.evaluate(async () => {
    const w = window as unknown as {
      provisionlensStore: { request(command: string, req: unknown): Promise<{ doc: unknown } | null> }
    }
    const stored = await w.provisionlensStore.request('planGet', {})
    return (stored?.doc ?? null) as Record<string, unknown> | null
  })
}
