import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import type { RoleId } from '@/ledger/roles/catalog.ts'
import type { HouseholdShape } from '@/ledger/roles/validate.ts'

// Default charts of accounts [FR-LED-8]: categories and accounts for a typical household, with a role on every
// account and a default role on every category [FR-ROLE-6], so a new file starts with no role-map warnings. The
// onboarding answers (P10, FR-HLP-3) pick the variant; the user renames, deletes or adds from there.

export interface ChartCategory {
  /** Unique within the chart; parents refer to it. */
  key: string
  name: string
  acctType: Exclude<AcctTypeStr, 'EQUITY'>
  /** The parent category's key; the type's root when absent. */
  parent?: string
  defaultRole: RoleId
}

export interface ChartAccount {
  name: string
  /** The category's key. */
  category: string
  role: RoleId
  /** Role attributes other than links. */
  attrs?: Record<string, unknown>
  /** Link attributes, by the linked account's name. */
  links?: Record<string, string>
  primary?: boolean
}

export type ChartId = 'single' | 'family' | 'retired' | 'self-employed'

export interface ChartOfAccounts {
  id: ChartId
  label: string
  description: string
  household: HouseholdShape
  categories: ChartCategory[]
  accounts: ChartAccount[]
}

// ---- building blocks ----

const cat = (
  key: string,
  name: string,
  acctType: ChartCategory['acctType'],
  defaultRole: RoleId,
  parent?: string,
): ChartCategory => ({ key, name, acctType, defaultRole, ...(parent ? { parent } : {}) })

const p1 = { owner: 'person1' }
const p2 = { owner: 'person2' }

const bank: ChartCategory[] = [cat('bank', 'Bank', 'ASSET', 'checking')]
const bankAccounts: ChartAccount[] = [
  { name: 'Checking', category: 'bank', role: 'checking', attrs: { owner: 'joint' }, primary: true },
  { name: 'Savings', category: 'bank', role: 'savings', attrs: { owner: 'joint' } },
]
const cards: ChartCategory[] = [cat('cards', 'Credit cards', 'LIABILITY', 'credit-card')]
const cardAccounts: ChartAccount[] = [{ name: 'Credit card', category: 'cards', role: 'credit-card', primary: true }]
const loans: ChartCategory[] = [cat('loans', 'Loans', 'LIABILITY', 'other-liability')]

const investmentIncome: ChartCategory[] = [cat('investIncome', 'Investment income', 'INCOME', 'interest')]
const investmentIncomeAccounts: ChartAccount[] = [
  { name: 'Interest', category: 'investIncome', role: 'interest' },
  { name: 'Dividends', category: 'investIncome', role: 'dividends' },
  { name: 'Capital gains', category: 'investIncome', role: 'capital-gains' },
]
const otherIncome: ChartCategory[] = [cat('otherIncome', 'Other income', 'INCOME', 'other-taxable-income')]
const otherIncomeAccounts: ChartAccount[] = [
  { name: 'Gifts received', category: 'otherIncome', role: 'gifts-received' },
  { name: 'Tax refunds', category: 'otherIncome', role: 'tax-refund' },
]

const taxes: ChartCategory[] = [cat('taxes', 'Taxes', 'EXPENSE', 'federal-income-tax')]
const incomeTaxAccounts: ChartAccount[] = [
  { name: 'Federal income tax', category: 'taxes', role: 'federal-income-tax' },
  { name: 'State income tax', category: 'taxes', role: 'state-income-tax' },
]
/** Payroll taxes for each earner; names carry the person when there are two. */
function payrollTaxes(people: ('person1' | 'person2')[]): ChartAccount[] {
  const suffix = (who: string) => (people.length > 1 ? ` (${who === 'person1' ? 'Person 1' : 'Person 2'})` : '')
  return people.flatMap((who) => [
    {
      name: `Social Security tax${suffix(who)}`,
      category: 'taxes',
      role: 'social-security-tax',
      attrs: { owner: who },
    },
    { name: `Medicare tax${suffix(who)}`, category: 'taxes', role: 'medicare-tax', attrs: { owner: who } },
  ])
}

