import type { Account } from '../../ledger/accounts/Account.ts'
import type { AcctTypeStr } from '../../ledger/accounts/AcctType.ts'
import type { BudgetLineBody } from '../../ledger/budget/BudgetLine.ts'
import type { Pattern } from '../../ledger/budget/pattern.ts'
import type { Months } from '../../ledger/budget/rollup.ts'
import type { RoleId } from '../../ledger/roles/catalog.ts'
import { daysInMonth, toDay } from './calendar.ts'
import { amountOn, recurringOccurrences } from './patterns.ts'

// Starting a budget [FR-BUD-12, FR-BUD-1, D: OQ-BUD-13, D: OQ-BUD-14, D: OQ-BUD-19]: from last year's budget rolled
// forward, from last year's actuals (monthly averages or the same months), from a template for the household's life
// stage, or blank. Next year's draft starts from this year's forecast and the year after's from next year's draft:
// both are a roll-forward, the first with each line scaled to its forecast. Amounts are integer cents.

type Body = Omit<BudgetLineBody, 'description'> & { description: string }

const inflate = (cents: number, factor: number) => Math.round(cents * factor)

/** A date moved by whole years, keeping its month and day (February 29 becomes the 28th). */
function shiftYears(iso: string, years: number): string {
  const y = Number(iso.slice(0, 4)) + years
  const m = Number(iso.slice(5, 7))
  const d = Math.min(Number(iso.slice(8, 10)), daysInMonth(y, m))
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * A pattern for a later year: dated limits move by the years between; a recurring line's amount becomes what it was at
 * the end of the old year (its steps are behind it) and its anchor stays, so a biweekly schedule keeps its Fridays;
 * amounts grow by the factor, except loan payments (a fixed payment) and percentages. Null when the line has nothing
 * left to budget: a one-time line, or a recurring line whose schedule ended.
 */
export function rollPattern(p: Pattern, fromYear: number, toYear: number, factor: number): Pattern | null {
  const years = toYear - fromYear
  switch (p.kind) {
    case 'one-time':
      return null
    case 'recurring': {
      // A start-and-end window within the year (summer camp, daycare from September) moves with the year; an end on
      // its own is when the line stops, so it stays, and a line that has stopped is dropped.
      const window = p.start !== undefined
      const { steps: _steps, ...rest } = p
      const rolled: Extract<Pattern, { kind: 'recurring' }> = {
        ...rest,
        amount: inflate(amountOn(p, toDay(fromYear, 12, 31)), factor),
        ...(window ? { start: shiftYears(p.start!, years) as never } : {}),
        ...(window && p.end !== undefined ? { end: shiftYears(p.end, years) as never } : {}),
      }
      return recurringOccurrences(rolled, toDay(toYear, 1, 1), toDay(toYear, 12, 31)).length > 0 ? rolled : null
    }
    case 'seasonal':
      return p.monthly
        ? { ...p, monthly: p.monthly.map((v) => inflate(v, factor)) }
        : { ...p, annual: inflate(p.annual ?? 0, factor) }
    case 'irregular':
      return { ...p, annual: inflate(p.annual, factor) }
    case 'percentage':
    case 'loan-payment':
      return p
  }
}

/** Last year's budget rolled forward [FR-BUD-12]: the same lines, dates moved, amounts raised by `inflation`. */
export function rollForward(lines: readonly Body[], fromYear: number, toYear: number, inflation = 0): Body[] {
  const factor = (1 + inflation) ** (toYear - fromYear)
  return lines.flatMap((l) => {
    // A goal's line is that year's spending on the goal; the goal offers next year's (P15.8).
    if (l.goalId) return []
    const pattern = rollPattern(l.pattern, fromYear, toYear, factor)
    return pattern ? [{ ...l, pattern }] : []
  })
}

/**
 * Next year's draft from this year's forecast [FR-BUD-1, FR-BUD-18]: each line rolled forward with its amounts scaled
 * by its forecast against its budget for the year, so a line running 10% over starts 10% higher. Lines with no budget
 * keep their amounts.
 */
export function fromForecast(
  lines: readonly (Body & { id: string })[],
  budgeted: ReadonlyMap<string, number>,
  forecast: ReadonlyMap<string, number>,
  fromYear: number,
  inflation = 0,
): Body[] {
  return lines.flatMap(({ id, ...l }) => {
    if (l.goalId) return []
    const b = budgeted.get(id) ?? 0
    const ratio = b > 0 ? (forecast.get(id) ?? b) / b : 1
    const pattern = rollPattern(l.pattern, fromYear, fromYear + 1, ratio * (1 + inflation))
    return pattern ? [{ ...l, pattern }] : []
  })
}

/**
 * A budget from last year's actuals by account [FR-BUD-12, D: OQ-BUD-13]: each income and expense account with
 * activity gets a line, either its monthly average (a monthly line on the 1st) or the same months as last year (a
 * seasonal line). Detecting recurring patterns comes later. Asset and liability movements are transfers more often
 * than plans, so they're left for the user.
 */
export function fromActuals(
  actuals: ReadonlyMap<string, Months>,
  accounts: readonly Pick<Account, 'id' | 'acctType'>[],
  mode: 'average' | 'same-month',
  year: number,
): Body[] {
  const types: readonly AcctTypeStr[] = ['INCOME', 'EXPENSE']
  return accounts.flatMap((a) => {
    const months = actuals.get(a.id as string)
    if (!types.includes(a.acctType) || !months) return []
    const clean = months.map((v) => Math.max(0, v))
    const total = clean.reduce((s, v) => s + v, 0)
    if (total === 0) return []
    const pattern: Pattern =
      mode === 'average'
        ? {
            kind: 'recurring',
            amount: Math.round(total / 12),
            frequency: { unit: 'month', every: 1 },
            anchor: `${year}-01-01` as never,
          }
        : { kind: 'seasonal', monthly: clean }
    return [{ acctId: a.id, description: '', pattern }]
  })
}

/** A starting budget for a life stage [FR-BUD-12]: lines by role, with typical amounts the user then adjusts. */
export interface BudgetTemplate {
  id: string
  label: string
  description: string
  lines: { role: RoleId; description: string; pattern: (year: number) => Pattern }[]
}

const monthly =
  (amount: number) =>
  (year: number): Pattern => ({
    kind: 'recurring',
    amount,
    frequency: { unit: 'month', every: 1 },
    anchor: `${year}-01-01` as never,
  })
const biweekly =
  (amount: number) =>
  (year: number): Pattern => ({
    kind: 'recurring',
    amount,
    frequency: { unit: 'week', every: 2 },
    anchor: `${year}-01-01` as never,
  })
const yearly =
  (amount: number, month: number) =>
  (year: number): Pattern => ({
    kind: 'recurring',
    amount,
    frequency: { unit: 'year', every: 1 },
    anchor: `${year}-${String(month).padStart(2, '0')}-01` as never,
  })
const seasonal = (annual: number, profile: string) => (): Pattern => ({ kind: 'seasonal', annual, profile })
const irregular = (annual: number) => (): Pattern => ({ kind: 'irregular', annual })

export const budgetTemplates: readonly BudgetTemplate[] = [
  {
    id: 'renting',
    label: 'Working and renting',
    description: 'A paycheck, rent, utilities, food and some fun.',
    lines: [
      { role: 'wages', description: 'Paycheck', pattern: biweekly(200_000) },
      { role: 'rent', description: 'Rent', pattern: monthly(150_000) },
      { role: 'utilities', description: 'Utilities', pattern: seasonal(180_000, 'Heating') },
      { role: 'essential-living', description: 'Groceries and essentials', pattern: monthly(60_000) },
      { role: 'discretionary', description: 'Dining and fun', pattern: monthly(30_000) },
      { role: 'gifts-to-people', description: 'Gifts', pattern: seasonal(80_000, 'Holidays') },
    ],
  },
  {
    id: 'family-homeowner',
    label: 'A family with a mortgage',
    description: 'Two paychecks, a mortgage, childcare, giving and home upkeep.',
    lines: [
      { role: 'wages', description: 'Paychecks', pattern: biweekly(400_000) },
      { role: 'mortgage', description: 'Mortgage', pattern: () => ({ kind: 'loan-payment', day: 1 }) },
      { role: 'property-tax', description: 'Property tax', pattern: yearly(400_000, 1) },
      { role: 'home-insurance', description: 'Home insurance', pattern: yearly(180_000, 3) },
      { role: 'utilities', description: 'Utilities', pattern: seasonal(360_000, 'Heating') },
      { role: 'home-maintenance', description: 'Repairs and upkeep', pattern: irregular(300_000) },
      { role: 'childcare', description: 'Childcare', pattern: monthly(120_000) },
      { role: 'essential-living', description: 'Groceries and essentials', pattern: monthly(120_000) },
      {
        role: 'charitable-giving',
        description: 'Giving',
        pattern: () => ({ kind: 'percentage', rate: 0.1, base: 'gross-income' }),
      },
      { role: 'discretionary', description: 'Fun', pattern: monthly(50_000) },
    ],
  },
  {
    id: 'retired',
    label: 'Retired',
    description: 'Social Security and a pension, Medicare, health costs and travel.',
    lines: [
      { role: 'social-security-benefits', description: 'Social Security', pattern: monthly(350_000) },
      { role: 'pension', description: 'Pension', pattern: monthly(150_000) },
      { role: 'medicare-premiums', description: 'Medicare premiums', pattern: monthly(40_000) },
      { role: 'medical-out-of-pocket', description: 'Doctor and pharmacy', pattern: irregular(300_000) },
      { role: 'essential-living', description: 'Groceries and essentials', pattern: monthly(90_000) },
      { role: 'discretionary', description: 'Travel and fun', pattern: seasonal(800_000, 'Cooling') },
      { role: 'gifts-to-people', description: 'Gifts', pattern: seasonal(150_000, 'Holidays') },
    ],
  },
]

/**
 * A template's lines on the household's accounts: each line goes to the first account with its role. Roles no account
 * has yet are returned as missing, so the user can give an account the role (Setup › Role map) and start again.
 */
export function fromTemplate(
  template: BudgetTemplate,
  accounts: readonly Pick<Account, 'id' | 'role'>[],
  year: number,
): { lines: Body[]; missing: RoleId[] } {
  const lines: Body[] = []
  const missing: RoleId[] = []
  for (const t of template.lines) {
    const account = accounts.find((a) => a.role === t.role)
    if (!account) missing.push(t.role)
    else lines.push({ acctId: account.id, description: t.description, pattern: t.pattern(year) })
  }
  return { lines, missing }
}
