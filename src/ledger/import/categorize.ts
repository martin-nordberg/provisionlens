// Categorizing imported transactions [FR-IMP-3, D: OQ-IMP-2], in this order:
// 1. the user's rules: text in the payee or description that means a vendor (Vendor.matchPatterns), and so its
//    default account;
// 2. a vendor whose name appears in the text, and its default account;
// 3. the account most often used with that vendor before.
// Anything guessed (steps 2 and 3) or left uncategorized gets the needs-review flag; a rule with a default account
// is the user's own decision and doesn't.

export interface CategorizeVendor {
  id: string
  name: string
  defaultAcctId?: string | undefined
  matchPatterns?: readonly string[] | undefined
  isActive: boolean
}

export interface Categorized {
  vndrId?: string
  /** The other side of the transaction; undefined when nothing is known (the fallback account then applies). */
  acctId?: string
  source: 'rule' | 'vendor' | 'history' | 'none'
  needsReview: boolean
}

/** Past use: for each vendor, how often each account was the other side of its transactions. */
export type VendorHistory = ReadonlyMap<string, ReadonlyMap<string, number>>

/** Builds VendorHistory from existing transactions (ignoring the account being imported into). */
export function vendorHistory(
  transactions: readonly { vndrId?: string | undefined; entries: readonly { acctId: string }[] }[],
  importAcctId: string,
): VendorHistory {
  const out = new Map<string, Map<string, number>>()
  for (const t of transactions) {
    if (!t.vndrId) continue
    const counts = out.get(t.vndrId) ?? new Map<string, number>()
    for (const e of t.entries) if (e.acctId !== importAcctId) counts.set(e.acctId, (counts.get(e.acctId) ?? 0) + 1)
    out.set(t.vndrId, counts)
  }
  return out
}

const startsWord = (text: string, word: string) =>
  new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text)

/** The vendor a rule picks: the longest matching pattern wins, then the vendor's name. */
function byRule(text: string, vendors: readonly CategorizeVendor[]): CategorizeVendor | undefined {
  const lower = text.toLowerCase()
  let best: { v: CategorizeVendor; len: number } | undefined
  for (const v of vendors) {
    for (const p of v.matchPatterns ?? []) {
      if (lower.includes(p.toLowerCase()) && (!best || p.length > best.len)) best = { v, len: p.length }
    }
  }
  return best?.v
}

/** The vendor whose name starts a word in the text, longest name first (only active vendors). */
function byName(text: string, vendors: readonly CategorizeVendor[]): CategorizeVendor | undefined {
  return vendors
    .filter((v) => v.isActive && v.name.length >= 3 && startsWord(text, v.name))
    .sort((a, b) => b.name.length - a.name.length)[0]
}

function mostUsed(history: VendorHistory, vndrId: string, exclude: string): string | undefined {
  let best: [string, number] | undefined
  for (const [acctId, n] of history.get(vndrId) ?? []) {
    if (acctId !== exclude && (!best || n > best[1])) best = [acctId, n]
  }
  return best?.[0]
}

export function categorize(
  text: string,
  ctx: { vendors: readonly CategorizeVendor[]; history: VendorHistory; importAcctId: string },
): Categorized {
  const rule = byRule(text, ctx.vendors)
  const vendor = rule ?? byName(text, ctx.vendors)
  if (!vendor) return { source: 'none', needsReview: true }
  const usable = (id: string | undefined) => (id && id !== ctx.importAcctId ? id : undefined)
  const fromDefault = usable(vendor.defaultAcctId)
  if (fromDefault)
    return { vndrId: vendor.id, acctId: fromDefault, source: rule ? 'rule' : 'vendor', needsReview: !rule }
  const fromHistory = mostUsed(ctx.history, vendor.id, ctx.importAcctId)
  if (fromHistory) return { vndrId: vendor.id, acctId: fromHistory, source: 'history', needsReview: true }
  return { vndrId: vendor.id, source: rule ? 'rule' : 'vendor', needsReview: true }
}