const food: ChartCategory[] = [cat('food', 'Food', 'EXPENSE', 'essential-living')]
const foodAccounts: ChartAccount[] = [
  { name: 'Groceries', category: 'food', role: 'essential-living' },
  { name: 'Dining out', category: 'food', role: 'discretionary' },
]
const transportation: ChartCategory[] = [cat('transport', 'Transportation', 'EXPENSE', 'essential-living')]
const transportationAccounts: ChartAccount[] = [
  { name: 'Fuel', category: 'transport', role: 'essential-living' },
  { name: 'Car insurance', category: 'transport', role: 'essential-living' },
  { name: 'Car repairs', category: 'transport', role: 'essential-living' },
]
const health: ChartCategory[] = [cat('health', 'Healthcare', 'EXPENSE', 'medical-out-of-pocket')]
const giving: ChartCategory[] = [cat('giving', 'Giving', 'EXPENSE', 'charitable-giving')]
const givingAccounts: ChartAccount[] = [
  { name: 'Charity', category: 'giving', role: 'charitable-giving' },
  { name: 'Gifts', category: 'giving', role: 'gifts-to-people' },
]
const personal: ChartCategory[] = [cat('personal', 'Personal', 'EXPENSE', 'discretionary')]
const personalAccounts: ChartAccount[] = [
  { name: 'Clothing', category: 'personal', role: 'essential-living' },
  { name: 'Phone and internet', category: 'personal', role: 'essential-living' },
  { name: 'Entertainment', category: 'personal', role: 'discretionary' },
  { name: 'Travel', category: 'personal', role: 'discretionary' },
  { name: 'Subscriptions', category: 'personal', role: 'discretionary' },
]
const vehicles: ChartCategory[] = [cat('vehicles', 'Vehicles', 'ASSET', 'vehicle')]
const vehicleAccounts: ChartAccount[] = [{ name: 'Car', category: 'vehicles', role: 'vehicle' }]

/** Owning a home: the home itself, and the costs linked to it. */
const homeCategories: ChartCategory[] = [
  cat('property', 'Property', 'ASSET', 'primary-home'),
  cat('housing', 'Housing', 'EXPENSE', 'home-maintenance'),
]
const homeAccounts: ChartAccount[] = [
  { name: 'Home', category: 'property', role: 'primary-home' },
  { name: 'Property tax', category: 'housing', role: 'property-tax', links: { home: 'Home' } },
  { name: 'Home insurance', category: 'housing', role: 'home-insurance' },
  { name: 'Maintenance and repairs', category: 'housing', role: 'home-maintenance' },
  { name: 'Utilities', category: 'housing', role: 'utilities' },
]

// ---- the variants ----

const single: ChartOfAccounts = {
  id: 'single',
  label: 'Single, working',
  description: 'One adult with a job, renting.',
  household: { adults: 1, stateIncomeTax: true },
  categories: [
    ...bank,
    cat('investments', 'Investments', 'ASSET', 'taxable-brokerage'),
    cat('retirement', 'Retirement', 'ASSET', 'traditional-employer-plan'),
    ...vehicles,
    ...cards,
    ...loans,
    cat('work', 'Work', 'INCOME', 'wages'),
    ...investmentIncome,
    ...otherIncome,
    ...taxes,
    cat('housing', 'Housing', 'EXPENSE', 'rent'),
    ...food,
    ...transportation,
    ...health,
    ...giving,
    ...personal,
  ],
  accounts: [
    ...bankAccounts,
    { name: 'Brokerage', category: 'investments', role: 'taxable-brokerage', attrs: p1 },
    { name: '401(k)', category: 'retirement', role: 'traditional-employer-plan', attrs: p1, links: { job: 'Salary' } },
    { name: 'Roth IRA', category: 'retirement', role: 'roth-ira', attrs: p1 },
    ...vehicleAccounts,
    ...cardAccounts,
    { name: 'Salary', category: 'work', role: 'wages', attrs: p1 },
    { name: 'Employer match', category: 'work', role: 'employer-contributions', links: { job: 'Salary' } },
    ...investmentIncomeAccounts,
    ...otherIncomeAccounts,
    ...incomeTaxAccounts,
    ...payrollTaxes(['person1']),
    { name: 'Rent', category: 'housing', role: 'rent' },
    { name: 'Renters insurance', category: 'housing', role: 'home-insurance' },
    { name: 'Utilities', category: 'housing', role: 'utilities' },
    ...foodAccounts,
    ...transportationAccounts,
    { name: 'Health insurance', category: 'health', role: 'health-insurance', attrs: { preTax: true } },
    { name: 'Medical', category: 'health', role: 'medical-out-of-pocket' },
    ...givingAccounts,
    ...personalAccounts,
  ],
}

