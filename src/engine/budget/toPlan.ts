import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import type { Pattern } from '../../ledger/budget/pattern.ts'
import { type Indexing, type PlanningGroup, type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import type { ExpenseItemT, HouseholdFile, ScenarioT } from '../../schema/model.ts'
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
  lines: readonly (ExpandLine & { description?: string })[]
  occurrences: readonly Occurrence[]
}

export interface PlanLinkContext {
  /** The account type of an account or category id. */
  typeOf: (target: string) => AcctTypeStr | undefined
  /** The role of an account id; for a category, the role its accounts share (undefined if mixed). */
  roleOf: (target: string) => string | undefined
  /** Expected inflation, to state year 2's amounts in base-date (year 1) dollars. */
  inflation: number
}

const groupLabel: Record<PlanningGroup, string> = {
  essential: 'Essentials',
  discretionary: 'Discretionary',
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
export function excludedBecause(role: string | undefined, hasHome: boolean): string | null {
  const def = role ? roleCatalog[role as RoleId] : undefined
  if (def?.planningGroup === 'taxes') return 'The plan computes taxes itself.'
  if (role === 'personal-property-tax') return 'Personal property tax comes from the plan’s own list (Setup).'
  if (def?.planningGroup === 'healthcare') return 'Healthcare comes from the plan’s healthcare settings.'
  if (hasHome && role && homeRoles.has(role)) return 'The plan’s home model carries this cost.'
  return null
}

type Kind = { kind: 'continuing' } | { kind: 'ending' } | { kind: 'once' } | { kind: 'every'; years: number }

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

type Tagged = { group: PlanningGroup; item: ExpenseItemT }

interface Bucket {
  group: PlanningGroup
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
    const reason = excludedBecause(role, hasHome)
    const line = byLine.get(o.lineId)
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
    const key = `${group}|${indexingKey(indexing)}|${deductible ?? ''}|${end ?? ''}`
    const bucket = buckets.get(key) ?? {
      group,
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

/** The plan's expense items from year 1's budget, and year 2's when it exists [FR-BUD-23]. */
export function budgetPlanItems(
  year1: BudgetYear,
  year2: BudgetYear | null,
  ctx: PlanLinkContext,
  hasHome: boolean,
): BudgetPlan {
  const one = itemsForYear(year1, ctx, hasHome, year2 !== null)
  const two = year2 ? itemsForYear(year2, ctx, hasHome, false) : { items: [], excluded: [] }
  // Year 2's amounts are its own year's dollars; the plan states amounts in base-date (year 1) dollars.
  const out = year2 ? year2.year - year1.year : 0
  const all = [...one.items, ...two.items.map((t) => ({ ...t, item: deflated(t.item, out, ctx.inflation) }))]
  return {
    items: all.filter((t) => t.group !== 'discretionary').map((t) => t.item),
    discretionary: all.filter((t) => t.group === 'discretionary').map((t) => t.item),
    excluded: [...one.excluded, ...two.excluded],
  }
}

/**
 * The household file the engine runs: scenarios whose expenses come from the budget take the budget's items in place
 * of their own (stored ones stay, for when the scenario is switched back).
 */
export function planWithBudget(file: HouseholdFile, link: (s: ScenarioT) => BudgetPlan | null): HouseholdFile {
  return {
    ...file,
    scenarios: file.scenarios.map((s) => {
      if (s.expensesFrom !== 'budget') return s
      const plan = link(s)
      if (!plan) return s
      return { ...s, expenses: { ...s.expenses, items: plan.items, discretionary: plan.discretionary } }
    }),
  }
}
