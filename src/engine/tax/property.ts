// Property taxes [FR-TAX-13, D: OQ-TAX-5, D: OQ-TAX-6]. Real property tax is a cost of each home (src/schema/model.ts,
// Home.costs.propertyTax), indexed with inflation. Personal property tax on vehicles and other property is entered
// from the bill and indexed the same way, but only in years the state of residence levies it (the state rule table's
// leviesPersonalProperty). Both are state and local taxes for the itemized deduction, under the SALT cap (IRC
// 164(b)(6)-(7), src/engine/tax/itemized.ts).

import type { Indexing } from '../cashflow/expenses.ts'
import { type IndexContext, indexFactor, monthsActive } from '../cashflow/expenses.ts'
import { parseYM } from '../core/dates.ts'

export type PersonalPropertyItem = {
  label: string
  /** Annual amount on the bill, in base-date dollars (nominal when indexing is 'none'). */
  annual: number
  start: string
  end?: string
  indexing: Indexing
}

/** The year's personal property tax (nominal), prorated by month; zero where the state doesn't levy it. */
export function personalPropertyTax(
  items: readonly PersonalPropertyItem[],
  year: number,
  ctx: IndexContext,
  levied: boolean,
): number {
  if (!levied) return 0
  let total = 0
  for (const item of items) {
    const months = monthsActive(year, parseYM(item.start), item.end ? parseYM(item.end) : undefined)
    if (months > 0) total += (item.annual * indexFactor(item.indexing, year, ctx) * months) / 12
  }
  return total
}
