import { z } from 'zod'
import { genAcctCtgId } from '@/ledger/accountCategories/AcctCtgId.ts'
import { acctCtgRootId } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { genAcctId } from '@/ledger/accounts/AcctId.ts'
import { JsonLineError, parseJsonWithLines } from '@/ledger/exchange/jsonLines.ts'
import { attrProblems } from '@/ledger/roles/attributes.ts'
import { isRoleId, type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import { genVndrId } from '@/ledger/vendors/VndrId.ts'

// Accounts and vendors export and import [FR-MIG-3] (Checquery's pending export-import task): the category tree,
// accounts with their roles and role attributes, and vendors with their defaults and import rules, as JSON. This
// is also how a chart of accounts moves between households. Import is all or nothing, with errors by line.
//
// Ids in the file only connect its items (a parent category, an account's category, links in role attributes, a
// vendor's default account); every item gets a new id on import. Categories already in the file being imported
// into, with the same name in the same place, are reused; accounts and vendors whose names are taken are errors.

export const exchangeFormat = 'provisionlens-accounts'

const typeSchema = z.enum(['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'])
const roleSchema = z
  .string()
  .refine(isRoleId, { error: (issue) => `“${String(issue.input)}” isn’t a role this version knows.` })
  .transform((r) => r as RoleId)
const fileCategorySchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(200),
  type: typeSchema,
  /** The parent category's id in the file; null for a top-level category. */
  parent: z.string().min(1).nullable(),
  description: z.string().max(200).default(''),
  defaultRole: roleSchema.optional(),
})
const fileAccountSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(200),
  type: typeSchema,
  category: z.string().min(1),
  role: roleSchema,
  attrs: z.record(z.string(), z.unknown()).default({}),
  description: z.string().max(200).default(''),
  primary: z.boolean().default(false),
})
const fileVendorSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(200).default(''),
  defaultAccount: z.string().min(1).optional(),
  active: z.boolean().default(true),
  matches: z.array(z.string().trim().min(2).max(60)).max(20).optional(),
})

export type FileCategory = z.infer<typeof fileCategorySchema>
export type FileAccount = z.infer<typeof fileAccountSchema>
export type FileVendor = z.infer<typeof fileVendorSchema>

/** What export and import need to know about the ledger. */
export interface ExchangeLedger {
  categories: readonly {
    id: string
    name: string
    acctType: string
    parentCtgId?: string | undefined
    description: string
    defaultRole?: string | undefined
  }[]
  accounts: readonly {
    id: string
    name: string
    acctType: string
    parentCtgId: string
    role: string
    roleAttrs: Readonly<Record<string, unknown>>
    description: string
    isPrimary: boolean
  }[]
  vendors: readonly {
    id: string
    name: string
    description: string
    defaultAcctId?: string | undefined
    isActive: boolean
    matchPatterns?: readonly string[] | undefined
  }[]
}

const rootIds = new Set<string>(Object.values(acctCtgRootId))

/** The ledger's categories, accounts (all but Net Worth) and vendors as the exchange file, one item per line. */
export function exportAccounts(ledger: ExchangeLedger): string {
  const categories: FileCategory[] = ledger.categories.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.acctType as FileCategory['type'],
    parent: c.parentCtgId && !rootIds.has(c.parentCtgId) ? c.parentCtgId : null,
    description: c.description,
    ...(c.defaultRole ? { defaultRole: c.defaultRole as FileCategory['defaultRole'] } : {}),
  }))
  const accounts: FileAccount[] = ledger.accounts
    .filter((a) => a.acctType !== 'EQUITY')
    .map((a) => ({
      id: a.id,
      name: a.name,
      type: a.acctType as FileAccount['type'],
      category: a.parentCtgId,
      role: a.role as FileAccount['role'],
      attrs: { ...a.roleAttrs },
      description: a.description,
      primary: a.isPrimary,
    }))
  const vendors: FileVendor[] = ledger.vendors.map((v) => ({
    name: v.name,
    description: v.description,
    ...(v.defaultAcctId ? { defaultAccount: v.defaultAcctId } : {}),
    active: v.isActive,
    ...(v.matchPatterns?.length ? { matches: [...v.matchPatterns] } : {}),
  }))
  const list = (items: unknown[]) =>
    items.length === 0 ? '[]' : `[\n${items.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]`
  return `{\n  "format": "${exchangeFormat}",\n  "version": 1,\n  "categories": ${list(categories)},\n  "accounts": ${list(accounts)},\n  "vendors": ${list(vendors)}\n}\n`
}

export interface ExchangeCommand {
  entity: 'accountCategories' | 'accounts' | 'vendors'
  method: 'createAccountCategory' | 'createAccount' | 'createVendor'
  input: Record<string, unknown>
}

