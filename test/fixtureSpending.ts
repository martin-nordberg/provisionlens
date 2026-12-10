import { perPersonGroup } from '../src/schema/perPerson.ts'

// Engine fixtures' entered expense lines as the stored plan's one spending model [P15.10, U5, Q19, Q20], for tests
// that turn a YAML fixture (the engine's shape) into a plan document: test/planFixture.ts and the e2e helpers. A line
// that ran all along (from the base year, no end, growing with inflation, its group's survivor rule, no deduction)
// joins its group's own yearly amount; every other line becomes a spending change on its group with its own dates and
// settings, so results don't move. Needs are `essential`, wants `discretionary`. Only pure imports, so the e2e helpers
// can load it.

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

/**
 * A plan document's scenarios with entered expense lists as each group's own amount and spending changes. A scenario
 * already in today's shape passes through.
 */
export function withSpending(doc: Record<string, unknown>): Record<string, unknown> {
  const year = Number(String((doc.household as Record<string, unknown> | undefined)?.baseDate ?? '').slice(0, 4))
  const scenarios = (doc.scenarios as Record<string, unknown>[] | undefined) ?? []
  return {
    ...doc,
    scenarios: scenarios.map((s) => {
      const { items, discretionary, ...kept } = (s.expenses as Record<string, unknown> | undefined) ?? {}
      const line = (e: Record<string, unknown>): EnteredLine =>
        ({
          indexing: 'inflation',
          oneTime: false,
          perPerson: false,
          included: true,
          ...e,
        }) as EnteredLine
      const lines = [
        ...((items as Record<string, unknown>[] | undefined) ?? []).map((e) => ({ e: line(e), wants: false })),
        ...((discretionary as Record<string, unknown>[] | undefined) ?? []).map((e) => ({ e: line(e), wants: true })),
      ]
      const group = (_: EnteredLine, wants: boolean) => (wants ? 'discretionary' : 'essential') as EnteredGroup
      const { override, changes } = enteredToSpending(lines, year, group)
      return {
        ...s,
        expenses: { ...kept, ...(Object.keys(override).length > 0 ? { override } : {}) },
        ...(changes.length > 0 ? { spendingChanges: changes } : {}),
      }
    }),
  }
}
