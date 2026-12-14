import { describe, expect, test } from 'bun:test'
import { chartCommands } from '@/ledger/charts/applyChart.ts'
import { chartById, charts, withPeopleNames } from '@/ledger/charts/charts.ts'
import { roleCatalog } from '@/ledger/roles/catalog.ts'
import { suggestRoles } from '@/ledger/roles/suggest.ts'
import { validateRoles } from '@/ledger/roles/validate.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// FR-LED-8, FR-ROLE-6: each default chart applies through the store's rules and has no role-map warnings for its
// household shape.

describe.each(charts.map((c) => [c.id, c] as const))('the %s chart', (_id, chart) => {
  test('every category has a default role of its own type, every account a specific role', () => {
    for (const c of chart.categories)
      expect([c.name, roleCatalog[c.defaultRole].acctType]).toEqual([c.name, c.acctType])
    for (const a of chart.accounts) {
      const category = chart.categories.find((c) => c.key === a.category)
      expect([a.name, roleCatalog[a.role].acctType]).toEqual([a.name, category?.acctType ?? 'none'])
    }
  })

  test('applies through the store session and has no role-map warnings or suggestions', async () => {
    const opened = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Test' })
    const session = new LedgerSession(opened.store, opened.origId, () => {})
    for (const cmd of chartCommands(chart)) {
      const entity = cmd.method === 'createAccount' ? 'accounts' : 'accountCategories'
      await session.command(entity, cmd.method, cmd.input)
    }
    const accounts = await opened.store.svcs.accounts.findAccountsAll()
    expect(accounts).toHaveLength(chart.accounts.length + 1) // and Net Worth
    const roleAccounts = accounts.map((a) => ({
      id: a.id,
      name: a.name,
      acctType: a.acctType,
      role: a.role,
      attrs: a.roleAttrs,
    }))
    expect(validateRoles(roleAccounts, chart.household).map((i) => i.message)).toEqual([])
    expect(suggestRoles(roleAccounts.map((a) => ({ ...a, categoryPath: [] })))).toEqual([])
  })
})

test('the charts cover the variants onboarding offers', () => {
  expect(charts.map((c) => c.id)).toEqual(['single', 'family', 'retired', 'self-employed'])
})

test('the adults’ names go into the account names and the links that name them', () => {
  const chart = withPeopleNames(chartById('family'), { person1: 'Pat', person2: 'Sam' })
  const names = chart.accounts.map((a) => a.name)
  expect(names).toContain('Salary (Pat)')
  expect(names).toContain('Salary (Sam)')
  expect(names.some((n) => n.includes('Person 1') || n.includes('Person 2'))).toBe(false)
  // Links still find their accounts, so the chart applies cleanly.
  for (const a of chart.accounts) for (const target of Object.values(a.links ?? {})) expect(names).toContain(target)
  expect(() => chartCommands(chart)).not.toThrow()
})

test('role problems call the adults by name', () => {
  const salary = { id: 'a', name: 'Salary', acctType: 'INCOME', role: 'wages', attrs: { owner: 'person1' } } as never
  const issues = validateRoles([salary], { adults: 2, stateIncomeTax: true, names: { person1: 'Pat', person2: 'Sam' } })
  expect(issues.some((i) => i.message.includes('Pat'))).toBe(true)
  expect(issues.some((i) => i.message.includes('Person 1'))).toBe(false)
})