const family: ChartOfAccounts = {
  id: 'family',
  label: 'Family, two earners',
  description: 'Two working adults with children, owning a home.',
  household: { adults: 2, stateIncomeTax: true },
  categories: [
    ...bank,
    cat('investments', 'Investments', 'ASSET', 'taxable-brokerage'),
    cat('retirement', 'Retirement', 'ASSET', 'traditional-employer-plan'),
    cat('education', 'Education savings', 'ASSET', 'plan-529'),
    ...homeCategories,
    ...vehicles,
    ...cards,
    ...loans,
    cat('work', 'Work', 'INCOME', 'wages'),
    ...investmentIncome,
    ...otherIncome,
    ...taxes,
    ...food,
    ...transportation,
    ...health,
    cat('kids', 'Children', 'EXPENSE', 'childcare'),
    ...giving,
    ...personal,
  ],
  accounts: [
    ...bankAccounts,
    { name: 'Brokerage', category: 'investments', role: 'taxable-brokerage', attrs: { owner: 'joint' } },
    {
      name: '401(k) (Person 1)',
      category: 'retirement',
      role: 'traditional-employer-plan',
      attrs: p1,
      links: { job: 'Salary (Person 1)' },
    },
    {
      name: '401(k) (Person 2)',
      category: 'retirement',
      role: 'traditional-employer-plan',
      attrs: p2,
      links: { job: 'Salary (Person 2)' },
    },
    { name: 'Roth IRA (Person 1)', category: 'retirement', role: 'roth-ira', attrs: p1 },
    { name: 'Roth IRA (Person 2)', category: 'retirement', role: 'roth-ira', attrs: p2 },
    { name: 'HSA', category: 'retirement', role: 'hsa', attrs: p1 },
    { name: '529 plan', category: 'education', role: 'plan-529', attrs: { beneficiary: 'First child' } },
    ...homeAccounts,
    ...vehicleAccounts,
    ...cardAccounts,
    { name: 'Salary (Person 1)', category: 'work', role: 'wages', attrs: p1 },
    { name: 'Salary (Person 2)', category: 'work', role: 'wages', attrs: p2 },
    {
      name: 'Employer match (Person 1)',
      category: 'work',
      role: 'employer-contributions',
      links: { job: 'Salary (Person 1)' },
    },
    {
      name: 'Employer match (Person 2)',
      category: 'work',
      role: 'employer-contributions',
      links: { job: 'Salary (Person 2)' },
    },
    ...investmentIncomeAccounts,
    ...otherIncomeAccounts,
    ...incomeTaxAccounts,
    ...payrollTaxes(['person1', 'person2']),
    ...foodAccounts,
    ...transportationAccounts,
    { name: 'Health insurance', category: 'health', role: 'health-insurance', attrs: { preTax: true } },
    { name: 'Medical', category: 'health', role: 'medical-out-of-pocket' },
    { name: 'Childcare', category: 'kids', role: 'childcare' },
    { name: 'School and activities', category: 'kids', role: 'tuition' },
    ...givingAccounts,
    ...personalAccounts,
  ],
}

const retired: ChartOfAccounts = {
  id: 'retired',
  label: 'Retired couple',
  description: 'Two retired adults living on Social Security, a pension and savings.',
  household: { adults: 2, stateIncomeTax: true },
  categories: [
    ...bank,
    cat('investments', 'Investments', 'ASSET', 'taxable-brokerage'),
    cat('retirement', 'Retirement', 'ASSET', 'traditional-ira'),
    ...homeCategories,
    ...vehicles,
    ...cards,
    ...loans,
    cat('benefits', 'Retirement income', 'INCOME', 'social-security-benefits'),
    ...investmentIncome,
    ...otherIncome,
    ...taxes,
    ...food,
    ...transportation,
    cat('health', 'Healthcare', 'EXPENSE', 'medicare-premiums'),
    ...giving,
    ...personal,
  ],
  accounts: [
    ...bankAccounts,
    { name: 'Brokerage', category: 'investments', role: 'taxable-brokerage', attrs: { owner: 'joint' } },
    { name: 'Traditional IRA (Person 1)', category: 'retirement', role: 'traditional-ira', attrs: p1 },
    { name: 'Traditional IRA (Person 2)', category: 'retirement', role: 'traditional-ira', attrs: p2 },
    { name: 'Roth IRA (Person 1)', category: 'retirement', role: 'roth-ira', attrs: p1 },
    { name: 'Roth IRA (Person 2)', category: 'retirement', role: 'roth-ira', attrs: p2 },
    ...homeAccounts,
    ...vehicleAccounts,
    ...cardAccounts,
    { name: 'Social Security (Person 1)', category: 'benefits', role: 'social-security-benefits', attrs: p1 },
    { name: 'Social Security (Person 2)', category: 'benefits', role: 'social-security-benefits', attrs: p2 },
    { name: 'Pension', category: 'benefits', role: 'pension', attrs: p1 },
    ...investmentIncomeAccounts,
    ...otherIncomeAccounts,
    ...incomeTaxAccounts,
    ...foodAccounts,
    ...transportationAccounts,
    { name: 'Medicare premiums (Person 1)', category: 'health', role: 'medicare-premiums', attrs: p1 },
    { name: 'Medicare premiums (Person 2)', category: 'health', role: 'medicare-premiums', attrs: p2 },
    { name: 'Supplemental insurance', category: 'health', role: 'health-insurance' },
    { name: 'Medical', category: 'health', role: 'medical-out-of-pocket' },
    ...givingAccounts,
    ...personalAccounts,
  ],
}

