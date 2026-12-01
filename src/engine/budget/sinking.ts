import type { Months } from '../../ledger/budget/rollup.ts'

// Irregular expenses, sinking funds and rollover [FR-BUD-20, D: OQ-BUD-9, D: OQ-BUD-10, RPT-BUD-8]. An earmark is a
// virtual "set aside" amount inside a cash account: it grows by the line's monthly share and is spent down by its
// actuals, so it can go below zero when spending runs ahead. Rollover carries a month's unspent budget into the next
// month (overspending isn't carried). Both run within the budget year, through the last month counted. Cents.

export interface EarmarkMonth {
  setAside: number
  spent: number
  /** The earmark's balance at the month's end. */
  balance: number
}

/** An earmark month by month, from an opening balance, through month `through` (1–12). */
export function earmarkBalances(share: Months, actual: Months, through: number, opening = 0): EarmarkMonth[] {
  const out: EarmarkMonth[] = []
  let balance = opening
  for (let i = 0; i < through; i++) {
    const setAside = share[i] ?? 0
    const spent = actual[i] ?? 0
    balance += setAside - spent
    out.push({ setAside, spent, balance })
  }
  return out
}

export interface RolloverMonth {
  budget: number
  /** Carried in from earlier months. */
  carried: number
  /** What the month could spend: its budget plus what was carried in. */
  available: number
  actual: number
}

/** Each month's budget with unspent amounts rolled over, through month `through` (1–12). */
export function rolloverMonths(budget: Months, actual: Months, through: number): RolloverMonth[] {
  const out: RolloverMonth[] = []
  let carried = 0
  for (let i = 0; i < through; i++) {
    const b = budget[i] ?? 0
    const a = actual[i] ?? 0
    const available = b + carried
    out.push({ budget: b, carried, available, actual: a })
    carried = Math.max(0, available - a)
  }
  return out
}

/** Whether a line rolls over: its own setting, else on for earmarked irregular lines [D: OQ-BUD-10]. */
export function rollsOver(line: { rollover?: boolean; earmark?: boolean; pattern: { kind: string } }): boolean {
  return line.rollover ?? (line.earmark === true && line.pattern.kind === 'irregular')
}
