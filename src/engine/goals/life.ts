import { expenseForYear } from '../cashflow/expenses.ts'
import type { Prepared } from '../model/prepare.ts'
import type { FanPoint } from '../recommend/fan.ts'
import type { YearRow } from '../sim/path.ts'

// Whole-life reports [RPT-LIFE-1 to RPT-LIFE-6, FR-RPT-4, FR-RPT-8]: the past from the ledger and the future from the
// plan, on one axis. Actual amounts are as recorded (nominal); projected ones follow the real/nominal setting
// (real: today's dollars, base-date prices; nominal: grown by the year's price level, at mean inflation for bands).
// The projected net worth fan is the detail run's, the same as the Console's.

export type Dollars = 'real' | 'nominal'

export interface PastNetWorth {
  /** The month's last day, YYYY-MM-DD. */
  end: string
  /** Dollars. */
  netWorth: number
}

export interface LifeNetWorthPoint {
  /** Years as a number: a month's end is year + month / 12; a projected year's end is year + 1. */
  x: number
  label: string
  actual?: number
  p10?: number
  p25?: number
  p50?: number
  p75?: number
  p90?: number
}

/** The price factor that turns a real (base-date) amount in year `y` into nominal dollars at mean inflation. */
export const nominalFactor = (y: number, baseYear: number, meanInflation: number) =>
  (1 + meanInflation) ** (y - baseYear)

/**
 * Ledger net worth (RPT-LED-3's month ends) followed by the projected fan from the base year on [RPT-LIFE-1]. Past
 * values pass through as they are; projected ones are the fan's, in the chosen dollars.
 */
export function lifeNetWorth(
  past: readonly PastNetWorth[],
  fan: readonly FanPoint[],
  o: { dollars: Dollars; baseYear: number; meanInflation: number },
): LifeNetWorthPoint[] {
  const out: LifeNetWorthPoint[] = past.map((p) => {
    const y = Number(p.end.slice(0, 4))
    const m = Number(p.end.slice(5, 7))
    return { x: y + m / 12, label: p.end.slice(0, 7), actual: p.netWorth }
  })
  for (const f of fan) {
    const k = o.dollars === 'nominal' ? nominalFactor(f.year, o.baseYear, o.meanInflation) : 1
    out.push({
      x: f.year + 1,
      label: `${f.year} end`,
      p10: f.p10 * k,
      p25: f.p25 * k,
      p50: f.p50 * k,
      p75: f.p75 * k,
      p90: f.p90 * k,
    })
  }
  return out
}

const per = (r: YearRow, dollars: Dollars) => (dollars === 'real' ? 1 / r.price : 1)

/** Income sources by year on one path [RPT-LIFE-2]: wages, Social Security, pensions and other income, withdrawals. */
export function incomeOverLife(rows: readonly YearRow[], dollars: Dollars) {
  return rows.map((r) => {
    const k = per(r, dollars)
    return {
      year: r.year,
      wages: r.earnings * k,
      socialSecurity: (r.ss[0] + r.ss[1]) * k,
      other: r.otherIncome * k,
      required: (r.rmd + r.inheritedDistributions) * k,
      withdrawals: r.withdrawals.reduce((t, w) => t + w, 0) * k,
    }
  })
}

/** Taxes by kind and year on one path [RPT-LIFE-3]. */
export function taxesOverLife(rows: readonly YearRow[], dollars: Dollars) {
  return rows.map((r) => {
    const k = per(r, dollars)
    return {
      year: r.year,
      federal: r.federalTax * k,
      state: r.stateTax * k,
      payroll: r.payrollTax * k,
      irmaa: r.irmaa * k,
    }
  })
}

/** Projected spending by kind and year on one path [RPT-LIFE-5]: living, housing, debts, healthcare and goals. */
export function spendingOverLife(rows: readonly YearRow[], dollars: Dollars) {
  return rows.map((r) => {
    const k = per(r, dollars)
    const goals = (r.goals ?? []).reduce((t, g) => t + g.paid, 0)
    const housing = r.housing ?? 0
    const debts = r.debtPayments ?? 0
    return {
      year: r.year,
      living: Math.max(0, r.expenses - housing - debts - goals) * k,
      housing: housing * k,
      debts: debts * k,
      healthcare: r.healthcare * k,
      goals: goals * k,
    }
  })
}

/** Planned giving by year [RPT-LIFE-6]: charitable expense lines and charitable goals (as paid on the path). */
export function givingOverLife(prep: Prepared, rows: readonly YearRow[], dollars: Dollars) {
  const charity = prep.expenses.filter((e) => e.deductible === 'charity')
  const spread = prep.scenario.healthcare.medicalInflationSpread
  return rows.map((r) => {
    const yi = r.year - prep.baseYear
    const ctx = {
      baseYear: prep.baseYear,
      price: r.price,
      medical: r.price * (1 + spread) ** yi,
      survivorFrom: null,
      survivorFraction: prep.scenario.expenses.survivorFraction,
      scale: prep.scenario.assumptions.expenseScale,
      discretionaryScale: prep.scenario.assumptions.discretionaryScale,
    }
    let lines = 0
    for (const e of charity) lines += expenseForYear(e, r.year, ctx)
    let goals = 0
    for (const [i, g] of (r.goals ?? []).entries()) if (prep.goals[i]?.deductible === 'charity') goals += g.paid
    return { year: r.year, planned: (lines + goals) * per(r, dollars) }
  })
}
