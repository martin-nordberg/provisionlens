import { genAcctCtgId } from '@/ledger/accountCategories/AcctCtgId.ts'
import { acctCtgRootId } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { genAcctId } from '@/ledger/accounts/AcctId.ts'
import type { ChartOfAccounts } from '@/ledger/charts/charts.ts'
import type { RoleId } from '@/ledger/roles/catalog.ts'

// A chart of accounts as the store commands that create it, in order: categories (parents first), then accounts.
// Link attributes, given by account name in the chart, become account ids; linked accounts come first.

export type ChartCommand =
  | {
      method: 'createAccountCategory'
      input: { id: string; parentCtgId: string; acctType: string; name: string; defaultRole: RoleId }
    }
  | {
      method: 'createAccount'
      input: {
        id: string
        parentCtgId: string
        acctType: string
        name: string
        role: RoleId
        roleAttrs: Record<string, unknown>
        isPrimary: boolean
      }
    }

export function chartCommands(
  chart: ChartOfAccounts,
  ids: { category: () => string; account: () => string } = { category: genAcctCtgId, account: genAcctId },
): ChartCommand[] {
  const ctgIds = new Map(chart.categories.map((c) => [c.key, ids.category()]))
  const acctIds = new Map(chart.accounts.map((a) => [a.name, ids.account()]))
  const commands: ChartCommand[] = []
  const done = new Set<string>()
  // Parents before children, whatever order the chart lists them in.
  const add = (key: string) => {
    if (done.has(key)) return
    const c = chart.categories.find((x) => x.key === key)
    if (!c) throw new Error(`Chart ${chart.id}: no category ${key}`)
    if (c.parent) add(c.parent)
    done.add(key)
    commands.push({
      method: 'createAccountCategory',
      input: {
        id: ctgIds.get(key)!,
        parentCtgId: c.parent ? ctgIds.get(c.parent)! : acctCtgRootId[c.acctType],
        acctType: c.acctType,
        name: c.name,
        defaultRole: c.defaultRole,
      },
    })
  }
  for (const c of chart.categories) add(c.key)
  // Linked accounts before the accounts that link to them.
  const created = new Set<string>()
  const addAccount = (name: string, from: string[] = []) => {
    if (created.has(name)) return
    if (from.includes(name)) throw new Error(`Chart ${chart.id}: links loop through ${name}`)
    const a = chart.accounts.find((x) => x.name === name)
    if (!a) throw new Error(`Chart ${chart.id}: ${from.at(-1)} links to no account ${name}`)
    for (const target of Object.values(a.links ?? {})) addAccount(target, [...from, name])
    created.add(name)
    const category = chart.categories.find((c) => c.key === a.category)
    if (!category) throw new Error(`Chart ${chart.id}: ${a.name} is in no category ${a.category}`)
    const links = Object.fromEntries(
      Object.entries(a.links ?? {}).map(([attr, target]) => [attr, acctIds.get(target)!]),
    )
    commands.push({
      method: 'createAccount',
      input: {
        id: acctIds.get(a.name)!,
        parentCtgId: ctgIds.get(a.category)!,
        acctType: category.acctType,
        name: a.name,
        role: a.role,
        roleAttrs: { ...a.attrs, ...links },
        isPrimary: a.primary ?? false,
      },
    })
  }
  for (const a of chart.accounts) addAccount(a.name)
  return commands
}
