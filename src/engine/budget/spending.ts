// Spending by planning group [P15.9, U5, Q11, Q19, FR-BUD-23, FR-LED-7]: the plan's spending is the budget's planning
// groups for years 1 and 2, carried forward by each group's indexing (`budgetPlanTagged`), with the scenario's dated
// spending changes on top. A change targets a group or one budget account and is either an amount a year (base-date
// dollars, indexed like an expense line; negative lowers spending) or a percent of what its target spends while it
// runs. Changes apply in order of start, so a percent scales its target's base and the changes that started before it.
//
// A percent splits the items it covers at its start and end and scales the part in between, so the engine's input
// stays ordinary expense items (and non-negative, for a percent of −100% or more). After the first death, needs and
// wants scale by the survivor fraction; housing, giving and the rest don't (Q19). Wants are the discretionary list,
// scaled by the wants lever; every other group is a need, scaled by the needs lever. Pure.
import { type Indexing, type PlanningGroup, type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import { perPersonGroup } from '../../schema/enteredSpending.ts'
import type { ExpenseItemT, PlanExpensesT, SpendingChangeT } from '../../schema/model.ts'
import { groupLabel, type Tagged } from './toPlan.ts'

/** What the changes need to know about an account they target. */
export interface SpendingTargets {
  /** The role of a ledger account id. */
  roleOf: (acctId: string) => string | undefined
  /** Why the plan leaves an account's ongoing spending out (a tax, healthcare, a home cost), or null. */
  excludedBecause: (acctId: string) => string | null
}

/** The planning groups that take changes: the plan models taxes, healthcare and debt interest itself. */
const changeable: ReadonlySet<PlanningGroup> = new Set(['essential', 'discretionary', 'housing', 'giving', 'other'])

/** Scaled by the survivor fraction after the first death (Q19). */
export { perPersonGroup }

export interface SpendingResult {
  tagged: Tagged[]
  /** Changes left out, by index in the scenario's list, with why. */
  ignored: { index: number; reason: string }[]
}

// Months as indices, for splitting items at a change's start and end.
const toIdx = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1
const toYm = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`

/** An item with the part inside [from, to] scaled by `factor` (dropped at 0); the rest unchanged. */
function scaled(item: ExpenseItemT, from: number, to: number, factor: number): ExpenseItemT[] {
  const a = toIdx(item.start)
  if (item.oneTime) {
    if (a < from || a > to) return [item]
    return factor === 0 ? [] : [{ ...item, annual: item.annual * factor }]
  }
  const b = item.end === undefined ? Number.POSITIVE_INFINITY : toIdx(item.end)
  const lo = Math.max(a, from)
  const hi = Math.min(b, to)
  if (lo > hi) return [item]
  const out: ExpenseItemT[] = []
  if (a < lo) out.push({ ...item, end: toYm(lo - 1) })
  if (factor !== 0) {
    const { end: _, ...rest } = item
    out.push({ ...rest, annual: item.annual * factor, start: toYm(lo), ...(hi === Infinity ? {} : { end: toYm(hi) }) })
  }
  if (hi < b) {
    const { end: _, ...rest } = item
    out.push({ ...rest, start: toYm(hi + 1), ...(b === Infinity ? {} : { end: toYm(b) }) })
  }
  return out
}

/**
 * The base with each overridden group's items replaced by one item of the scenario's own yearly amount (Q20), in
 * base-date dollars indexed with inflation from January of the base year [P15.10].
 */
export function applySpendingOverride(
  base: readonly Tagged[],
  override: PlanExpensesT['override'],
  baseYear: number,
): Tagged[] {
  if (!override) return [...base]
  const groups = Object.keys(override) as PlanningGroup[]
  const kept = base.filter((t) => override[t.group as keyof typeof override] === undefined)
  for (const group of groups) {
    const annual = override[group as keyof typeof override] ?? 0
    if (annual <= 0) continue
    kept.push({
      group,
      item: {
        label: groupLabel[group],
        annual,
        start: `${baseYear}-01`,
        indexing: 'inflation',
        oneTime: false,
        perPerson: perPersonGroup(group),
        included: true,
      } as ExpenseItemT,
    })
  }
  return kept
}

/** The base's items with the scenario's spending changes applied [P15.9]. */
export function applySpendingChanges(
  base: readonly Tagged[],
  changes: readonly SpendingChangeT[],
  targets: SpendingTargets,
): SpendingResult {
  let tagged = [...base]
  const ignored: SpendingResult['ignored'] = []
  const order = changes
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => c.included)
    .sort((x, y) => (x.c.start < y.c.start ? -1 : x.c.start > y.c.start ? 1 : x.index - y.index))
  for (const { c, index } of order) {
    let group: PlanningGroup
    let role: string | undefined
    if (c.ledgerAcctId !== undefined) {
      const reason = targets.excludedBecause(c.ledgerAcctId)
      if (reason) {
        ignored.push({ index, reason })
        continue
      }
      role = targets.roleOf(c.ledgerAcctId)
      group = (role ? roleCatalog[role as RoleId]?.planningGroup : undefined) ?? 'other'
      if (!changeable.has(group)) {
        ignored.push({ index, reason: `The plan models ${groupLabel[group].toLowerCase()} itself.` })
        continue
      }
    } else group = c.group as PlanningGroup
    const inScope = (t: Tagged) =>
      c.ledgerAcctId !== undefined ? t.item.ledgerAcctId === c.ledgerAcctId : t.group === group
    if (c.annual !== undefined) {
      const def = role ? roleCatalog[role as RoleId] : undefined
      const indexing: Indexing = c.indexing ?? def?.indexing ?? 'inflation'
      const deductible =
        c.deductible ?? (def?.tax === 'itemized-deduction' && group === 'giving' ? ('charity' as const) : undefined)
      tagged.push({
        group,
        item: {
          ...(c.ledgerAcctId ? { ledgerAcctId: c.ledgerAcctId } : {}),
          label: c.label || `${groupLabel[group]} change`,
          annual: c.annual,
          start: c.start,
          ...(c.end ? { end: c.end } : {}),
          indexing,
          oneTime: false,
          perPerson: c.perPerson ?? perPersonGroup(group),
          ...(deductible ? { deductible } : {}),
          included: true,
        } as ExpenseItemT,
      })
      continue
    }
    const from = toIdx(c.start)
    const to = c.end === undefined ? Number.POSITIVE_INFINITY : toIdx(c.end)
    const factor = 1 + (c.percent ?? 0)
    tagged = tagged.flatMap((t) =>
      inScope(t) ? scaled(t.item, from, to, factor).map((item) => ({ ...t, item })) : [t],
    )
  }
  return { tagged, ignored }
}
