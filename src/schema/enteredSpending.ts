// Entered expense lines as the one spending model [P15.10, U5, Q19, Q20]: what migration step 10 does with a scenario
// whose spending was entered, kept exactly. A line that ran all along (from the base year, no end, growing with
// inflation, its group's survivor rule, no deduction) joins its group's own yearly amount; every other line becomes a
// spending change on its group with its own dates and settings. No runtime imports, so the e2e helpers can load it.

/** An entered expense line, as the schema's `ExpenseItem` parses it. */
export interface EnteredLine {
  label: string
  ledgerAcctId?: string
  annual: number
  start: string
  end?: string
  indexing: 'inflation' | 'none' | 'medical' | number
  oneTime: boolean
  perPerson: boolean
  deductible?: 'charity' | 'medical'
  included: boolean
}

/** The groups an entered line can move to. */
export type EnteredGroup = 'essential' | 'discretionary' | 'housing' | 'giving' | 'other'

/** Scaled by the survivor fraction after the first death: needs and wants, not housing, giving or the rest (Q19). */
export const perPersonGroup = (g: string): boolean => g === 'essential' || g === 'discretionary'

/** A line as a spending change on `group`, stating only what differs from the group's defaults. */
export function lineAsChange(e: EnteredLine, group: EnteredGroup, included: boolean): Record<string, unknown> {
  return {
    label: e.label,
    group,
    annual: e.annual,
    start: e.start,
    ...(e.end ? { end: e.end } : {}),
    ...(e.indexing !== 'inflation' ? { indexing: e.indexing } : {}),
    ...(e.perPerson !== perPersonGroup(group) ? { perPerson: e.perPerson } : {}),
    ...(e.deductible ? { deductible: e.deductible } : {}),
    ...(included ? {} : { included: false }),
  }
}

/** Entered lines as each group's own yearly amount and spending changes, for results that don't move. */
export function enteredToSpending(
  lines: readonly { e: EnteredLine; wants: boolean }[],
  baseYear: number,
  groupFor: (e: EnteredLine, wants: boolean) => EnteredGroup,
): { override: Record<string, number>; changes: Record<string, unknown>[]; moved: number } {
  const start = `${baseYear}-01`
  const override: Record<string, number> = {}
  const changes: Record<string, unknown>[] = []
  for (const { e, wants } of lines) {
    if (e.oneTime) continue
    const group = groupFor(e, wants)
    const allAlong =
      e.included &&
      e.end === undefined &&
      e.start <= start &&
      e.indexing === 'inflation' &&
      e.perPerson === perPersonGroup(group) &&
      !e.deductible
    if (allAlong) override[group] = (override[group] ?? 0) + e.annual
    else changes.push(lineAsChange(e, group, e.included))
  }
  return { override, changes, moved: changes.length }
}
