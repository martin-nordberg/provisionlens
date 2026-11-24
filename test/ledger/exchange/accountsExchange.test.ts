import { describe, expect, test } from 'bun:test'
import { chartCommands } from '@/ledger/charts/applyChart.ts'
import { chartById } from '@/ledger/charts/charts.ts'
import { type ExchangeLedger, exportAccounts, planAccountsImport } from '@/ledger/exchange/accountsExchange.ts'
import { parseJsonWithLines } from '@/ledger/exchange/jsonLines.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// FR-MIG-3: a chart exported from one file imports into another, all or nothing, with errors by line.

async function ledgerFile() {
  const opened = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Test' })
  const session = new LedgerSession(opened.store, opened.origId, () => {})
  const read = async (): Promise<ExchangeLedger> => ({
    categories: await opened.store.svcs.accountCategories.findAccountCategoriesAll(),
    accounts: await opened.store.svcs.accounts.findAccountsAll(),
    vendors: await opened.store.svcs.vendors.findVendorsAll(),
  })
  return { session, read }
}

/** A file with the family chart, a paycheck template and a vendor. */
async function source() {
  const src = await ledgerFile()
  await src.session.commandBatch(
    chartCommands(chartById('family')).map((c) => ({
      entity: c.method === 'createAccount' ? 'accounts' : 'accountCategories',
      method: c.method,
      input: c.input,
    })),
  )
  const before = await src.read()
  const id = (name: string) => before.accounts.find((a) => a.name === name)!.id
  await src.session.command('accounts', 'patchAccount', {
    id: id('Salary (Person 1)'),
    roleAttrs: {
      owner: 'person1',
      paycheck: {
        gross: 400_000,
        deposit: id('Checking'),
        deductions: [{ acctId: id('Federal income tax'), amount: 50_000 }],
        employer: [],
      },
    },
  })
  await src.session.command('vendors', 'createVendor', {
    id: 'vndrcornergrocer000000000000',
    name: 'Corner Grocer',
    defaultAcctId: id('Groceries'),
    matchPatterns: ['CORNER GROCER'],
  })
  return src
}

/** Accounts by name, with links shown by name too, for comparing two files. */
function shape(l: ExchangeLedger) {
  const name = new Map(l.accounts.map((a) => [a.id as string, a.name]))
  const ctg = new Map(l.categories.map((c) => [c.id as string, c.name]))
  const byName = (v: unknown): unknown =>
    typeof v === 'string'
      ? (name.get(v) ?? v)
      : Array.isArray(v)
        ? v.map(byName)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, byName(x)]))
          : v
  return {
    categories: l.categories.map((c) => [c.name, c.acctType, c.defaultRole]).sort(),
    accounts: l.accounts
      .map((a) => [a.name, ctg.get(a.parentCtgId) ?? 'root', a.role, JSON.stringify(byName(a.roleAttrs)), a.isPrimary])
      .sort(),
    vendors: l.vendors.map((v) => [v.name, name.get(v.defaultAcctId ?? ''), v.matchPatterns]),
  }
}

describe('accounts and vendors export and import', () => {
  test('a chart exported from one file imports into another, links and templates included', async () => {
    const src = await source()
    const text = exportAccounts(await src.read())
    const dst = await ledgerFile()
    const r = planAccountsImport(text, await dst.read())
    if (!r.ok) throw new Error(JSON.stringify(r.errors))
    expect(r.plan.counts).toEqual({ categories: 19, accounts: 47, vendors: 1 })
    await dst.session.commandBatch(r.plan.commands)
    expect(shape(await dst.read())).toEqual(shape(await src.read()))
  })

  test('existing categories with the same name are reused; taken account and vendor names are errors by line', async () => {
    const src = await source()
    const text = exportAccounts(await src.read())
    // Importing into the same file: categories are reused, but every account and the vendor already exist.
    const r = planAccountsImport(text, await src.read())
    expect(r.ok).toBe(false)
    if (r.ok) return
    const lines = text.split('\n')
    expect(r.errors).toHaveLength(48) // 47 accounts and the vendor
    const checking = r.errors.find((e) => e.message.startsWith('account “Checking”'))!
    expect(checking.message).toBe('account “Checking”: there’s already an account or category with that name there.')
    expect(lines[checking.line - 1]).toContain('"name":"Checking"')
    expect(r.errors.at(-1)?.message).toBe('vendor “Corner Grocer”: there’s already a vendor with that name.')
  })

  test('bad items are named by line: unknown roles, roles of the wrong type, missing categories and links', async () => {
    const dst = await ledgerFile()
    const text = `{
  "format": "provisionlens-accounts",
  "version": 1,
  "categories": [
    {"id":"c1","name":"Bank","type":"ASSET","parent":null}
  ],
  "accounts": [
    {"id":"a1","name":"Checking","type":"ASSET","category":"c1","role":"checking"},
    {"id":"a2","name":"Wallet","type":"ASSET","category":"c1","role":"crypto"},
    {"id":"a3","name":"Card","type":"ASSET","category":"c1","role":"credit-card"},
    {"id":"a4","name":"Lost","type":"ASSET","category":"c9","role":"savings"}
  ],
  "vendors": [
    {"name":"Shop","defaultAccount":"a7"}
  ]
}`
    const r = planAccountsImport(text, await dst.read())
    expect(r.ok ? [] : r.errors).toEqual([
      { line: 9, message: 'account “Wallet”: role: “crypto” isn’t a role this version knows.' },
    ])
    const fixed = text.replace('"role":"crypto"', '"role":"savings"')
    const r2 = planAccountsImport(fixed, await dst.read())
    expect(r2.ok ? [] : r2.errors).toEqual([
      { line: 10, message: 'account “Card”: Credit card isn’t a role for asset accounts.' },
      { line: 11, message: 'account “Lost”: its category isn’t in the file.' },
      { line: 14, message: 'vendor “Shop”: its default account isn’t in the file.' },
    ])
  })

  test('syntax errors and other files are refused with a line', async () => {
    const dst = await ledgerFile()
    expect(
      planAccountsImport('{\n  "format": "provisionlens-accounts",\n  "version": 1,\n  oops\n}', await dst.read()),
    ).toEqual({
      ok: false,
      errors: [{ line: 4, message: 'expected a quoted property name.' }],
    })
    expect(planAccountsImport('{"format":"other"}', await dst.read())).toMatchObject({
      ok: false,
      errors: [{ line: 1, message: 'this isn’t an accounts and vendors file from ProvisionLens.' }],
    })
  })
})

describe('JSON with lines', () => {
  test('objects remember their line; strings, escapes and numbers parse as JSON.parse does', () => {
    const text = '{\n "a": [\n  {"x": "q\\"\\u00e9", "n": -1.5e2},\n  {"y": true}\n ]\n}'
    const { value, lineOf } = parseJsonWithLines(text)
    expect(value).toEqual(JSON.parse(text))
    const arr = (value as { a: object[] }).a
    expect(arr.map(lineOf)).toEqual([3, 4])
  })
})
