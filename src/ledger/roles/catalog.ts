import { z } from 'zod'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'

// The role catalog [FR-ROLE-1, FR-ROLE-2, FR-ROLE-4, FR-LED-7; D: OQ-ROLE-1, OQ-ROLE-9]. A role tells the app what
// an account *is*, so budgets, taxes and plans never read an account's name or place in the tree [FR-ROLE-7]. The
// catalog belongs to the app: roles are code, versioned with it, and files migrate when it changes
// [D: OQ-ROLE-10]. Roles are only as fine as the engines need: the category tree carries the finer detail.
//
// Role attributes are facts about the account (owner, loan terms, cost basis, links). Assumptions such as returns,
// fees and glide paths live in plan scenarios, not here [FR-ROLE-5, D: OQ-ROLE-7]. Amounts are integer cents,
// rates are fractions (0.065 for 6.5%), dates are ISO dates.

/** How many accounts may hold a role [FR-ROLE-3]. */
/** `shared-or-per-person`: one household account (owner blank or joint), or one per person [D: OQ-ROLE-5]. */
export type Cardinality = 'one' | 'per-person' | 'shared-or-per-person' | 'many'

/** How an income or expense line behaves after the budget year [FR-LED-7, FR-BUD-23]. */
export type PlanningGroup =
  | 'essential'
  | 'discretionary'
  | 'housing'
  | 'healthcare'
  | 'giving'
  | 'taxes'
  | 'debt-interest'
  | 'other'

/** Default indexing for an income or expense role: a named index or a yearly rate (a fraction) [FR-LED-7]. */
export type Indexing = 'inflation' | 'medical' | 'none' | number

/** How a role's amounts enter the tax engine [FR-ROLE-2]. */
export type TaxMeaning =
  | 'wages'
  | 'self-employment-income'
  | 'interest'
  | 'dividends'
  | 'capital-gains'
  | 'social-security-benefits'
  | 'pension'
  | 'taxable-other'
  | 'non-taxable'
  | 'withheld-federal'
  | 'withheld-state'
  | 'social-security-tax'
  | 'medicare-tax'
  | 'self-employment-tax'
  | 'estimated-federal'
  | 'estimated-state'
  | 'itemized-deduction'
  | 'above-the-line-deduction'
  | 'credit-base'
  | 'business-expense'
  | 'none'

/** The retirement engine's account types (ssmodel's `AccountType`, src/schema/model.ts) [ssmodel §3.4]. */
export type EngineAccountType =
  | 'cash'
  | 'taxable'
  | 'traditional'
  | 'inherited_traditional'
  | 'roth'
  | 'inherited_roth'
  | 'hsa'
  | 'deferred_annuity'

/** How the planning engines treat an account in a role [FR-ROLE-2]. */
export interface EngineBehavior {
  /** The retirement engine's account type; none for accounts it doesn't model as investments. */
  accountType?: EngineAccountType
  /** Whether the balance grows (by a return or appreciation assumption in the plan). */
  grows: boolean
  /** Whether the plan may withdraw from it to pay for spending. */
  withdrawable: boolean
  /** Required minimum distributions: on the owner's age, on an inherited account's schedule, or none. */
  rmd: 'owner' | 'inherited' | 'none'
}

/** What the budget offers for a role and what its amounts count toward [FR-ROLE-2, FR-BUD-22]. */
export interface BudgetBehavior {
  /** Offers the loan-payment pattern (loan roles only). */
  loanPayment: boolean
  /** Totals the role's amounts count toward, e.g. "gross income" for percentage lines. */
  countsToward: readonly 'gross-income'[]
}

/** Who an account belongs to [FR-ROLE-5]. Dependents come with the household (P6). */
export type Owner = 'person1' | 'person2' | 'joint'

/** One role attribute: how it's stored, labeled and edited. */
export type AttrSpec = {
  key: string
  label: string
  /** Reported as missing in the role map when blank [FR-ROLE-10]. Never a schema error: facts can come later. */
  required?: boolean
  /** A short explanation for the account editor's tooltip. */
  tip?: string
} & (
  | { kind: 'owner'; allowJoint: boolean }
  | { kind: 'money' }
  | { kind: 'rate' }
  | { kind: 'months' }
  | { kind: 'date' }
  | { kind: 'text' }
  | { kind: 'boolean' }
  | { kind: 'choice'; options: readonly { value: string; label: string }[] }
  | { kind: 'indexing' }
  /** A paycheck template (src/ledger/paychecks), edited on the Paychecks page. */
  | { kind: 'paycheck' }
  /** A pension's pending choice (src/ledger/pensions), edited on Setup › Other income [P15.12]. */
  | { kind: 'pension-choice' }
  /** The id of another account, whose role must be one of `roles`. */
  | { kind: 'link'; roles: readonly RoleId[] }
)

export interface RoleDef {
  id: RoleId
  label: string
  /** The catalog's grouping, for pickers and the role map ("Asset: cash"). */
  section: string
  acctType: AcctTypeStr
  cardinality: Cardinality
  /** The type's default role: never blank, ignored by the planning engines [FR-ROLE-1, FR-LED-5]. */
  generic: boolean
  /** Net Worth's role: no other account takes it, and Net Worth takes no other. */
  fixed: boolean
  attrs: readonly AttrSpec[]
  /** INCOME and EXPENSE roles only. */
  planningGroup?: PlanningGroup
  indexing?: Indexing
  tax: TaxMeaning
  budget: BudgetBehavior
  engine: EngineBehavior
  /**
   * Whether the register offers "Revalue…" [FR-LED-9]: things whose market value changes and is recorded by hand
   * (a home, other real estate, a vehicle). Cash, investment and retirement accounts have balances of their own;
   * money owed is a fixed amount; and an account with no role (the type's generic role) isn't offered it.
   */
  revaluable: boolean
  /** Words in an account's name or category that suggest this role (role map suggestions, FR-ROLE-10). */
  hints: readonly string[]
}

