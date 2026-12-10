import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import type { Pattern } from '../../ledger/budget/pattern.ts'
import { type Indexing, type PlanningGroup, type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import type { ExpenseItemT } from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'
import { toDay } from './calendar.ts'
import type { ExpandLine, Occurrence } from './expand.ts'
import { recurringOccurrences } from './patterns.ts'

// The budget feeds the plan [FR-BUD-23, FR-BUD-24, D: OQ-BUD-8, D: OQ-BUD-17]: next year's budget is year 1 of the
// long-range plan and the year after's draft, when there is one, is year 2. For each planning group the plan takes the
// budget's annual totals, and later years apply the group's indexing (each role's own, so groups split by indexing)
// and the lines' end dates: one-time lines don't repeat, lines ending within the year stop, and every-N-years lines
// repeat every N years. Only spending is joined here: costs the plan models itself are left to it — taxes (the engine
// computes them), personal property taxes (Setup's list), healthcare (Setup's healthcare model) and, when the
// scenario has a home, its property tax, insurance, upkeep, dues and mortgage interest. Income comes from the plan's
// own income model until Building Years (P8), and saving lines become goal contributions when goals exist (P9).
// Amounts cross from cents to dollars here, at the money boundary (NFR-ARCH-12).

export interface BudgetYear {
  year: number
  lines: readonly (ExpandLine & { description?: string; earmark?: boolean; goalId?: string })[]
  occurrences: readonly Occurrence[]
}

export interface PlanLinkContext {
  /** The account type of an account or category id. */
  typeOf: (target: string) => AcctTypeStr | undefined
  /** The role of an account id; for a category, the role its accounts share (undefined if mixed). */
  roleOf: (target: string) => string | undefined
  /** Expected inflation, to state year 2's amounts in base-date (year 1) dollars. */
  inflation: number
  /**
   * The plan's debts come from the loan accounts (P15.3), so it pays their interest itself and the budget's loan
   * interest lines stay out (a mortgage's only while the home models it). Off for plans before schema 6.
   */
  debtsFromLoans?: boolean
  /**
   * The home's costs come from the budget (P15.4): ongoing lines on home roles are the home's costs (`homeCosts`),
   * and one-time, every-N-years and ending ones stay spending. Off for plans before schema 7, which left every
   * home-role line out while the scenario had a home.
   */
  homeCostsFromBudget?: boolean
  /** The property a cost or income account is linked to (P15.5); unlinked housing costs are the home's. */
  propertyOf?: (target: string) => string | undefined
  /** The other real estate the scenario models: its ongoing linked lines are its costs, not spending (P15.5). */
  realEstate?: ReadonlySet<string>
  /** The scenario's included goals: a line for one is that goal's spending (P15.8, Q12). */
  goalIds?: ReadonlySet<string>
  /** Expense accounts whose earmark a goal owns: the earmarked line is the goal's saving (P15.8). */
  goalEarmarks?: ReadonlySet<string>
  /** Accounts a spending change targets: their ongoing lines get items of their own, not the group's (P15.9). */
  splitAccounts?: ReadonlySet<string>
}

/** Why a line is a goal's rather than spending or a home cost, or null [P15.8]. */
export function goalReason(
  line: { goalId?: string; earmark?: boolean } | undefined,
  acctId: string | undefined,
  ctx: Pick<PlanLinkContext, 'goalIds' | 'goalEarmarks'>,
): string | null {
  if (line?.goalId && ctx.goalIds?.has(line.goalId)) return 'A goal’s spending: the goal pays it (Goals).'
  if (line?.earmark && acctId && ctx.goalEarmarks?.has(acctId))
    return 'Set aside for a goal: the earmark is the goal’s saving (Goals).'
  return null
}

/** The other real estate a line's account is linked to, if any (not the home). */
function otherProperty(ctx: Pick<PlanLinkContext, 'roleOf' | 'propertyOf'>, target: string): string | undefined {
  const p = ctx.propertyOf?.(target)
  return p !== undefined && ctx.roleOf(p) === 'other-real-estate' ? p : undefined
}

/** The home's annual costs, in the engine's three kinds; HOA dues count as upkeep (the engine has no fourth). */
export type HomeCostKey = 'propertyTax' | 'insurance' | 'maintenance'
const homeCostOf: Readonly<Record<string, HomeCostKey>> = {
  'property-tax': 'propertyTax',
  'home-insurance': 'insurance',
  'home-maintenance': 'maintenance',
  'hoa-dues': 'maintenance',
}

export const groupLabel: Record<PlanningGroup, string> = {
  essential: 'Needs',
  discretionary: 'Wants',
  housing: 'Housing',
  healthcare: 'Healthcare',
  giving: 'Giving',
  taxes: 'Taxes',
  'debt-interest': 'Interest',
  other: 'Other spending',
}

/** Roles whose costs the home model carries when the scenario has a home. */
const homeRoles: ReadonlySet<string> = new Set([
  'property-tax',
  'home-insurance',
  'home-maintenance',
  'mortgage-interest',
  'hoa-dues',
])

/** Why the plan leaves a line's amounts out, or null to join them. */
export function excludedBecause(role: string | undefined, hasHome: boolean, debtsFromLoans = false): string | null {
  const def = role ? roleCatalog[role as RoleId] : undefined
  if (debtsFromLoans && def?.planningGroup === 'debt-interest' && role !== 'mortgage-interest')
    return 'The plan’s debts carry their interest (Setup › Debts).'
  if (def?.planningGroup === 'taxes') return 'The plan computes taxes itself.'
  if (role === 'personal-property-tax') return 'Personal property tax comes from the plan’s own list (Setup).'
  if (def?.planningGroup === 'healthcare') return 'Healthcare comes from the plan’s healthcare settings.'
  if (hasHome && role && homeRoles.has(role)) return 'The plan’s home model carries this cost.'
  return null
}

/**
 * Why the plan leaves an expense account's ongoing spending out, or null [P15.9]: what `itemsForYear` decides for an
 * ongoing line on it, so a spending change on the account has nothing to change.
 */
export function accountExcludedBecause(acctId: string, ctx: PlanLinkContext, hasHome: boolean): string | null {
  if (ctx.typeOf(acctId) !== 'EXPENSE') return 'Not an expense account.'
  if (ctx.goalEarmarks?.has(acctId)) return 'A goal’s earmark: its budget line is the goal’s saving (Goals).'
  const role = ctx.roleOf(acctId)
  if (ctx.homeCostsFromBudget && role && homeCostOf[role]) {
    const property = otherProperty(ctx, acctId)
    if (property !== undefined)
      return ctx.realEstate?.has(property) ? 'Part of the property’s costs (Setup › Home).' : null
    return hasHome ? 'Part of the home’s costs (Setup › Home).' : null
  }
  return excludedBecause(role, hasHome, ctx.debtsFromLoans)
}

type Kind = { kind: 'continuing' } | { kind: 'ending' } | { kind: 'once' } | { kind: 'every'; years: number }

/** An ongoing line, which the home's costs take; a one-off (a new roof) or an ending line stays spending. */
function isHomeCost(line: ExpandLine | undefined, year: number): boolean {
  return !line || lineKind(line.pattern, year).kind === 'continuing'
}

/**
 * The home's annual costs from year 1's budget [P15.4, FR-BUD-23]: the ongoing lines on property tax, insurance,
 * upkeep and HOA roles, in dollars. The engine grows them with inflation and stops them at a sale.
 */
export function homeCosts(
  b: BudgetYear,
  ctx: Pick<PlanLinkContext, 'typeOf' | 'roleOf' | 'propertyOf' | 'goalIds' | 'goalEarmarks'>,
): Record<HomeCostKey, number> {
  const byLine = new Map(b.lines.map((l) => [l.id, l]))
  const cents: Record<HomeCostKey, number> = { propertyTax: 0, insurance: 0, maintenance: 0 }
  for (const o of b.occurrences) {
    const target = (o.acctId ?? o.acctCtgId) as string
    if (ctx.typeOf(target) !== 'EXPENSE' || otherProperty(ctx, target) !== undefined) continue
    if (goalReason(byLine.get(o.lineId), o.acctId, ctx)) continue
    const key = homeCostOf[ctx.roleOf(target) ?? '']
    if (key && isHomeCost(byLine.get(o.lineId), b.year)) cents[key] += o.amount
  }
  return {
    propertyTax: centsToDollars(cents.propertyTax),
    insurance: centsToDollars(cents.insurance),
    maintenance: centsToDollars(cents.maintenance),
  }
}

/** How a line's amounts continue after its year. */
function lineKind(p: Pattern, year: number): Kind {
  if (p.kind === 'one-time') return { kind: 'once' }
  if (p.kind !== 'recurring') return { kind: 'continuing' }
  if (p.frequency.unit === 'year' && p.frequency.every > 1) return { kind: 'every', years: p.frequency.every }
  const next = recurringOccurrences(p, toDay(year + 1, 1, 1), toDay(year + 1, 12, 31))
  return next.length === 0 ? { kind: 'ending' } : { kind: 'continuing' }
}

const indexingKey = (i: Indexing) => String(i)
const ym = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`

/** The last year every-N-years lines are repeated through (the engine stops at the household's horizon anyway). */
const REPEAT_THROUGH = 2110

/** A plan expense item with the planning group it came from. */
export type Tagged = { group: PlanningGroup; item: ExpenseItemT }

interface Bucket {
  group: PlanningGroup
  acctId?: string
  indexing: Indexing
  deductible?: 'charity'
  annual: number
  end?: string
}

/**
 * A budget year's spending as plan expense items. `start` is the year the items start; `deflate` states amounts in
 * base-date dollars (1 for year 1). With `last`, continuing items end with the year (year 2 takes over).
 */
function itemsForYear(
  b: BudgetYear,
  ctx: PlanLinkContext,
  hasHome: boolean,
  last: boolean,
): { items: Tagged[]; excluded: { lineId: string; reason: string }[] } {
  const byLine = new Map(b.lines.map((l) => [l.id, l]))
  const buckets = new Map<string, Bucket>()
  const items: Tagged[] = []
  const excluded: { lineId: string; reason: string }[] = []
  const seen = new Set<string>()
  for (const o of b.occurrences) {
    const target = (o.acctId ?? o.acctCtgId) as string
    if (ctx.typeOf(target) !== 'EXPENSE') continue
    const role = ctx.roleOf(target)
    const line = byLine.get(o.lineId)
    const property = ctx.homeCostsFromBudget ? otherProperty(ctx, target) : undefined
    const reason =
      goalReason(line, o.acctId, ctx) ??
      (ctx.homeCostsFromBudget && role && homeCostOf[role]
        ? property !== undefined
          ? ctx.realEstate?.has(property) && isHomeCost(line, b.year)
            ? 'Part of the property’s costs, which end with its sale (Setup › Home).'
            : null
          : hasHome && isHomeCost(line, b.year)
            ? 'Part of the home’s costs, which end with a sale (Setup › Home).'
            : null
        : excludedBecause(role, hasHome, ctx.debtsFromLoans))
    if (reason) {
      if (!seen.has(o.lineId)) excluded.push({ lineId: o.lineId, reason })
      seen.add(o.lineId)
      continue
    }
    const def = role ? roleCatalog[role as RoleId] : undefined
    const group = def?.planningGroup ?? 'other'
    const indexing: Indexing = def?.indexing ?? 'inflation'
    const deductible = def?.tax === 'itemized-deduction' && group === 'giving' ? ('charity' as const) : undefined
    // A loan's interest continues with the loan; the rest follows its line's pattern.
    const kind = o.part === 'interest' || !line ? ({ kind: 'continuing' } as Kind) : lineKind(line.pattern, b.year)
    const label = line?.description || groupLabel[group]
    const base = {
      ...(o.acctId ? { ledgerAcctId: o.acctId } : {}),
      indexing,
      perPerson: group === 'essential' || group === 'discretionary',
      ...(deductible ? { deductible } : {}),
      included: true,
    }
    if (kind.kind === 'once' || kind.kind === 'every') {
      const month = o.month
      const repeats = kind.kind === 'once' ? [b.year] : yearsEvery(b.year, kind.years)
      for (const y of repeats) {
        items.push({
          group,
          item: {
            ...base,
            label,
            annual: centsToDollars(o.amount),
            start: ym(y, month),
            oneTime: true,
          } as ExpenseItemT,
        })
      }
      continue
    }
    const end = kind.kind === 'ending' || last ? ym(b.year, 12) : undefined
    const acctId = o.acctId && ctx.splitAccounts?.has(o.acctId) ? (o.acctId as string) : undefined
    const key = `${group}|${acctId ?? ''}|${indexingKey(indexing)}|${deductible ?? ''}|${end ?? ''}`
    const bucket = buckets.get(key) ?? {
      group,
      ...(acctId ? { acctId } : {}),
      indexing,
      ...(deductible ? { deductible } : {}),
      annual: 0,
      ...(end ? { end } : {}),
    }
    bucket.annual += o.amount
    buckets.set(key, bucket)
  }
  for (const k of buckets.values()) {
    items.push({
      group: k.group,
      item: {
        ...(k.acctId ? { ledgerAcctId: k.acctId } : {}),
        label: `${groupLabel[k.group]}${k.end && !last ? ' (ends this year)' : ''}`,
        annual: centsToDollars(k.annual),
        start: ym(b.year, 1),
        ...(k.end ? { end: k.end } : {}),
        indexing: k.indexing,
        oneTime: false,
        perPerson: k.group === 'essential' || k.group === 'discretionary',
        ...(k.deductible ? { deductible: k.deductible } : {}),
        included: true,
      } as ExpenseItemT,
    })
  }
  return { items, excluded }
}

function yearsEvery(from: number, n: number): number[] {
  const out: number[] = []
  for (let y = from; y <= REPEAT_THROUGH; y += n) out.push(y)
  return out
}

/** A plan item's amount in base-date dollars, for an item from a later budget year. */
function deflated(item: ExpenseItemT, yearsOut: number, inflation: number): ExpenseItemT {
  if (yearsOut === 0 || item.indexing === 'none') return item
  const rate = typeof item.indexing === 'number' ? item.indexing : inflation
  return { ...item, annual: item.annual / (1 + rate) ** yearsOut }
}

export interface BudgetPlan {
  /** Essentials, housing, giving and the rest: the scenario's expense items. */
  items: ExpenseItemT[]
  /** The discretionary group, scaled by the scenario's discretionary lever. */
  discretionary: ExpenseItemT[]
  /** Lines the plan models itself, with why. */
  excluded: { lineId: string; reason: string }[]
}

/** The budget's spending for years 1 and 2 as plan items tagged with their planning groups [FR-BUD-23, P15.9]. */
export function budgetPlanTagged(
  year1: BudgetYear,
  year2: BudgetYear | null,
  ctx: PlanLinkContext,
  hasHome: boolean,
): { tagged: Tagged[]; excluded: { lineId: string; reason: string }[] } {
  const one = itemsForYear(year1, ctx, hasHome, year2 !== null)
  const two = year2 ? itemsForYear(year2, ctx, hasHome, false) : { items: [], excluded: [] }
  // Year 2's amounts are its own year's dollars; the plan states amounts in base-date (year 1) dollars.
  const out = year2 ? year2.year - year1.year : 0
  return {
    tagged: [...one.items, ...two.items.map((t) => ({ ...t, item: deflated(t.item, out, ctx.inflation) }))],
    excluded: [...one.excluded, ...two.excluded],
  }
}

/** Tagged items split into the scenario's two lists: the discretionary group (wants) and the rest (needs). */
export function splitByLever(tagged: readonly Tagged[]): Pick<BudgetPlan, 'items' | 'discretionary'> {
  return {
    items: tagged.filter((t) => t.group !== 'discretionary').map((t) => t.item),
    discretionary: tagged.filter((t) => t.group === 'discretionary').map((t) => t.item),
  }
}

/** The plan's expense items from year 1's budget, and year 2's when it exists [FR-BUD-23]. */
export function budgetPlanItems(
  year1: BudgetYear,
  year2: BudgetYear | null,
  ctx: PlanLinkContext,
  hasHome: boolean,
): BudgetPlan {
  const { tagged, excluded } = budgetPlanTagged(year1, year2, ctx, hasHome)
  return { ...splitByLever(tagged), excluded }
}

/**
 * A property's yearly flows from year 1's budget [P15.5, FR-BUD-23]: its ongoing linked cost lines (property tax
 * apart, for itemizing) and the rent on rental income accounts linked to it, in dollars.
 */
export function propertyFlows(
  b: BudgetYear,
  ctx: Pick<PlanLinkContext, 'typeOf' | 'roleOf' | 'propertyOf' | 'goalIds' | 'goalEarmarks'>,
  property: string,
): { propertyTax: number; otherCosts: number; rent: number } {
  const byLine = new Map(b.lines.map((l) => [l.id, l]))
  const cents = { propertyTax: 0, otherCosts: 0, rent: 0 }
  for (const o of b.occurrences) {
    const target = (o.acctId ?? o.acctCtgId) as string
    if (ctx.propertyOf?.(target) !== property || !isHomeCost(byLine.get(o.lineId), b.year)) continue
    if (goalReason(byLine.get(o.lineId), o.acctId, ctx)) continue
    const role = ctx.roleOf(target)
    const type = ctx.typeOf(target)
    if (type === 'INCOME' && role === 'rental-income') cents.rent += o.amount
    else if (type === 'EXPENSE' && role === 'property-tax') cents.propertyTax += o.amount
    else if (type === 'EXPENSE' && role && homeCostOf[role]) cents.otherCosts += o.amount
  }
  return {
    propertyTax: centsToDollars(cents.propertyTax),
    otherCosts: centsToDollars(cents.otherCosts),
    rent: centsToDollars(cents.rent),
  }
}
