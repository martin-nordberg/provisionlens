import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { LabeledRange } from '@/ledger/reports/columns.ts'
import type { Drill, Ledger, ReportRow, ReportSection } from '@/ledger/reports/grouping.ts'
import { type RoleId, roleCatalog, type TaxMeaning } from '@/ledger/roles/catalog.ts'
import type { RangeTotal } from '@/ledger/services/reports/IReportQrySvc.ts'

// Tax summary, cash flow, savings rate and debt [RPT-LED-13 to RPT-LED-16, D: OQ-RPT-6], read from roles, never from
// names [FR-ROLE-7]. Amounts are cents. "Adjustments" are transactions with an entry against Net Worth (opening
// balances and revaluations): they change balances without money moving, so cash flow and saving leave them out.

const debitNormal = (t: AcctTypeStr) => t === 'ASSET' || t === 'EXPENSE'
const role = (a: Account) => roleCatalog[a.role as RoleId]

/** Each account's amount per column in its normal direction, without (or only) adjustments. */
export function flowAmounts(
  totals: readonly RangeTotal[],
  accounts: readonly Account[],
  columns: number,
  which: 'flows' | 'adjustments' | 'all' = 'flows',
): Map<string, number[]> {
  const type = new Map(accounts.map((a) => [a.id as string, a.acctType]))
  const out = new Map<string, number[]>()
  for (const t of totals) {
    if (which === 'flows' && t.adjustment) continue
    if (which === 'adjustments' && !t.adjustment) continue
    const acctType = type.get(t.acctId)
    if (!acctType) continue
    let v = out.get(t.acctId)
    if (!v) {
      v = new Array<number>(columns).fill(0)
      out.set(t.acctId, v)
    }
    v[t.col]! += debitNormal(acctType) ? t.debit - t.credit : t.credit - t.debit
  }
  return out
}

const zero = (n: number) => new Array<number>(n).fill(0)
const add = (a: number[], b: readonly number[]) => a.map((v, i) => v + (b[i] ?? 0))

// ---- Tax summary [RPT-LED-13] ----

interface TaxLine {
  id: string
  label: string
  /** Accounts whose role is one of these, or whose role has one of these tax meanings. */
  roles?: readonly RoleId[]
  meanings?: readonly TaxMeaning[]
}

const taxSections: { id: string; heading: string; lines: TaxLine[] }[] = [
  {
    id: 'tax-income',
    heading: 'Income',
    lines: [
      { id: 'wages', label: 'Wages', meanings: ['wages'] },
      { id: 'se', label: 'Self-employment income', meanings: ['self-employment-income'] },
      { id: 'interest', label: 'Interest', meanings: ['interest'] },
      { id: 'dividends', label: 'Dividends', meanings: ['dividends'] },
      { id: 'gains', label: 'Capital gains', meanings: ['capital-gains'] },
      { id: 'ss', label: 'Social Security benefits', meanings: ['social-security-benefits'] },
      { id: 'pension', label: 'Pensions and annuities', meanings: ['pension'] },
      { id: 'other', label: 'Other taxable income', meanings: ['taxable-other'] },
      { id: 'nontaxable', label: 'Non-taxable income (employer contributions, gifts)', meanings: ['non-taxable'] },
    ],
  },
  {
    id: 'tax-paid',
    heading: 'Taxes paid',
    lines: [
      { id: 'fed', label: 'Federal income tax withheld', meanings: ['withheld-federal'] },
      { id: 'state', label: 'State income tax withheld', meanings: ['withheld-state'] },
      { id: 'sstax', label: 'Social Security tax', meanings: ['social-security-tax'] },
      { id: 'medicare', label: 'Medicare tax', meanings: ['medicare-tax'] },
      { id: 'setax', label: 'Self-employment tax', meanings: ['self-employment-tax'] },
      { id: 'estfed', label: 'Estimated federal tax', meanings: ['estimated-federal'] },
      { id: 'eststate', label: 'Estimated state tax', meanings: ['estimated-state'] },
    ],
  },
  {
    id: 'tax-deductions',
    heading: 'Deductions and credits',
    lines: [
      { id: 'giving', label: 'Deductible giving', roles: ['charitable-giving'] },
      { id: 'mortint', label: 'Mortgage interest', roles: ['mortgage-interest'] },
      { id: 'proptax', label: 'Property tax', roles: ['property-tax', 'personal-property-tax'] },
      { id: 'medical', label: 'Medical expenses', roles: ['medical-out-of-pocket', 'medicare-premiums'] },
      { id: 'sli', label: 'Student loan interest', roles: ['student-loan-interest'] },
      { id: 'sehi', label: 'Self-employed health insurance', roles: ['self-employed-health-insurance'] },
      { id: 'business', label: 'Business expenses', meanings: ['business-expense'] },
      { id: 'childcare', label: 'Childcare (for the credit)', roles: ['childcare'] },
      { id: 'tuition', label: 'Tuition (for credits)', roles: ['tuition'] },
      { id: 'hsa', label: 'HSA contributions', roles: ['hsa'] },
    ],
  },
]