export const roleIds = [
  // Asset: cash
  'checking',
  'savings',
  'money-market',
  // Asset: investments
  'taxable-brokerage',
  'traditional-ira',
  'roth-ira',
  'traditional-employer-plan',
  'roth-employer-plan',
  'sep-ira',
  'solo-401k-traditional',
  'solo-401k-roth',
  'inherited-traditional-ira',
  'inherited-roth-ira',
  'hsa',
  'deferred-annuity',
  'plan-529',
  'custodial',
  'child-roth-ira',
  // Asset: property
  'primary-home',
  'other-real-estate',
  'vehicle',
  'money-owed',
  'other-asset',
  // Liability
  'mortgage',
  'home-equity-loan',
  'federal-student-loan',
  'private-student-loan',
  'auto-loan',
  'credit-card',
  'personal-loan',
  'other-liability',
  // Income
  'wages',
  'bonus',
  'self-employment-income',
  'employer-contributions',
  'interest',
  'dividends',
  'capital-gains',
  'unrealized-gains',
  'social-security-benefits',
  'pension',
  'annuity',
  'gifts-received',
  'inheritance-received',
  'tax-refund',
  'other-taxable-income',
  'rental-income',
  'other-non-taxable-income',
  'other-income',
  // Expense: taxes
  'federal-income-tax',
  'state-income-tax',
  'social-security-tax',
  'medicare-tax',
  'self-employment-tax',
  'estimated-tax-federal',
  'estimated-tax-state',
  'property-tax',
  'personal-property-tax',
  // Expense: housing
  'rent',
  'mortgage-interest',
  'home-insurance',
  'hoa-dues',
  'home-maintenance',
  'utilities',
  // Expense: healthcare
  'health-insurance',
  'medicare-premiums',
  'medical-out-of-pocket',
  // Expense: family and education
  'childcare',
  'tuition',
  // Expense: giving
  'charitable-giving',
  'gifts-to-people',
  // Expense: interest
  'student-loan-interest',
  'other-interest',
  // Expense: business
  'business-expense',
  'self-employed-health-insurance',
  // Expense: general
  'essential-living',
  'discretionary',
  'other-expense',
  // Equity
  'net-worth',
] as const

export type RoleId = (typeof roleIds)[number]

/** Schema for a role id, as stored on accounts and categories. */
export const roleIdSchema = z.enum(roleIds)

// ---- attribute building blocks ----

const owner = (required = true, allowJoint = false): AttrSpec => ({
  key: 'owner',
  label: 'Owner',
  kind: 'owner',
  allowJoint,
  required,
  tip: 'Whose account this is. Retirement accounts and per-person roles belong to one person.',
})
/** Payroll tax withheld: one account for the household, or one per person to see each person's withholding. */
const sharedOwner: AttrSpec = {
  ...owner(false, true),
  tip: "Whose withholding this account holds. Leave it blank (or Joint) for one account shared by the household, or set a person to keep each person's withholding apart.",
}
const beneficiary: AttrSpec = {
  key: 'beneficiary',
  label: 'For',
  kind: 'text',
  required: true,
  tip: 'The child this account is for.',
}
const costBasis: AttrSpec = {
  key: 'costBasis',
  label: 'Cost basis',
  kind: 'money',
  tip: 'What was paid in, for capital-gains tax when it is sold.',
}
const purchaseDate: AttrSpec = { key: 'purchaseDate', label: 'Bought on', kind: 'date' }
const job: AttrSpec = {
  key: 'job',
  label: 'Job',
  kind: 'link',
  roles: ['wages'],
  required: true,
  tip: 'The wages account of the job this belongs to.',
}
const business = (required: boolean): AttrSpec => ({
  key: 'business',
  label: 'Business',
  kind: 'link',
  roles: ['self-employment-income'],
  required,
  tip: 'The self-employment income account of the business this belongs to.',
})
const employerPlan: AttrSpec[] = [
  owner(),
  job,
  { key: 'contributionRate', label: 'Contribution', kind: 'rate', tip: 'The share of pay contributed.' },
  { key: 'matchRate', label: 'Employer match', kind: 'rate', tip: 'The share of contributions the employer adds.' },
  { key: 'matchLimit', label: 'Match up to', kind: 'rate', tip: 'The share of pay the match stops at.' },
]
const inherited: AttrSpec[] = [
  owner(),
  { key: 'decedentBirthDate', label: "Original owner's birth date", kind: 'date', required: true },
  { key: 'decedentDeathDate', label: "Original owner's death date", kind: 'date', required: true },
  {
    key: 'beneficiaryClass',
    label: 'Beneficiary class',
    kind: 'choice',
    options: [
      { value: 'designated', label: 'Designated (10-year rule)' },
      { value: 'eligible_designated', label: 'Eligible designated (spouse, minor child, disabled)' },
    ],
    required: true,
  },
]
/** A loan's scheduled payment: principal and interest, which the budget splits by the amortization. */
const loanPayment: AttrSpec = {
  key: 'payment',
  label: 'Monthly payment',
  kind: 'money',
  required: true,
  tip: 'The scheduled monthly payment: principal and interest only. Add regular extra principal on the budget line.',
}
/** A mortgage's: the same, with escrow called out, since the lender's bill usually includes it. */
const mortgagePayment: AttrSpec = {
  ...loanPayment,
  label: 'Monthly principal and interest',
  tip: 'The scheduled principal and interest from your statement, without escrow: property tax and homeowners insurance are budgeted on their own lines, even when the lender collects them. Add regular extra principal on the budget line.',
}
const loan = (securedBy: readonly RoleId[], extra: AttrSpec[] = [], payment = loanPayment): AttrSpec[] => [
  { key: 'rate', label: 'Interest rate', kind: 'rate', required: true },
  payment,
  { key: 'termMonths', label: 'Term (months)', kind: 'months' },
  { key: 'startDate', label: 'Started on', kind: 'date' },
  {
    key: 'kind',
    label: 'Rate',
    kind: 'choice',
    options: [
      { value: 'fixed', label: 'Fixed' },
      { value: 'variable', label: 'Variable' },
    ],
  },
  ...(securedBy.length > 0
    ? [{ key: 'securedBy', label: 'Secured by', kind: 'link', roles: securedBy } satisfies AttrSpec]
    : []),
  ...extra,
]
const link = (key: string, label: string, roles: readonly RoleId[], required = true): AttrSpec => ({
  key,
  label,
  kind: 'link',
  roles,
  required,
})
/** The property a housing cost is for; empty means the home [P15.5]. */
const propertyLink: AttrSpec = {
  ...link('property', 'Property', ['primary-home', 'other-real-estate'], false),
  tip: 'The home or other property this cost is for. Leave it empty for the home; a cabin’s or rental’s costs are linked to it.',
}
/**
 * A pension's or annuity's payout facts, from its statement or contract [P15.6, U4, Q8]: they make the account a plan
 * annuity. Without a monthly amount and first payment it isn't modeled, and Other income says so.
 */
