import { z } from 'zod'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { Cents } from '@/ledger/core/money.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'

// Paycheck templates [FR-LED-10, D: OQ-LED-6, D: OQ-ROLE-6]. A paycheck is one split transaction: gross pay as
// income, entries for what's withheld (taxes, retirement contributions, HSA, insurance premiums), and net pay to
// the deposit account. Employer contributions are income too, paid into the plan. Net-only paychecks aren't
// supported, since tax estimates, contributions and the savings rate need the gross.
//
// A template is a role attribute of its wages account (FR-ROLE-5), so it travels in the change log with the
// account and is undone like any other edit. Amounts are cents.

const acctRef = z.string().min(1)

/**
 * How often the paycheck comes [P15.7, Q18]: with gross pay, it makes the plan's salary. Templates saved before it
 * existed have none; the plan then reads it from the budget's line for the wages account.
 */
export const PayFrequency = z.enum(['weekly', 'biweekly', 'semimonthly', 'monthly'])
export type PayFrequency = z.infer<typeof PayFrequency>

export const PAYCHECKS_PER_YEAR: Record<PayFrequency, number> = {
  weekly: 52,
  biweekly: 26,
  semimonthly: 24,
  monthly: 12,
}

export const PAY_FREQUENCY_LABELS: Record<PayFrequency, string> = {
  weekly: 'Weekly',
  biweekly: 'Every two weeks',
  semimonthly: 'Twice a month',
  monthly: 'Monthly',
}

export const paycheckSchema = z.strictObject({
  /** Gross pay per paycheck. */
  gross: z.int().min(1),
  frequency: PayFrequency.optional(),
  /** Where net pay goes, usually checking. */
  deposit: acctRef,
  /** Withheld from pay: each amount goes to its account (a tax expense, a 401(k), an HSA, a premium). */
  deductions: z.array(z.strictObject({ acctId: acctRef, amount: z.int().min(0) })).max(40),
  /** Employer contributions: income to `incomeAcctId`, paid into `planAcctId`. */
  employer: z.array(z.strictObject({ incomeAcctId: acctRef, planAcctId: acctRef, amount: z.int().min(0) })).max(10),
})

export type Paycheck = z.infer<typeof paycheckSchema>

export interface PaycheckAccount {
  id: string
  name: string
  acctType: AcctTypeStr
  role: string
}

/** Net pay: gross less every deduction. */
export function netPay(p: Paycheck): Cents {
  return (p.gross - p.deductions.reduce((sum, d) => sum + d.amount, 0)) as Cents
}

/** Why a template can't be entered, as sentences; empty when it's fine. */
export function paycheckProblems(p: Paycheck, accounts: readonly PaycheckAccount[]): string[] {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const problems: string[] = []
  if (netPay(p) < 0) problems.push('The deductions are more than the gross pay.')
  const deposit = byId.get(p.deposit)
  if (!deposit) problems.push('The deposit account no longer exists.')
  else if (deposit.acctType !== 'ASSET') problems.push(`Net pay can only go to an asset account, not ${deposit.name}.`)
  for (const d of p.deductions) if (!byId.has(d.acctId)) problems.push('A deduction’s account no longer exists.')
  for (const e of p.employer) {
    const income = byId.get(e.incomeAcctId)
    const plan = byId.get(e.planAcctId)
    if (!income || !plan) problems.push('An employer contribution’s account no longer exists.')
    else {
      if (income.acctType !== 'INCOME') problems.push(`Employer contributions are income, but ${income.name} isn’t.`)
      if (plan.acctType !== 'ASSET') problems.push(`Employer contributions go into an asset account, not ${plan.name}.`)
    }
  }
  return problems
}

/** The paycheck's entries, in order: gross, deductions, net pay, then employer contributions. Zero lines are left out. */
export function paycheckEntries(wagesAcctId: string, p: Paycheck): { acctId: string; debit: number; credit: number }[] {
  const entries = [{ acctId: wagesAcctId, debit: 0, credit: p.gross }]
  for (const d of p.deductions) if (d.amount > 0) entries.push({ acctId: d.acctId, debit: d.amount, credit: 0 })
  const net = netPay(p)
  if (net > 0) entries.push({ acctId: p.deposit, debit: net, credit: 0 })
  for (const e of p.employer) {
    if (e.amount <= 0) continue
    entries.push({ acctId: e.planAcctId, debit: e.amount, credit: 0 })
    entries.push({ acctId: e.incomeAcctId, debit: 0, credit: e.amount })
  }
  return entries
}

/** What a paycheck adds up to, by role [FR-ROLE-7]: the savings rate's inputs and what's withheld. */
export interface PaycheckSummary {
  /** Gross pay plus employer contributions: "gross income" for percentage budget lines (FR-BUD-22). */
  grossIncome: Cents
  gross: Cents
  employerContributions: Cents
  /** Withheld into retirement, HSA and other investment accounts. */
  employeeContributions: Cents
  /** Withheld for income and payroll taxes. */
  taxes: Cents
  /** Everything else withheld (insurance premiums and so on). */
  otherDeductions: Cents
  net: Cents
}

const taxMeanings = new Set(['withheld-federal', 'withheld-state', 'social-security-tax', 'medicare-tax'])

export function paycheckSummary(p: Paycheck, accounts: readonly PaycheckAccount[]): PaycheckSummary {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  let employeeContributions = 0
  let taxes = 0
  let otherDeductions = 0
  for (const d of p.deductions) {
    const acct = byId.get(d.acctId)
    const role = acct ? roleCatalog[acct.role as RoleId] : undefined
    if (acct?.acctType === 'ASSET') employeeContributions += d.amount
    else if (role && taxMeanings.has(role.tax)) taxes += d.amount
    else otherDeductions += d.amount
  }
  const employerContributions = p.employer.reduce((sum, e) => sum + e.amount, 0)
  return {
    grossIncome: (p.gross + employerContributions) as Cents,
    gross: p.gross as Cents,
    employerContributions: employerContributions as Cents,
    employeeContributions: employeeContributions as Cents,
    taxes: taxes as Cents,
    otherDeductions: otherDeductions as Cents,
    net: netPay(p),
  }
}

/** A deposit of `cents` matches a template whose net pay is exactly that (offered as the paycheck on import, P3.6). */
export function matchesNetPay(p: Paycheck, cents: number): boolean {
  return netPay(p) === cents
}
