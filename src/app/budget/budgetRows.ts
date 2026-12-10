import { centsToDollars, dollarsToCents } from '@/engine/money/index.ts'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { acctCtgRootName } from '@/ledger/accountCategories/AcctCtgRoot.ts'
import { categoryChain } from '@/ledger/accountCategories/accountTree.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import { budgetableTypes, offersLoanPayment } from '@/ledger/budget/lines.ts'
import { type Pattern, patternSchema } from '@/ledger/budget/pattern.ts'
import { formatCents } from '@/lib/format.ts'

// The budget editor's rows [FR-BUD-13]: one per line, with its target as one value ("a:<account id>" or
// "c:<category id>") so a grid column can pick it, a quick pattern the keyboard can choose, and the pattern's main
// amount in dollars. Lines store cents; the conversion is at the money boundary [NFR-ARCH-12].

export interface BudgetRow {
  /** The line's id, or a draft's key until it has an account and is stored. */
  key: string
  id?: string
  target: string
  vndrId?: string
  description: string
  pattern: Pattern
  rollover?: boolean
  earmark?: boolean
  /** The plan's goal the line pays for (P15.8). */
  goalId?: string
}

export const targetOf = (l: Pick<BudgetLine, 'acctId' | 'acctCtgId'>): string =>
  l.acctId ? `a:${l.acctId}` : l.acctCtgId ? `c:${l.acctCtgId}` : ''

export function splitTarget(target: string): { acctId?: string; acctCtgId?: string } {
  if (target.startsWith('a:')) return { acctId: target.slice(2) }
  if (target.startsWith('c:')) return { acctCtgId: target.slice(2) }
  return {}
}

export const rowFromLine = (l: BudgetLine): BudgetRow => ({
  key: l.id,
  id: l.id,
  target: targetOf(l),
  ...(l.vndrId ? { vndrId: l.vndrId } : {}),
  description: l.description,
  pattern: l.pattern,
  ...(l.rollover !== undefined ? { rollover: l.rollover } : {}),
  ...(l.earmark !== undefined ? { earmark: l.earmark } : {}),
  ...(l.goalId !== undefined ? { goalId: l.goalId } : {}),
})

export interface TargetOption {
  value: string
  label: string
  acctType: AcctTypeStr
  /** Sort key: the type, then the tree path. */
  order: string
  loan: boolean
}

const typeOrder: Record<AcctTypeStr, number> = { INCOME: 0, EXPENSE: 1, ASSET: 2, LIABILITY: 3, EQUITY: 4 }

/** The accounts and (non-root) categories a line can be on, labeled by path; a category says it covers its accounts. */
export function targetOptions(accounts: readonly Account[], categories: readonly AccountCategory[]): TargetOption[] {
  const out: TargetOption[] = []
  for (const a of accounts) {
    if (!budgetableTypes.includes(a.acctType)) continue
    const path = [acctCtgRootName[a.acctType], ...categoryChain(a.parentCtgId, categories), a.name].join(' : ')
    out.push({
      value: `a:${a.id}`,
      label: path,
      acctType: a.acctType,
      order: `${typeOrder[a.acctType]}${path}`,
      loan: offersLoanPayment(a.role),
    })
  }
  for (const c of categories) {
    if (!budgetableTypes.includes(c.acctType) || c.parentCtgId === undefined) continue
    const path = [acctCtgRootName[c.acctType], ...categoryChain(c.parentCtgId, categories), c.name].join(' : ')
    out.push({
      value: `c:${c.id}`,
      label: `${path} (all)`,
      acctType: c.acctType,
      order: `${typeOrder[c.acctType]}${path}`,
      loan: false,
    })
  }
  return out.sort((a, b) => a.order.localeCompare(b.order))
}

/** Quick patterns, chosen in the grid by keyboard; the inspector edits every detail [FR-BUD-6, FR-BUD-7]. */
export const quickPatterns = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'semimonthly', label: 'Twice a month' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'seasonal', label: 'Seasonal' },
  { value: 'one-time', label: 'One-time' },
  { value: 'irregular', label: 'Irregular' },
  { value: 'percentage', label: 'Percentage' },
  { value: 'loan-payment', label: 'Loan payment' },
  { value: 'custom', label: 'Custom' },
] as const
export type QuickPattern = (typeof quickPatterns)[number]['value']

export function quickOf(p: Pattern): QuickPattern {
  if (p.kind !== 'recurring') return p.kind
  const f = p.frequency
  if (f.unit === 'semimonth') return 'semimonthly'
  if (f.unit === 'week') return f.every === 1 ? 'weekly' : f.every === 2 ? 'biweekly' : 'custom'
  if (f.unit === 'month') return f.every === 1 ? 'monthly' : f.every === 3 ? 'quarterly' : 'custom'
  return f.every === 1 ? 'yearly' : 'custom'
}