const payout: AttrSpec[] = [
  {
    key: 'monthly',
    label: 'Monthly payment',
    kind: 'money',
    tip: 'The gross monthly payment at the first payment date, before withholding.',
  },
  {
    key: 'startDate',
    label: 'First payment',
    kind: 'date',
    tip: 'When payments start (or started).',
  },
  {
    key: 'cola',
    label: 'Yearly increase (COLA)',
    kind: 'rate',
    tip: 'The fixed yearly cost-of-living increase, if any.',
  },
  {
    key: 'survivorPercent',
    label: 'Survivor share',
    kind: 'rate',
    tip: 'The share of the payment the spouse keeps after the owner dies: 0 for single life, 0.5 or 1 for joint and survivor.',
  },
  {
    key: 'nonQualified',
    label: 'Bought with after-tax money',
    kind: 'boolean',
    tip: 'A non-qualified annuity: part of each payment is a tax-free return of what was paid in (the exclusion ratio), until the basis is recovered.',
  },
  {
    key: 'exclusionRatio',
    label: 'Exclusion ratio',
    kind: 'rate',
    tip: 'The tax-free share of each payment of a non-qualified annuity, from the contract or IRS Pub. 939.',
  },
  { key: 'basis', label: 'Investment in the contract', kind: 'money', tip: 'What was paid in with after-tax money.' },
]
/**
 * Annuitizing an account [FR-RET-11]: the account that pays for the annuity, how much of it, and the premium the
 * quote's payment is for. The plan moves the money out in the month of the first payment.
 */
const annuitize: AttrSpec[] = [
  {
    key: 'fundedBy',
    label: 'Paid for by',
    kind: 'link',
    roles: ['deferred-annuity', 'traditional-ira', 'traditional-employer-plan', 'sep-ira', 'solo-401k-traditional'],
    tip: 'The deferred annuity or traditional account whose money buys this annuity. The plan moves it out in the month of the first payment, so it isn’t counted twice. Leave it empty for an annuity already paid for.',
  },
  {
    key: 'amountUsed',
    label: 'Amount used',
    kind: 'money',
    tip: 'How much of that account buys the annuity. Leave it empty to use the whole balance.',
  },
  {
    key: 'quotePremium',
    label: 'Quote’s premium',
    kind: 'money',
    tip: 'The premium on the insurer’s quote (the single premium or purchase amount) that its monthly payment is for. The plan scales the payment by what is actually there over this amount.',
  },
]
/** An income stream's facts [P15.6, U4]: an account with a yearly amount is a plan income stream. */
const stream: AttrSpec[] = [
  { key: 'owner', label: 'Owner', kind: 'owner', allowJoint: true, tip: 'Whose income this is.' },
  {
    key: 'annual',
    label: 'Yearly amount',
    kind: 'money',
    tip: 'For income that continues, such as part-time pay in retirement or royalties: the yearly amount in today’s dollars. Leave it empty for one-off income.',
  },
  { key: 'startDate', label: 'Starts', kind: 'date', tip: 'When the income starts (or started).' },
  { key: 'endDate', label: 'Ends', kind: 'date', tip: 'When it ends, if it does.' },
]
const indexingAttr: AttrSpec = {
  key: 'indexing',
  label: 'Indexing',
  kind: 'indexing',
  tip: "How this grows after the budget year, if not the role's default.",
}