const selfEmployed: ChartOfAccounts = {
  id: 'self-employed',
  label: 'Self-employed',
  description: 'One self-employed adult with a business, renting.',
  household: { adults: 1, stateIncomeTax: true },
  categories: [
    ...bank,
    cat('investments', 'Investments', 'ASSET', 'taxable-brokerage'),
    cat('retirement', 'Retirement', 'ASSET', 'sep-ira'),
    ...vehicles,
    ...cards,
    ...loans,
    cat('business', 'Business', 'INCOME', 'self-employment-income'),
    ...investmentIncome,
    ...otherIncome,
    cat('taxes', 'Taxes', 'EXPENSE', 'federal-income-tax'),
    cat('businessCosts', 'Business costs', 'EXPENSE', 'business-expense'),
    cat('housing', 'Housing', 'EXPENSE', 'rent'),
    ...food,
    ...transportation,
    ...health,
    ...giving,
    ...personal,
  ],
  accounts: [
    ...bankAccounts,
    { name: 'Brokerage', category: 'investments', role: 'taxable-brokerage', attrs: p1 },
    { name: 'SEP IRA', category: 'retirement', role: 'sep-ira', attrs: p1, links: { business: 'Business income' } },
    { name: 'Roth IRA', category: 'retirement', role: 'roth-ira', attrs: p1 },
    ...vehicleAccounts,
    ...cardAccounts,
    { name: 'Business income', category: 'business', role: 'self-employment-income', attrs: p1 },
    ...investmentIncomeAccounts,
    ...otherIncomeAccounts,
    ...incomeTaxAccounts,
    { name: 'Self-employment tax', category: 'taxes', role: 'self-employment-tax', attrs: p1 },
    { name: 'Estimated tax, federal', category: 'taxes', role: 'estimated-tax-federal' },
    { name: 'Estimated tax, state', category: 'taxes', role: 'estimated-tax-state' },
    {
      name: 'Supplies and software',
      category: 'businessCosts',
      role: 'business-expense',
      links: { business: 'Business income' },
    },
    {
      name: 'Business travel',
      category: 'businessCosts',
      role: 'business-expense',
      links: { business: 'Business income' },
    },
    {
      name: 'Health insurance',
      category: 'businessCosts',
      role: 'self-employed-health-insurance',
      links: { business: 'Business income' },
    },
    { name: 'Rent', category: 'housing', role: 'rent' },
    { name: 'Renters insurance', category: 'housing', role: 'home-insurance' },
    { name: 'Utilities', category: 'housing', role: 'utilities' },
    ...foodAccounts,
    ...transportationAccounts,
    { name: 'Medical', category: 'health', role: 'medical-out-of-pocket' },
    ...givingAccounts,
    ...personalAccounts,
  ],
}

export const charts: readonly ChartOfAccounts[] = [single, family, retired, selfEmployed]

export function chartById(id: ChartId): ChartOfAccounts {
  return charts.find((c) => c.id === id)!
}

/**
 * The chart with the adults' names in its account names ("Salary (Alex)" for "Salary (Person 1)"), and in the
 * links that name those accounts. Unnamed adults keep "Person 1" and "Person 2".
 */
export function withPeopleNames(chart: ChartOfAccounts, names: { person1: string; person2: string }): ChartOfAccounts {
  const rename = (text: string) =>
    text.replace(/\(Person 1\)/g, `(${names.person1})`).replace(/\(Person 2\)/g, `(${names.person2})`)
  return {
    ...chart,
    accounts: chart.accounts.map((a) => ({
      ...a,
      name: rename(a.name),
      ...(a.links ? { links: Object.fromEntries(Object.entries(a.links).map(([k, v]) => [k, rename(v)])) } : {}),
    })),
  }
}
