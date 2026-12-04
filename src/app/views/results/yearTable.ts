// Year-by-year table model [FR-OUT-4, D: OQ-UI-16]: column definitions shared by the grid and CSV export, for the
// working years (Building Years › Results) or retirement (Retiring Years › Results).
import type { EngineAccount } from '@/engine/model/prepare.ts'
import type { PathSummary, YearRow } from '@/engine/sim/path.ts'

/** The part of the timeline a Results page shows. */
export type ResultsPhase = 'working' | 'retirement'

/** The adults' ages, with the hand-off year (partly worked, partly retired) marked. */
const agesColumn = (handOff: number | null): YearColumn => ({
  id: 'ages',
  header: 'Ages',
  group: '',
  money: false,
  value: (r) =>
    r.ages.map((a, i) => (r.alive[i] ? String(a) : '—')).join('/') + (r.year === handOff ? ' · retires' : ''),
})

/** Columns that mean nothing while working [D: OQ-UI-16]: Medicare's IRMAA, RMDs, withdrawals and the shortfall. */
const retirementOnly = (id: string) => id === 'irmaa' || id === 'rmd' || id === 'short' || /^w\d+$/.test(id)

export type YearColumn = {
  id: string
  header: string
  group: string
  money: boolean
  value: (r: YearRow) => number | string
}

export function yearColumns(
  accounts: EngineAccount[],
  { phase = 'retirement', handOff = null }: { phase?: ResultsPhase; handOff?: number | null } = {},
): YearColumn[] {
  const money = (id: string, header: string, group: string, value: (r: YearRow) => number): YearColumn => ({
    id,
    header,
    group,
    money: true,
    value,
  })
  const cols: YearColumn[] = [
    { id: 'year', header: 'Year', group: '', money: false, value: (r) => r.year },
    agesColumn(handOff),
    money('ssP', 'SS Person 1', 'Income', (r) => r.ss[0]),
    money('ssS', 'SS Person 2', 'Income', (r) => r.ss[1]),
    money('earnings', 'Earnings', 'Income', (r) => r.earnings),
    money('other', 'Other income', 'Income', (r) => r.otherIncome),
    money('invest', 'Dividends + interest', 'Income', (r) => r.investmentIncome),
    money('inherited', 'Inheritances', 'Income', (r) => r.inheritances ?? 0),
    money('expenses', 'Expenses', 'Spending', (r) => r.expenses),
    money('housing', 'of which housing', 'Spending', (r) => r.housing ?? 0),
    money('health', 'Healthcare', 'Spending', (r) => r.healthcare),
    money('irmaa', 'of which IRMAA', 'Spending', (r) => r.irmaa),
    money('rmd', 'RMDs', 'Withdrawals', (r) => r.rmd),
    money('inhDist', 'Inherited IRA dist.', 'Withdrawals', (r) => r.inheritedDistributions),
    ...accounts.map((a, i) =>
      money(
        `w${i}`,
        `From ${a.label}`,
        'Withdrawals',
        (r) => (r.withdrawals[i] ?? 0) + (a.kind === 'hsa' ? (r.required[i] ?? 0) : 0),
      ),
    ),
    money('conv', 'Roth conversions', 'Withdrawals', (r) => r.conversions ?? 0),
    money('agi', 'AGI', 'Tax', (r) => r.agi),
    money('deduction', 'Deduction', 'Tax', (r) => r.deduction),
    { id: 'itemized', header: 'Itemized', group: 'Tax', money: false, value: (r) => (r.itemizing ? 'Yes' : 'No') },
    money('ti', 'Taxable income', 'Tax', (r) => r.taxableIncome),
    money('fed', 'Federal tax', 'Tax', (r) => r.federalTax),
    money('state', 'State tax', 'Tax', (r) => r.stateTax),
    money('payroll', 'Payroll tax', 'Tax', (r) => r.payrollTax),
    ...accounts.map((a, i) => money(`b${i}`, a.label, 'Year-end balances', (r) => r.endBalances[i] ?? 0)),
    money('liquid', 'Total liquid', 'Year-end balances', (r) => r.liquid),
    money('home', 'Home + real estate', 'Year-end balances', (r) => r.homeEquity ?? 0),
    money('short', 'Shortfall', 'Year-end balances', (r) => r.shortfall),
  ]
  return phase === 'working' ? cols.filter((c) => !retirementOnly(c.id)) : cols
}

/**
 * The path's summary for retirement alone: taxes, the lowest liquid balance and depletion over the given rows (the
 * retirement years). Terminal wealth and lifetime Social Security are the same either way.
 */
export function retirementSummary(s: PathSummary, rows: readonly YearRow[]): PathSummary {
  if (rows.length === 0) return s
  return {
    ...s,
    lifetimeTaxReal: rows.reduce((t, r) => t + (r.totalTax + r.irmaa) / r.price, 0),
    minLiquidReal: Math.min(...rows.map((r) => r.liquid / r.price)),
    depletedYear: rows.find((r) => r.shortfall > 1)?.year ?? null,
  }
}

export function toCsv(rows: YearRow[], cols: YearColumn[], real: boolean): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const lines = [cols.map((c) => esc(c.header)).join(',')]
  for (const r of rows) {
    lines.push(
      cols
        .map((c) => {
          const v = c.value(r)
          if (typeof v === 'number' && c.money) return String(Math.round(real ? v / r.price : v))
          return esc(String(v))
        })
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

/** Withdrawal schedule [FR-WD-5, FR-OUT-5]: per account, required plus discretionary withdrawals, and conversions. */
export function scheduleColumns(accounts: EngineAccount[], handOff: number | null = null): YearColumn[] {
  const money = (id: string, header: string, value: (r: YearRow) => number): YearColumn => ({
    id,
    header,
    group: 'Schedule',
    money: true,
    value,
  })
  return [
    { id: 'year', header: 'Year', group: '', money: false, value: (r) => r.year },
    agesColumn(handOff),
    ...accounts.map((a, i) => money(`s${i}`, a.label, (r) => (r.required[i] ?? 0) + (r.withdrawals[i] ?? 0))),
    money('conv', 'Roth conversions', (r) => r.conversions ?? 0),
    money(
      'total',
      'Total withdrawn',
      (r) => r.required.reduce((x, y) => x + y, 0) + r.withdrawals.reduce((x, y) => x + y, 0),
    ),
  ]
}