// ---- behavior building blocks ----

const noBudget: BudgetBehavior = { loanPayment: false, countsToward: [] }
const grossIncome: BudgetBehavior = { loanPayment: false, countsToward: ['gross-income'] }
const loanBudget: BudgetBehavior = { loanPayment: true, countsToward: [] }
const inert: EngineBehavior = { grows: false, withdrawable: false, rmd: 'none' }
const invest = (accountType: EngineAccountType, rmd: EngineBehavior['rmd'] = 'none'): EngineBehavior => ({
  accountType,
  grows: true,
  withdrawable: true,
  rmd,
})
const appreciates: EngineBehavior = { grows: true, withdrawable: false, rmd: 'none' }

type Def = Omit<RoleDef, 'generic' | 'fixed' | 'hints' | 'attrs' | 'budget' | 'engine' | 'revaluable'> &
  Partial<Pick<RoleDef, 'generic' | 'fixed' | 'hints' | 'attrs' | 'budget' | 'engine' | 'revaluable'>>

function def(d: Def): RoleDef {
  const flow = d.acctType === 'INCOME' || d.acctType === 'EXPENSE'
  const attrs = d.attrs ?? []
  return {
    generic: false,
    fixed: false,
    hints: [],
    budget: noBudget,
    engine: inert,
    revaluable: false,
    ...d,
    attrs: flow && !d.generic ? [...attrs, indexingAttr] : attrs,
  }
}

const cash = 'Asset: cash'
const inv = 'Asset: investments'
const prop = 'Asset: property'
const liab = 'Liability'
const inc = 'Income'
const taxes = 'Expense: taxes'
const housing = 'Expense: housing'
const health = 'Expense: healthcare'
const family = 'Expense: family and education'
const giving = 'Expense: giving'
const interest = 'Expense: interest'
const biz = 'Expense: business'
const general = 'Expense: general'

const income = (d: Omit<Def, 'acctType' | 'section' | 'planningGroup' | 'indexing'> & Partial<Def>): RoleDef =>
  def({ acctType: 'INCOME', section: inc, planningGroup: 'other', indexing: 'none', ...d })
const expense = (d: Omit<Def, 'acctType'> & Partial<Def>): RoleDef =>
  def({ acctType: 'EXPENSE', indexing: 'inflation', ...d })