const inLine = (line: TaxLine, a: Account) =>
  (line.roles?.includes(a.role as RoleId) ?? false) || (line.meanings?.includes(role(a)?.tax ?? 'none') ?? false)

/**
 * The year's totals by tax role, as report sections: each line a group with its accounts under it. HSA
 * contributions are the money put into HSA accounts (debits, not counting revaluations); being part of a balance
 * rather than a flow in one account, they don't drill down. Lines with no accounts are left out.
 */
export function taxSummary(ledger: Ledger, totals: readonly RangeTotal[], columns: number): ReportSection[] {
  const amounts = flowAmounts(totals, ledger.accounts, columns, 'all')
  const contributions = new Map<string, number[]>()
  for (const t of totals) {
    if (t.adjustment) continue
    const a = ledger.accounts.find((x) => x.id === t.acctId)
    if (a?.role !== 'hsa') continue
    const v = contributions.get(a.id) ?? zero(columns)
    v[t.col]! += t.debit
    contributions.set(a.id, v)
  }
  return taxSections.map((section) => {
    const rows: ReportRow[] = []
    let totals = zero(columns)
    for (const line of section.lines) {
      const accts = ledger.accounts
        .filter((a) => (line.id === 'hsa' ? a.acctType === 'ASSET' : a.acctType !== 'ASSET') && inLine(line, a))
        .map((a) => ({ a, path: accountCategoryPath(a, ledger.categories) }))
        .sort((x, y) => x.path.localeCompare(y.path))
      if (accts.length === 0) continue
      const hsa = line.id === 'hsa'
      const children: ReportRow[] = accts.map(({ a, path }) => ({
        id: `${line.id}:${a.id}`,
        label: path,
        depth: 1,
        kind: 'account',
        values: [...((hsa ? contributions : amounts).get(a.id) ?? zero(columns))],
        drill: { acctIds: hsa ? [] : [a.id] },
        hasChildren: false,
      }))
      const values = children.reduce((s, c) => add(s, c.values), zero(columns))
      const drill: Drill = { acctIds: hsa ? [] : accts.map(({ a }) => a.id) }
      rows.push(
        { id: line.id, label: line.label, depth: 0, kind: 'group', values, drill, hasChildren: true },
        ...children,
      )
      totals = add(totals, values)
    }
    return { id: section.id, heading: section.heading, rows, totals, drill: { acctIds: [] } }
  })
}

// ---- Cash flow [RPT-LED-14] and savings rate [RPT-LED-15] ----

export type AssetGroup = 'cash' | 'investments' | 'property'
export type LiabilityGroup = 'loans' | 'cards'

export function assetGroup(a: Account): AssetGroup {
  const section = role(a)?.section
  if (section === 'Asset: cash') return 'cash'
  if (section === 'Asset: investments') return 'investments'
  return 'property' // property, money owed, and accounts still in the generic role
}

/** Loans have payments; cards and other liabilities revolve. */
export function liabilityGroup(a: Account): LiabilityGroup {
  return role(a)?.budget.loanPayment ? 'loans' : 'cards'
}

export interface CashFlowLine {
  id: string
  label: string
  values: number[]
  drill?: Drill
  /** A subtotal or total line. */
  total?: boolean
  /** Indented under "where it went". */
  part?: boolean
}

/**
 * The cash flow statement: income and spending, then where the difference went — into cash, investments and
 * property, and toward loans and cards — which adds up to it, and money moved between asset accounts.
 * Adjustments (revaluations, opening balances) aren't cash flow and are left out.
 */
export function cashFlow(
  ledger: Ledger,
  totals: readonly RangeTotal[],
  transfers: readonly number[],
  columns: number,
): CashFlowLine[] {
  const flows = flowAmounts(totals, ledger.accounts, columns)
  const sum = (pick: (a: Account) => boolean, sign = 1) => {
    const accts = ledger.accounts.filter(pick)
    const values = accts.reduce(
      (s, a) =>
        add(
          s,
          (flows.get(a.id) ?? zero(columns)).map((v) => sign * v),
        ),
      zero(columns),
    )
    return { values, drill: { acctIds: accts.map((a) => a.id as string) } }
  }
  const income = sum((a) => a.acctType === 'INCOME')
  const spending = sum((a) => a.acctType === 'EXPENSE')
  const asset = (g: AssetGroup) => sum((a) => a.acctType === 'ASSET' && assetGroup(a) === g)
  // A liability's flow in its normal direction is new borrowing; paying it down is the opposite.
  const debt = (g: LiabilityGroup) => sum((a) => a.acctType === 'LIABILITY' && liabilityGroup(a) === g, -1)
  const net = income.values.map((v, i) => v - spending.values[i]!)
  const parts: CashFlowLine[] = [
    { id: 'cash', label: 'Added to cash (checking, savings)', ...asset('cash'), part: true },
    { id: 'investments', label: 'Saved in investments', ...asset('investments'), part: true },
    { id: 'property', label: 'Put into property and other assets', ...asset('property'), part: true },
    { id: 'loans', label: 'Loan principal paid', ...debt('loans'), part: true },
    { id: 'cards', label: 'Credit cards and other debts paid down', ...debt('cards'), part: true },
  ]
  return [
    { id: 'income', label: 'Income', ...income },
    { id: 'spending', label: 'Spending', ...spending },
    { id: 'net', label: 'Net income (income − spending)', values: net, total: true },
    ...parts,
    {
      id: 'went',
      label: 'Total (equals net income)',
      values: parts.reduce((s, p) => add(s, p.values), zero(columns)),
      total: true,
    },
    { id: 'transfers', label: 'Moved between asset accounts', values: [...transfers] },
  ]
}