/** A pattern's main amount in cents: what the grid's Amount column shows (none for percentages and loan payments). */
export function mainCents(p: Pattern): number | undefined {
  switch (p.kind) {
    case 'recurring':
    case 'one-time':
      return p.amount
    case 'seasonal':
      return p.annual ?? p.monthly?.reduce((s, v) => s + v, 0)
    case 'irregular':
      return p.annual
    case 'loan-payment':
      return p.amount
    default:
      return undefined
  }
}

/** A pattern with a new main amount (seasonal monthly amounts scale to the new total). */
export function withMainCents(p: Pattern, cents: number): Pattern {
  switch (p.kind) {
    case 'recurring':
    case 'one-time':
      return { ...p, amount: cents }
    case 'irregular':
      return { ...p, annual: cents }
    case 'loan-payment':
      return { ...p, amount: cents }
    case 'seasonal':
      return p.monthly ? { ...p, monthly: undefined, annual: cents, profile: 'Even' } : { ...p, annual: cents }
    default:
      return p
  }
}

/** A new pattern of a quick kind for a year, keeping the main amount where it has one. */
export function patternFor(quick: QuickPattern, year: number, from?: Pattern): Pattern {
  const amount = (from && mainCents(from)) ?? 0
  const anchor = `${year}-01-01` as never
  const recurring = (frequency: object): Pattern =>
    patternSchema.parse({ kind: 'recurring', amount, frequency, anchor }) as Pattern
  switch (quick) {
    case 'monthly':
      return recurring({ unit: 'month', every: 1 })
    case 'biweekly':
      return recurring({ unit: 'week', every: 2 })
    case 'weekly':
      return recurring({ unit: 'week', every: 1 })
    case 'semimonthly':
      return recurring({ unit: 'semimonth', days: [1, 15] })
    case 'quarterly':
      return recurring({ unit: 'month', every: 3 })
    case 'yearly':
      return recurring({ unit: 'year', every: 1 })
    case 'seasonal':
      return { kind: 'seasonal', annual: amount, profile: 'Even' }
    case 'one-time':
      return { kind: 'one-time', date: `${year}-06-01` as never, amount }
    case 'irregular':
      return { kind: 'irregular', annual: amount }
    case 'percentage':
      return { kind: 'percentage', rate: 0.1, base: 'gross-income' }
    case 'loan-payment':
      return { kind: 'loan-payment', day: 1 }
    case 'custom':
      return from ?? recurring({ unit: 'month', every: 1 })
  }
}

export const toDollars = (cents: number | undefined) => (cents === undefined ? undefined : centsToDollars(cents))
export const toCents = (dollars: number) => dollarsToCents(dollars)

const ordinal = (d: number) =>
  d === 31
    ? 'last day'
    : `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`
const money = (cents: number) => formatCents(cents)

/** One line describing a pattern, for the inspector and tooltips. */
export function describePattern(p: Pattern): string {
  switch (p.kind) {
    case 'recurring': {
      const f = p.frequency
      const day = Number(p.anchor.slice(8, 10))
      const when =
        f.unit === 'week'
          ? f.every === 1
            ? 'weekly'
            : `every ${f.every} weeks`
          : f.unit === 'semimonth'
            ? `on the ${ordinal(f.days[0])} and ${ordinal(f.days[1])}`
            : f.unit === 'month'
              ? `${f.every === 1 ? 'monthly' : f.every === 3 ? 'quarterly' : `every ${f.every} months`} on the ${ordinal(f.day ?? day)}`
              : f.every === 1
                ? 'yearly'
                : `every ${f.every} years`
      const limits = [
        p.start && `from ${p.start}`,
        p.end && `until ${p.end}`,
        p.count && `${p.count} times`,
        p.steps?.length && `${p.steps.length} change${p.steps.length > 1 ? 's' : ''}`,
      ].filter(Boolean)
      return `${money(p.amount)} ${when}, starting ${p.anchor}${limits.length ? ` (${limits.join(', ')})` : ''}`
    }
    case 'seasonal':
      return p.monthly ? `${money(mainCents(p) ?? 0)} a year, by month` : `${money(p.annual ?? 0)} a year, ${p.profile}`
    case 'one-time':
      return `${money(p.amount)} on ${p.date}`
    case 'irregular':
      return `${money(p.annual)} a year, spread evenly`
    case 'percentage':
      return `${Math.round(p.rate * 10000) / 100}% of ${p.base === 'gross-income' ? 'gross' : 'net'} income`
    case 'loan-payment':
      return `Loan payment on the ${ordinal(p.day)}${p.amount !== undefined ? `, ${money(p.amount)}` : ''}${p.extra ? ` plus ${money(p.extra)} extra` : ''}`
  }
}