const defs: RoleDef[] = [
  // Asset: cash
  def({
    id: 'checking',
    label: 'Checking',
    section: cash,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner(false, true)],
    tax: 'none',
    engine: invest('cash'),
    hints: ['checking', 'chk'],
  }),
  def({
    id: 'savings',
    label: 'Savings',
    section: cash,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner(false, true)],
    tax: 'none',
    engine: invest('cash'),
    hints: ['savings', 'saving'],
  }),
  def({
    id: 'money-market',
    label: 'Money market or CD',
    section: cash,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner(false, true)],
    tax: 'none',
    engine: invest('cash'),
    hints: ['money market', 'mmf', 'cd', 'certificate'],
  }),
  // Asset: investments
  def({
    id: 'taxable-brokerage',
    label: 'Taxable brokerage',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner(false, true), costBasis],
    tax: 'none',
    engine: invest('taxable'),
    hints: ['brokerage', 'investment', 'stocks', 'mutual fund', 'etf'],
  }),
  def({
    id: 'traditional-ira',
    label: 'Traditional IRA',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner()],
    tax: 'none',
    engine: invest('traditional', 'owner'),
    hints: ['ira', 'rollover'],
  }),
  def({
    id: 'roth-ira',
    label: 'Roth IRA',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner()],
    tax: 'none',
    engine: invest('roth'),
    hints: ['roth ira', 'roth'],
  }),
  def({
    id: 'traditional-employer-plan',
    label: 'Traditional employer plan (401(k), 403(b), 457(b), TSP)',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: employerPlan,
    tax: 'none',
    engine: invest('traditional', 'owner'),
    hints: ['401k', '401(k)', '403b', '403(b)', '457', 'tsp', 'thrift savings'],
  }),
  def({
    id: 'roth-employer-plan',
    label: 'Roth employer plan',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: employerPlan,
    tax: 'none',
    engine: invest('roth'),
    hints: ['roth 401k', 'roth 401(k)', 'roth 403b', 'roth tsp'],
  }),
  def({
    id: 'sep-ira',
    label: 'SEP IRA',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner(), business(false)],
    tax: 'none',
    engine: invest('traditional', 'owner'),
    hints: ['sep'],
  }),
  def({
    id: 'solo-401k-traditional',
    label: 'Solo 401(k), traditional',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner(), business(false)],
    tax: 'none',
    engine: invest('traditional', 'owner'),
    hints: ['solo 401k', 'solo 401(k)', 'individual 401k'],
  }),
  def({
    id: 'solo-401k-roth',
    label: 'Solo 401(k), Roth',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner(), business(false)],
    tax: 'none',
    engine: invest('roth'),
    hints: ['solo roth'],
  }),
  def({
    id: 'inherited-traditional-ira',
    label: 'Inherited traditional IRA',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: inherited,
    tax: 'none',
    engine: invest('inherited_traditional', 'inherited'),
    hints: ['inherited ira', 'beneficiary ira', 'inherited'],
  }),
  def({
    id: 'inherited-roth-ira',
    label: 'Inherited Roth IRA',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: inherited,
    tax: 'none',
    engine: invest('inherited_roth', 'inherited'),
    hints: ['inherited roth'],
  }),
  def({
    id: 'hsa',
    label: 'HSA',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [owner()],
    tax: 'none',
    engine: invest('hsa'),
    hints: ['hsa', 'health savings'],
  }),
  /**
   * A non-qualified deferred annuity [FR-RET-10]: bought with after-tax money, it grows tax-deferred with no RMDs.
   * Withdrawals are taxed gains first (IRC §72(e)); its basis is the investment in the contract.
   */
  def({
    id: 'deferred-annuity',
    label: 'Deferred annuity (non-qualified)',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [
      owner(),
      {
        key: 'basis',
        label: 'Investment in the contract',
        kind: 'money',
        required: true,
        tip: 'What was paid in with after-tax money, less any tax-free amounts already taken out. The contract’s statement or the insurer’s yearly summary shows it.',
      },
      {
        key: 'fee',
        label: 'Yearly fee',
        kind: 'rate',
        tip: 'The contract’s yearly charges (mortality and expense, administration, fund expenses) as a share of its value, such as 0.0125 for 1.25%.',
      },
    ],
    tax: 'none',
    engine: invest('deferred_annuity'),
    hints: ['annuity', 'deferred annuity', 'variable annuity', 'fixed annuity'],
  }),
  def({
    id: 'plan-529',
    label: '529 plan',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [beneficiary],
    tax: 'none',
    engine: appreciates,
    hints: ['529', 'college savings'],
  }),
  def({
    id: 'custodial',
    label: 'Custodial account (UTMA/UGMA)',
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [beneficiary],
    tax: 'none',
    engine: appreciates,
    hints: ['utma', 'ugma', 'custodial'],
  }),
  def({
    id: 'child-roth-ira',
    label: "Child's Roth IRA",
    section: inv,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [beneficiary],
    tax: 'none',
    engine: appreciates,
    hints: ['custodial roth', 'kid roth', "child's roth"],
  }),
  // Asset: property
  def({
    id: 'primary-home',
    label: 'Primary home',
    section: prop,
    acctType: 'ASSET',
    cardinality: 'one',
    attrs: [costBasis, purchaseDate],
    tax: 'none',
    engine: appreciates,
    revaluable: true,
    hints: ['home', 'house', 'residence'],
  }),
  def({
    id: 'other-real-estate',
    label: 'Other real estate',
    section: prop,
    acctType: 'ASSET',
    cardinality: 'many',
    attrs: [costBasis, purchaseDate],
    tax: 'none',
    engine: appreciates,
    revaluable: true,
    hints: ['rental', 'second home', 'cabin', 'land', 'condo', 'property'],
  }),
  def({
    id: 'vehicle',
    label: 'Vehicle',
    section: prop,
    acctType: 'ASSET',
    cardinality: 'many',
    tax: 'none',
    revaluable: true,
    hints: ['car', 'truck', 'vehicle', 'auto', 'boat', 'rv'],
  }),
  def({
    id: 'money-owed',
    label: 'Money owed to the household',
    section: prop,
    acctType: 'ASSET',
    cardinality: 'many',
    tax: 'none',
    hints: ['receivable', 'owed', 'loan to'],
  }),
  def({
    id: 'other-asset',
    label: 'Other asset',
    section: prop,
    acctType: 'ASSET',
    cardinality: 'many',
    generic: true,
    tax: 'none',
  }),
  // Liability
  def({
    id: 'mortgage',
    label: 'Mortgage',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    attrs: loan(['primary-home', 'other-real-estate'], [], mortgagePayment),
    tax: 'none',
    budget: loanBudget,
    hints: ['mortgage'],
  }),
  def({
    id: 'home-equity-loan',
    label: 'Home equity loan or HELOC',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    attrs: loan(['primary-home', 'other-real-estate']),
    tax: 'none',
    budget: loanBudget,
    hints: ['heloc', 'home equity'],
  }),
  def({
    id: 'federal-student-loan',
    label: 'Federal student loan',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    attrs: loan(
      [],
      [
        {
          key: 'forgiveness',
          label: 'Forgiveness',
          kind: 'choice',
          options: [
            { value: 'none', label: 'None' },
            { value: 'pslf', label: 'Public Service Loan Forgiveness' },
            { value: 'idr', label: 'Income-driven repayment' },
          ],
        },
      ],
    ),
    tax: 'none',
    budget: loanBudget,
    hints: ['student loan', 'direct loan', 'nelnet', 'mohela', 'aidvantage'],
  }),
  def({
    id: 'private-student-loan',
    label: 'Private student loan',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    attrs: loan([]),
    tax: 'none',
    budget: loanBudget,
    hints: ['sallie mae', 'private student'],
  }),
  def({
    id: 'auto-loan',
    label: 'Auto loan',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    attrs: loan(['vehicle']),
    tax: 'none',
    budget: loanBudget,
    hints: ['auto loan', 'car loan', 'car payment'],
  }),
  def({
    id: 'credit-card',
    label: 'Credit card',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    // A card carrying a balance is a plan debt when it has both (Q2 in docs/unification.md); one paid in full each
    // month leaves them empty, and its balance is just spending.
    attrs: [
      { key: 'rate', label: 'Interest rate', kind: 'rate' },
      {
        key: 'payment',
        label: 'Monthly payment',
        kind: 'money',
        tip: 'Only for a balance you carry: the monthly payment you plan to make. Leave it empty for a card paid in full each month.',
      },
    ],
    tax: 'none',
    hints: ['card', 'visa', 'mastercard', 'amex', 'american express', 'discover'],
  }),
  def({
    id: 'personal-loan',
    label: 'Personal or family loan',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    attrs: loan([]),
    tax: 'none',
    budget: loanBudget,
    hints: ['personal loan', 'loan from'],
  }),
  def({
    id: 'other-liability',
    label: 'Other liability',
    section: liab,
    acctType: 'LIABILITY',
    cardinality: 'many',
    generic: true,
    tax: 'none',
  }),
  // Income
  income({
    id: 'wages',
    label: 'Wages and salary',
    cardinality: 'many',
    attrs: [
      owner(),
      { key: 'employer', label: 'Employer', kind: 'text' },
      {
        key: 'paycheck',
        label: 'Paycheck template',
        kind: 'paycheck',
        tip: 'Gross pay, what’s withheld and where net pay goes, so a paycheck is entered with one click.',
      },
    ],
    tax: 'wages',
    budget: grossIncome,
    hints: ['salary', 'wages', 'paycheck', 'pay'],
  }),
  income({
    id: 'bonus',
    label: 'Bonus',
    cardinality: 'many',
    attrs: [owner(), { ...job, required: false }],
    tax: 'wages',
    budget: grossIncome,
    hints: ['bonus'],
  }),
  income({
    id: 'self-employment-income',
    label: 'Self-employment income',
    cardinality: 'many',
    attrs: [owner(), { key: 'businessName', label: 'Business', kind: 'text' }],
    tax: 'self-employment-income',
    hints: ['self-employment', 'consulting', 'freelance', '1099', 'business income'],
  }),
  income({
    id: 'employer-contributions',
    label: 'Employer retirement contributions',
    cardinality: 'many',
    attrs: [job],
    tax: 'non-taxable',
    budget: grossIncome,
    hints: ['match', 'employer contribution'],
  }),
  income({
    id: 'interest',
    label: 'Interest',
    cardinality: 'many',
    tax: 'interest',
    hints: ['interest'],
  }),
  income({
    id: 'dividends',
    label: 'Dividends',
    cardinality: 'many',
    tax: 'dividends',
    hints: ['dividend'],
  }),
  income({
    id: 'capital-gains',
    label: 'Realized capital gains',
    cardinality: 'many',
    tax: 'capital-gains',
    hints: ['capital gain', 'cap gain'],
  }),
  // A market change in an investment account, entered as a regular transaction from its statement [FR-LED-9]: not
  // taxed until it's sold (then it's a realized gain).
  income({
    id: 'unrealized-gains',
    label: 'Investment gains (unrealized)',
    cardinality: 'many',
    tax: 'non-taxable',
    hints: ['unrealized', 'market change', 'market gain', 'investment gain', 'change in value'],
  }),
  income({
    id: 'social-security-benefits',
    label: 'Social Security benefits',
    cardinality: 'per-person',
    attrs: [owner()],
    indexing: 'inflation',
    tax: 'social-security-benefits',
    hints: ['social security', 'ssa'],
  }),
  income({
    id: 'pension',
    label: 'Pension',
    cardinality: 'many',
    attrs: [
      owner(false),
      ...payout,
      {
        key: 'choice',
        label: 'Pending choice',
        kind: 'pension-choice',
        tip: 'Options still to choose among (a lump sum, single life, joint and survivor), compared on the Console.',
      },
    ],
    tax: 'pension',
    hints: ['pension'],
  }),
  income({
    id: 'annuity',
    label: 'Annuity',
    cardinality: 'many',
    attrs: [
      owner(false),
      ...payout,
      ...annuitize,
      {
        key: 'choice',
        label: 'Pending choice',
        kind: 'pension-choice',
        tip: 'For an annuity paid for by an account: keep the account invested, or annuitize it on one of the quotes. The Console compares them.',
      },
    ],
    tax: 'pension',
    hints: ['annuity'],
  }),
  income({
    id: 'gifts-received',
    label: 'Gifts received',
    cardinality: 'many',
    tax: 'non-taxable',
    hints: ['gift'],
  }),
  income({
    id: 'inheritance-received',
    label: 'Inheritance received',
    cardinality: 'many',
    tax: 'non-taxable',
    hints: ['inheritance', 'estate'],
  }),
  income({
    id: 'tax-refund',
    label: 'Tax refund',
    cardinality: 'many',
    tax: 'none',
    hints: ['refund'],
  }),
  income({
    id: 'other-taxable-income',
    label: 'Other taxable income',
    cardinality: 'many',
    attrs: stream,
    tax: 'taxable-other',
  }),
  // Rent from other real estate [P15.5, Q21]: taxable, less the property's costs (no depreciation in the plan).
  income({
    id: 'rental-income',
    label: 'Rental income',
    cardinality: 'many',
    attrs: [link('property', 'Property', ['other-real-estate'])],
    tax: 'taxable-other',
    hints: ['rental income', 'rent received', 'tenant'],
  }),
  income({
    id: 'other-non-taxable-income',
    label: 'Other non-taxable income',
    cardinality: 'many',
    attrs: stream,
    tax: 'non-taxable',
  }),
  income({
    id: 'other-income',
    label: 'Other income',
    cardinality: 'many',
    generic: true,
    tax: 'none',
  }),
  // Expense: taxes [D: OQ-ROLE-5]
  expense({
    id: 'federal-income-tax',
    label: 'Federal income tax',
    section: taxes,
    cardinality: 'one',
    planningGroup: 'taxes',
    indexing: 'none',
    tax: 'withheld-federal',
    hints: ['federal income tax', 'federal tax', 'federal withholding', 'irs'],
  }),
  expense({
    id: 'state-income-tax',
    label: 'State income tax',
    section: taxes,
    cardinality: 'one',
    planningGroup: 'taxes',
    indexing: 'none',
    tax: 'withheld-state',
    hints: ['state income tax', 'state tax', 'state withholding'],
  }),
  expense({
    id: 'social-security-tax',
    label: 'Social Security tax',
    section: taxes,
    cardinality: 'shared-or-per-person',
    attrs: [sharedOwner],
    planningGroup: 'taxes',
    indexing: 'none',
    tax: 'social-security-tax',
    hints: ['social security tax', 'oasdi', 'fica'],
  }),
  expense({
    id: 'medicare-tax',
    label: 'Medicare tax',
    section: taxes,
    cardinality: 'shared-or-per-person',
    attrs: [sharedOwner],
    planningGroup: 'taxes',
    indexing: 'none',
    tax: 'medicare-tax',
    hints: ['medicare tax'],
  }),
  expense({
    id: 'self-employment-tax',
    label: 'Self-employment tax',
    section: taxes,
    cardinality: 'per-person',
    attrs: [owner()],
    planningGroup: 'taxes',
    indexing: 'none',
    tax: 'self-employment-tax',
    hints: ['self-employment tax', 'se tax'],
  }),
  expense({
    id: 'estimated-tax-federal',
    label: 'Estimated tax payments, federal',
    section: taxes,
    cardinality: 'many',
    planningGroup: 'taxes',
    indexing: 'none',
    tax: 'estimated-federal',
    hints: ['estimated federal', '1040-es', 'federal estimated'],
  }),
  expense({
    id: 'estimated-tax-state',
    label: 'Estimated tax payments, state',
    section: taxes,
    cardinality: 'many',
    planningGroup: 'taxes',
    indexing: 'none',
    tax: 'estimated-state',
    hints: ['estimated state', 'state estimated'],
  }),
  expense({
    id: 'property-tax',
    label: 'Property tax',
    section: taxes,
    cardinality: 'many',
    attrs: [link('home', 'Property', ['primary-home', 'other-real-estate'])],
    planningGroup: 'housing',
    tax: 'itemized-deduction',
    hints: ['property tax', 'real estate tax'],
  }),
  expense({
    id: 'personal-property-tax',
    label: 'Personal property tax',
    section: taxes,
    cardinality: 'many',
    attrs: [link('property', 'Property', ['vehicle', 'other-real-estate', 'other-asset'])],
    planningGroup: 'taxes',
    tax: 'itemized-deduction',
    hints: ['personal property tax', 'vehicle tax', 'car tax'],
  }),
  // Expense: housing
  expense({
    id: 'rent',
    label: 'Rent',
    section: housing,
    cardinality: 'many',
    planningGroup: 'housing',
    tax: 'none',
    hints: ['rent'],
  }),
  expense({
    id: 'mortgage-interest',
    label: 'Mortgage interest',
    section: housing,
    cardinality: 'many',
    attrs: [link('loan', 'Mortgage', ['mortgage', 'home-equity-loan'])],
    planningGroup: 'debt-interest',
    indexing: 'none',
    tax: 'itemized-deduction',
    hints: ['mortgage interest'],
  }),
  expense({
    id: 'home-insurance',
    label: 'Home insurance',
    section: housing,
    cardinality: 'many',
    attrs: [propertyLink],
    planningGroup: 'housing',
    tax: 'none',
    hints: ['homeowners', 'home insurance', 'renters insurance', 'flood insurance'],
  }),
  expense({
    id: 'hoa-dues',
    label: 'HOA dues',
    section: housing,
    cardinality: 'many',
    attrs: [propertyLink],
    planningGroup: 'housing',
    tax: 'none',
    hints: ['hoa', 'association dues', 'condo fee'],
  }),
  expense({
    id: 'home-maintenance',
    label: 'Home maintenance and repairs',
    section: housing,
    cardinality: 'many',
    attrs: [propertyLink],
    planningGroup: 'housing',
    tax: 'none',
    hints: ['maintenance', 'repair', 'lawn', 'pest'],
  }),
  expense({
    id: 'utilities',
    label: 'Utilities',
    section: housing,
    cardinality: 'many',
    planningGroup: 'housing',
    tax: 'none',
    hints: ['utilit', 'electric', 'water', 'gas', 'sewer', 'trash', 'internet', 'power'],
  }),
  // Expense: healthcare
  expense({
    id: 'health-insurance',
    label: 'Health insurance premiums',
    section: health,
    cardinality: 'many',
    attrs: [
      {
        key: 'preTax',
        label: 'Paid before tax',
        kind: 'boolean',
        tip: 'Deducted from pay before tax (most employer plans).',
      },
    ],
    planningGroup: 'healthcare',
    indexing: 'medical',
    tax: 'none',
    hints: ['health insurance', 'medical insurance', 'dental', 'vision'],
  }),
  expense({
    id: 'medicare-premiums',
    label: 'Medicare premiums',
    section: health,
    cardinality: 'per-person',
    attrs: [owner()],
    planningGroup: 'healthcare',
    indexing: 'medical',
    tax: 'itemized-deduction',
    hints: ['medicare', 'part b', 'part d', 'medigap'],
  }),
  expense({
    id: 'medical-out-of-pocket',
    label: 'Medical out-of-pocket',
    section: health,
    cardinality: 'many',
    planningGroup: 'healthcare',
    indexing: 'medical',
    tax: 'itemized-deduction',
    hints: ['medical', 'doctor', 'pharmacy', 'prescription', 'hospital', 'copay'],
  }),
  // Expense: family and education
  expense({
    id: 'childcare',
    label: 'Childcare',
    section: family,
    cardinality: 'many',
    planningGroup: 'essential',
    tax: 'credit-base',
    hints: ['childcare', 'daycare', 'day care', 'babysit', 'nanny'],
  }),
  expense({
    id: 'tuition',
    label: 'Tuition and education',
    section: family,
    cardinality: 'many',
    planningGroup: 'other',
    tax: 'credit-base',
    hints: ['tuition', 'school', 'college', 'education'],
  }),
  // Expense: giving
  expense({
    id: 'charitable-giving',
    label: 'Charitable giving (deductible)',
    section: giving,
    cardinality: 'many',
    planningGroup: 'giving',
    tax: 'itemized-deduction',
    hints: ['charit', 'donation', 'church', 'tithe', 'giving'],
  }),
  expense({
    id: 'gifts-to-people',
    label: 'Gifts to people (not deductible)',
    section: giving,
    cardinality: 'many',
    planningGroup: 'giving',
    tax: 'none',
    hints: ['gifts', 'presents'],
  }),
  // Expense: interest
  expense({
    id: 'student-loan-interest',
    label: 'Student loan interest',
    section: interest,
    cardinality: 'many',
    attrs: [link('loan', 'Loan', ['federal-student-loan', 'private-student-loan'])],
    planningGroup: 'debt-interest',
    indexing: 'none',
    tax: 'above-the-line-deduction',
    hints: ['student loan interest'],
  }),
  expense({
    id: 'other-interest',
    label: 'Other interest',
    section: interest,
    cardinality: 'many',
    attrs: [
      link(
        'loan',
        'Loan',
        ['home-equity-loan', 'auto-loan', 'credit-card', 'personal-loan', 'other-liability', 'private-student-loan'],
        false,
      ),
    ],
    planningGroup: 'debt-interest',
    indexing: 'none',
    tax: 'none',
    hints: ['interest', 'finance charge'],
  }),
  // Expense: business
  expense({
    id: 'business-expense',
    label: 'Business expense',
    section: biz,
    cardinality: 'many',
    attrs: [business(true)],
    planningGroup: 'other',
    tax: 'business-expense',
    hints: ['business expense', 'office', 'supplies'],
  }),
  expense({
    id: 'self-employed-health-insurance',
    label: 'Self-employed health insurance',
    section: biz,
    cardinality: 'many',
    attrs: [business(false)],
    planningGroup: 'healthcare',
    indexing: 'medical',
    tax: 'above-the-line-deduction',
    hints: ['self-employed health'],
  }),
  // Expense: general
  expense({
    id: 'essential-living',
    label: 'Essential living (needs)',
    section: general,
    cardinality: 'many',
    planningGroup: 'essential',
    tax: 'none',
    hints: ['grocer', 'food', 'clothing', 'phone', 'insurance', 'transportation', 'fuel', 'gasoline'],
  }),
  expense({
    id: 'discretionary',
    label: 'Discretionary (wants)',
    section: general,
    cardinality: 'many',
    planningGroup: 'discretionary',
    tax: 'none',
    hints: ['dining', 'restaurant', 'entertainment', 'travel', 'vacation', 'hobby', 'recreation', 'subscription'],
  }),
  expense({
    id: 'other-expense',
    label: 'Other expense',
    section: general,
    cardinality: 'many',
    generic: true,
    planningGroup: 'other',
    tax: 'none',
  }),
  // Equity
  def({
    id: 'net-worth',
    label: 'Net Worth',
    section: 'Equity',
    acctType: 'EQUITY',
    cardinality: 'one',
    fixed: true,
    tax: 'none',
  }),
]

/** Every role, by id, in catalog order. */
export const roleCatalog: Readonly<Record<RoleId, RoleDef>> = Object.fromEntries(defs.map((d) => [d.id, d])) as Record<
  RoleId,
  RoleDef
>

/** The roles in catalog order. */
export const roles: readonly RoleDef[] = defs

/** The default role of each account type [FR-ROLE-1]. */
export const genericRole: Readonly<Record<AcctTypeStr, RoleId>> = {
  ASSET: 'other-asset',
  LIABILITY: 'other-liability',
  INCOME: 'other-income',
  EXPENSE: 'other-expense',
  EQUITY: 'net-worth',
}

export function isRoleId(value: unknown): value is RoleId {
  return typeof value === 'string' && value in roleCatalog
}

/** The roles an account of this type may take (Net Worth's fixed role only for Net Worth). */
export function rolesForType(acctType: AcctTypeStr): RoleDef[] {
  return defs.filter((d) => d.acctType === acctType)
}