export interface ImportPlan {
  commands: ExchangeCommand[]
  /** Categories already in the file that the import reuses. */
  reused: number
  counts: { categories: number; accounts: number; vendors: number }
}

export interface LineError {
  line: number
  message: string
}

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0

/** Replaces every string in `value` that is a key of `ids` with its new id (links and paycheck templates). */
function remap(value: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return ids.get(value) ?? value
  if (Array.isArray(value)) return value.map((v) => remap(v, ids))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v, ids)]))
  }
  return value
}

/** Every string in `value` that looks like an account id (links and templates point at accounts). */
function accountRefs(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string' && /^acct[0-9a-z]{24}$/.test(value)) out.push(value)
  else if (Array.isArray(value)) for (const v of value) accountRefs(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) accountRefs(v, out)
  return out
}

/** Checks an exchange file against the ledger it's going into, and plans the creates (nothing is written here). */
export function planAccountsImport(
  text: string,
  ledger: ExchangeLedger,
): { ok: true; plan: ImportPlan } | { ok: false; errors: LineError[] } {
  let parsed: { value: unknown; lineOf: (o: object) => number }
  try {
    parsed = parseJsonWithLines(text)
  } catch (err) {
    if (err instanceof JsonLineError) return { ok: false, errors: [{ line: err.line, message: err.message }] }
    throw err
  }
  const { value, lineOf } = parsed
  const errors: LineError[] = []
  const at = (o: unknown) => (o && typeof o === 'object' ? lineOf(o) : 1)
  const top = value as Record<string, unknown>
  if (!top || typeof top !== 'object' || top.format !== exchangeFormat) {
    return { ok: false, errors: [{ line: 1, message: 'this isn’t an accounts and vendors file from ProvisionLens.' }] }
  }
  if (top.version !== 1)
    return { ok: false, errors: [{ line: 1, message: `version ${String(top.version)} isn’t supported.` }] }
  const arrays = ['categories', 'accounts', 'vendors'] as const
  for (const key of arrays) {
    if (!Array.isArray(top[key])) return { ok: false, errors: [{ line: at(top), message: `“${key}” must be a list.` }] }
  }
  const parse = <T>(schema: z.ZodType<T>, items: unknown[], what: string): { item: T; line: number }[] =>
    items.flatMap((raw) => {
      const r = schema.safeParse(raw)
      if (r.success) return [{ item: r.data, line: at(raw) }]
      const label = (raw as { name?: unknown })?.name
      for (const issue of r.error.issues) {
        const path = issue.path.join('.')
        errors.push({
          line: at(raw),
          message: `${what}${typeof label === 'string' ? ` “${label}”` : ''}: ${path ? `${path}: ` : ''}${issue.message}`,
        })
      }
      return []
    })
  const categories = parse(fileCategorySchema, top.categories as unknown[], 'category')
  const accounts = parse(fileAccountSchema, top.accounts as unknown[], 'account')
  const vendors = parse(fileVendorSchema, top.vendors as unknown[], 'vendor')
  if (errors.length > 0) return { ok: false, errors }

  const commands: ExchangeCommand[] = []
  const ctgIds = new Map<string, string>() // file id → id in the ledger (new or reused)
  const byFileId = new Map(categories.map((c) => [c.item.id, c]))
  let reused = 0
  let newCategories = 0
  const visiting = new Set<string>()
  const resolve = (fileId: string): string | undefined => {
    const done = ctgIds.get(fileId)
    if (done) return done
    const entry = byFileId.get(fileId)
    if (!entry) return undefined
    const { item: c, line } = entry
    if (visiting.has(fileId)) {
      errors.push({ line, message: `category “${c.name}” is inside itself.` })
      return undefined
    }
    visiting.add(fileId)
    let parentId: string | undefined = acctCtgRootId[c.type]
    if (c.parent !== null) {
      const parent = byFileId.get(c.parent)
      if (!parent) {
        errors.push({ line, message: `category “${c.name}”: its parent isn’t in the file.` })
        return undefined
      }
      if (parent.item.type !== c.type) {
        errors.push({ line, message: `category “${c.name}” is ${c.type.toLowerCase()}, but its parent isn’t.` })
        return undefined
      }
      parentId = resolve(c.parent)
      if (!parentId) return undefined
    }
    if (c.defaultRole && roleCatalog[c.defaultRole].acctType !== c.type) {
      errors.push({
        line,
        message: `category “${c.name}”: ${roleCatalog[c.defaultRole].label} isn’t a ${c.type.toLowerCase()} role.`,
      })
    }
    const existing = ledger.categories.find(
      (x) => x.parentCtgId === parentId && x.acctType === c.type && same(x.name, c.name),
    )
    let id: string
    if (existing) {
      id = existing.id
      reused++
    } else {
      id = genAcctCtgId()
      newCategories++
      commands.push({
        entity: 'accountCategories',
        method: 'createAccountCategory',
        input: {
          id,
          parentCtgId: parentId,
          acctType: c.type,
          name: c.name,
          description: c.description,
          ...(c.defaultRole ? { defaultRole: c.defaultRole } : {}),
        },
      })
    }
    ctgIds.set(fileId, id)
    return id
  }
  const seenCtg = new Set<string>()
  for (const { item, line } of categories) {
    if (seenCtg.has(item.id))
      errors.push({ line, message: `category “${item.name}”: the id ${item.id} is used twice.` })
    seenCtg.add(item.id)
    resolve(item.id)
  }

  const acctIds = new Map(accounts.map((a) => [a.item.id, genAcctId()]))
  if (acctIds.size !== accounts.length) errors.push({ line: at(top.accounts), message: 'two accounts share an id.' })
  const names = new Set<string>()
  const accountCommands: ExchangeCommand[] = []
  for (const { item: a, line } of accounts) {
    const where = `account “${a.name}”`
    const parentId = ctgIds.get(a.category)
    const category = byFileId.get(a.category)?.item
    if (!parentId || !category) {
      errors.push({ line, message: `${where}: its category isn’t in the file.` })
      continue
    }
    if (category.type !== a.type)
      errors.push({ line, message: `${where} is ${a.type.toLowerCase()}, but its category isn’t.` })
    const def = roleCatalog[a.role]
    if (def.acctType !== a.type || def.fixed) {
      errors.push({ line, message: `${where}: ${def.label} isn’t a role for ${a.type.toLowerCase()} accounts.` })
    }
    const missing = accountRefs(a.attrs).filter((id) => !acctIds.has(id))
    if (missing.length > 0) errors.push({ line, message: `${where} links to an account that isn’t in the file.` })
    const attrs = remap(a.attrs, acctIds) as Record<string, unknown>
    for (const p of def.acctType === a.type ? attrProblems(a.role, attrs) : []) {
      errors.push({ line, message: `${where}: ${p.message}` })
    }
    const key = `${parentId}/${a.name.toLowerCase()}`
    if (names.has(key)) errors.push({ line, message: `${where} appears twice in the same category.` })
    names.add(key)
    const taken =
      ledger.accounts.some((x) => x.parentCtgId === parentId && same(x.name, a.name)) ||
      ledger.categories.some((x) => x.parentCtgId === parentId && same(x.name, a.name))
    if (taken) errors.push({ line, message: `${where}: there’s already an account or category with that name there.` })
    accountCommands.push({
      entity: 'accounts',
      method: 'createAccount',
      input: {
        id: acctIds.get(a.id),
        parentCtgId: parentId,
        acctType: a.type,
        name: a.name,
        description: a.description,
        isPrimary: a.primary,
        role: a.role,
        roleAttrs: attrs,
      },
    })
  }
  // Linked accounts first, so each link points at an account that exists when it's created.
  const ordered: ExchangeCommand[] = []
  const placed = new Set<string>()
  const place = (cmd: ExchangeCommand, depth = 0) => {
    const id = cmd.input.id as string
    if (placed.has(id) || depth > accountCommands.length) return
    for (const ref of accountRefs(cmd.input.roleAttrs)) {
      const target = accountCommands.find((c) => c.input.id === ref)
      if (target && target !== cmd) place(target, depth + 1)
    }
    if (!placed.has(id)) {
      placed.add(id)
      ordered.push(cmd)
    }
  }
  for (const cmd of accountCommands) place(cmd)
  commands.push(...ordered)

  const vendorNames = new Set<string>()
  for (const { item: v, line } of vendors) {
    const where = `vendor “${v.name}”`
    if (vendorNames.has(v.name.toLowerCase())) errors.push({ line, message: `${where} appears twice.` })
    vendorNames.add(v.name.toLowerCase())
    if (ledger.vendors.some((x) => same(x.name, v.name)))
      errors.push({ line, message: `${where}: there’s already a vendor with that name.` })
    if (v.defaultAccount && !acctIds.has(v.defaultAccount)) {
      errors.push({ line, message: `${where}: its default account isn’t in the file.` })
    }
    commands.push({
      entity: 'vendors',
      method: 'createVendor',
      input: {
        id: genVndrId(),
        name: v.name,
        description: v.description,
        isActive: v.active,
        ...(v.defaultAccount && acctIds.has(v.defaultAccount) ? { defaultAcctId: acctIds.get(v.defaultAccount) } : {}),
        ...(v.matches?.length ? { matchPatterns: v.matches } : {}),
      },
    })
  }
  if (errors.length > 0) return { ok: false, errors: errors.sort((a, b) => a.line - b.line) }
  return {
    ok: true,
    plan: {
      commands,
      reused,
      counts: { categories: newCategories, accounts: accounts.length, vendors: vendors.length },
    },
  }
}