/** Payroll and income taxes: what's taken out before take-home pay. */
const incomeTaxMeanings: ReadonlySet<TaxMeaning> = new Set([
  'withheld-federal',
  'withheld-state',
  'social-security-tax',
  'medicare-tax',
  'self-employment-tax',
  'estimated-federal',
  'estimated-state',
])

export interface SavingsPoint {
  label: string
  /** All income, including employer contributions. */
  gross: number
  /** Gross income less income and payroll taxes. */
  afterTax: number
  /** Money into asset accounts (cash, investments, property), not counting revaluations. */
  saving: number
  /** Debt paid down (loans and cards), net of new borrowing. */
  principal: number
  /** (saving + principal) / gross, or null without income. */
  rateOfGross: number | null
  rateOfAfterTax: number | null
}

/**
 * The savings rate: saving plus principal paid, as a share of gross and of after-tax income. Since every dollar of
 * income is spent, saved or used to pay down debt, saving plus principal is net income (leaving out adjustments).
 */
export function savingsRate(
  ledger: Ledger,
  totals: readonly RangeTotal[],
  ranges: readonly LabeledRange[],
): SavingsPoint[] {
  const n = ranges.length
  const flows = flowAmounts(totals, ledger.accounts, n)
  const of = (pick: (a: Account) => boolean, sign = 1) =>
    ledger.accounts.filter(pick).reduce(
      (s, a) =>
        add(
          s,
          (flows.get(a.id) ?? zero(n)).map((v) => sign * v),
        ),
      zero(n),
    )
  const gross = of((a) => a.acctType === 'INCOME')
  const taxes = of((a) => a.acctType === 'EXPENSE' && incomeTaxMeanings.has(role(a)?.tax ?? 'none'))
  const saving = of((a) => a.acctType === 'ASSET')
  const principal = of((a) => a.acctType === 'LIABILITY', -1)
  return ranges.map((r, i) => {
    const kept = saving[i]! + principal[i]!
    const afterTax = gross[i]! - taxes[i]!
    return {
      label: r.label,
      gross: gross[i]!,
      afterTax,
      saving: saving[i]!,
      principal: principal[i]!,
      rateOfGross: gross[i]! > 0 ? kept / gross[i]! : null,
      rateOfAfterTax: afterTax > 0 ? kept / afterTax : null,
    }
  })
}

// ---- Debt summary [RPT-LED-16] ----

export interface DebtRow {
  acctId: string
  label: string
  /** The balance at the end of the last month, cents owed. */
  balance: number
  /** The highest month-end balance in the span. */
  peak: number
  /** How much of the peak has been paid off, 0–1; null without a peak. */
  paidOff: number | null
  /** Interest paid in each year, from the interest accounts linked to this loan. */
  interest: number[]
  /** Those interest accounts. */
  interestAcctIds: string[]
  /** Month-end balances, for the chart. */
  balances: number[]
}

/**
 * Every liability's balance, payoff progress against its highest balance in the span, and interest paid by year.
 * `monthTotals` are for netWorthRanges(months); `yearTotals` for the years shown.
 */
export function debtSummary(
  ledger: Ledger,
  monthTotals: readonly RangeTotal[],
  months: readonly LabeledRange[],
  yearTotals: readonly RangeTotal[],
  years: number,
): DebtRow[] {
  const monthly = flowAmounts(monthTotals, ledger.accounts, months.length + 1, 'all')
  const yearly = flowAmounts(yearTotals, ledger.accounts, years, 'all')
  return ledger.accounts
    .filter((a) => a.acctType === 'LIABILITY')
    .map((a) => {
      const changes = monthly.get(a.id) ?? zero(months.length + 1)
      let balance = changes[0]!
      const balances = months.map((_, i) => (balance += changes[i + 1]!))
      const peak = Math.max(0, ...balances)
      const interestAccts = ledger.accounts.filter(
        (x) => x.acctType === 'EXPENSE' && (x.roleAttrs as Record<string, unknown>)?.loan === a.id,
      )
      return {
        acctId: a.id,
        label: accountCategoryPath(a, ledger.categories),
        balance: balances.at(-1) ?? 0,
        peak,
        paidOff: peak > 0 ? (peak - (balances.at(-1) ?? 0)) / peak : null,
        interest: interestAccts.reduce((s, x) => add(s, yearly.get(x.id) ?? zero(years)), zero(years)),
        interestAcctIds: interestAccts.map((x) => x.id as string),
        balances,
      }
    })
    .filter((d) => d.peak > 0 || d.balance !== 0)
    .sort((x, y) => y.balance - x.balance || x.label.localeCompare(y.label))
}
