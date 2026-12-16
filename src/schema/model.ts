import { z } from 'zod'
import { isSupportedState, unsupportedStateMessage } from '../engine/tax/state/index.ts'

// Input model for a household (requirements §9). Facts live under `household`; plan and levers live per scenario.
// Every nested object uses `.prefault({})` so minimal files parse with defaults filled in.
//
// Two shapes [P15.2, Q24 in docs/unification.md]: `PlanDocument` is what the .plens file stores (versioned);
// `EngineHousehold` is the engine's input, frozen at schema version 4, which the YAML fixtures and engine tests are
// written in. `assemblePlan` (src/engine/model/assemble.ts) builds one from the other and the ledger's facts. Until a
// part of the plan moves to the ledger, the two shapes share its schema.

/** The stored plan's schema version. */
export const CURRENT_SCHEMA_VERSION = 13
/** The engine's input shape, frozen at the last version before the plan and the engine split. */
export const ENGINE_SCHEMA_VERSION = 4

export const YearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'expected YYYY-MM')
export const DateStr = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'expected YYYY-MM-DD')
const NonNegMoney = z.number().finite().min(0)
const Rate = z.number().finite().min(-1).max(1)
const Fraction = z.number().finite().min(0).max(1)

/** The household's adults [FR-HH-1]: Person 1, and optionally Person 2. */
export const Person = z.enum(['person1', 'person2'])
export const OwnerJ = z.enum(['person1', 'person2', 'joint'])
export const Sex = z.enum(['male', 'female'])

export const ReturnPreset = z.enum(['conservative', 'moderate', 'aggressive', 'cash'])
export const ReturnSpec = z
  .object({
    preset: ReturnPreset.optional(),
    mean: Rate.optional(),
    sd: z.number().finite().min(0).max(1).optional(),
    /** Stock/bond/cash proxy mix, used only by the historical bootstrap model [FR-MC-3]. */
    proxyMix: z.object({ stocks: Fraction, bonds: Fraction, cash: Fraction }).optional(),
  })
  .prefault({ preset: 'moderate' })

// ---------- household facts ----------

export const EarningsRecordRow = z.object({ year: z.int().min(1937).max(2100), amount: NonNegMoney })
export const ProjectedEarningsRow = z.object({
  year: z.int().min(2000).max(2100),
  wages: NonNegMoney.default(0),
  selfEmployment: NonNegMoney.default(0),
})

/** Social Security status [FR-HH-3]: not yet claiming (an earnings record), or claiming (the current benefit). */
export const SsNotClaiming = z.object({
  status: z.literal('not_claiming'),
  /** FRA estimate from the SSA statement, in statement (today's) dollars; a cross-check on the record. */
  fraEstimateMonthly: NonNegMoney.optional(),
  estimateAsOf: YearMonth.optional(),
  /**
   * The claiming month to assume when it isn't searched (FR-RET-3: more than 10 years before 62); full retirement
   * age when not given.
   */
  plannedClaim: YearMonth.optional(),
})
export const SsClaiming = z.object({
  status: z.literal('claiming'),
  /** Current monthly benefit on the person's own record, including COLAs to date. */
  currentMonthly: NonNegMoney,
  /** Month the own benefit started; with the birth date this yields the PIA [FR-SS-3]. */
  claimedDate: YearMonth,
})
export const SsStatus = z.discriminatedUnion('status', [SsNotClaiming, SsClaiming])

const adult = (defaultName: string) =>
  z.object({
    name: z.string().default(defaultName),
    birthDate: DateStr,
    /** For life-expectancy tables only [FR-HH-1, D: OQ-HH-6]. */
    sex: Sex,
    ss: SsStatus,
    /** Taxed Social Security earnings by year, pasted from the SSA statement [FR-SS-2]. */
    earningsRecord: z.array(EarningsRecordRow).default([]),
    /** Projected earnings by calendar year [FR-INC-1]. */
    earnings: z.array(ProjectedEarningsRow).default([]),
  })

export const Person1 = adult('Person 1')
export const Person2 = adult('Person 2')

/** A two-letter state code whose income tax the engine computes [FR-TAX-9]. */
export const StateCode = z
  .string()
  .regex(/^[A-Z]{2}$/, 'expected a two-letter state code')
  .refine(isSupportedState, { error: (iss) => unsupportedStateMessage(String(iss.input)) })

/**
 * A dependent [FR-HH-4]: a child (or planned child, with a future birth date) or other dependent. Dependent status
 * ends in the year they reach `endAge` (18 by default, 24 for a full-time student).
 */
export const Dependent = z.object({
  name: z.string().default('Child'),
  birthDate: DateStr,
  /** Counts as a qualifying child or relative for tax purposes (head of household, child tax credit). */
  qualifying: z.boolean().default(true),
  /** A full-time student: dependent through 23 unless `endAge` says otherwise. */
  student: z.boolean().default(false),
  endAge: z.int().min(1).max(30).optional(),
})

export const Household = z.object({
  baseDate: YearMonth.default('2027-01').refine((s) => s >= '2027-01', 'base date cannot be before 2027-01'),
  /** State of residence at the base date [FR-HH-6]; only states with tax rules are accepted. */
  state: StateCode.default('SC'),
  /** Dated moves; residence changes on January 1 after each move [FR-TAX-11]. */
  moves: z.array(z.object({ date: YearMonth, state: StateCode })).default([]),
  /** Actual MAGI for the two years before the model starts, for the IRMAA lookback [FR-TAX-5]. */
  priorMagi: z.record(z.string().regex(/^\d{4}$/), NonNegMoney).default({}),
  /** Two adults are married [FR-HH-2]; one adult files single (or head of household) [FR-HH-5]. */
  people: z.object({ person1: Person1, person2: Person2.optional() }),
  dependents: z.array(Dependent).default([]),
})

// ---------- scenario: accounts ----------

/**
 * The engine's account fields for a ledger link [FR-STO-8] and its starting balance (FR-LED-6, P6.3). In the engine
 * shape the balance is always filled in.
 */
const engineBalance = {
  ledgerAcctId: z.string().optional(),
  balance: NonNegMoney.default(0),
}

/**
 * Facts of a linked account that a scenario replaces [P15.2, U8]: shown as "Overridden in this scenario". A deferred
 * annuity's basis (its investment in the contract) is a ledger fact too [FR-RET-10].
 */
export const AccountOverride = z.object({ balance: NonNegMoney.optional(), basis: NonNegMoney.optional() })

/**
 * The stored plan's account fields [P15.2]: a linked entry (`ledgerAcctId`) takes its balance from the ledger unless
 * `override.balance` replaces it; a planned entry (no `ledgerAcctId`, FR-ROLE-11) holds its own `balance`.
 */
const planBalance = {
  ledgerAcctId: z.string().optional(),
  /** False leaves a ledger account out of this scenario [FR-LED-5, P19.2]. */
  included: z.boolean().optional(),
  balance: NonNegMoney.optional(),
  override: AccountOverride.optional(),
}

export const BeneficiaryClass = z.enum(['designated', 'eligible_designated'])
export const InheritedSchedule = z.enum(['even', 'back_loaded', 'bracket_aware'])

/** The account types, with the balance fields of one shape or the other. */
function accountUnion<B extends z.ZodRawShape>(balance: B) {
  const accountBase = {
    id: z.string().optional(),
    label: z.string().optional(),
    ...balance,
    return: ReturnSpec,
    fee: z.number().finite().min(0).max(0.05).default(0),
  }
  return z.discriminatedUnion('type', [
    z.object({ type: z.literal('traditional_ira'), owner: Person, ...accountBase }),
    /** `basis`: contributions and conversions, which come out tax- and penalty-free [FR-TAX-15]; blank: the balance. */
    z.object({ type: z.literal('roth_ira'), owner: Person, ...accountBase, basis: NonNegMoney.optional() }),
    z.object({
      type: z.literal('traditional_401k'),
      owner: Person,
      ...accountBase,
      /** Current employer's plan: RMDs deferred while the owner has wages [§3.4]. */
      currentEmployer: z.boolean().default(false),
    }),
    z.object({ type: z.literal('roth_401k'), owner: Person, ...accountBase, basis: NonNegMoney.optional() }),
    z.object({
      type: z.literal('inherited_ira'),
      flavor: z.enum(['traditional', 'roth']).default('traditional'),
      beneficiary: Person,
      ...accountBase,
      decedentBirthDate: DateStr,
      decedentDeathDate: DateStr,
      beneficiaryClass: BeneficiaryClass.default('designated'),
      /** Overrides strategy.inheritedIraSchedule for this account. */
      schedule: InheritedSchedule.optional(),
    }),
    z.object({
      type: z.literal('hsa'),
      owner: Person,
      ...accountBase,
      annualContribution: NonNegMoney.default(0),
      payMedicalFirst: z.boolean().default(true),
    }),
    z.object({
      type: z.literal('taxable'),
      owner: OwnerJ.default('joint'),
      ...accountBase,
      costBasis: NonNegMoney.optional(),
      dividendYield: z.number().finite().min(0).max(0.2).default(0.015),
    }),
    /**
     * A non-qualified deferred annuity [FR-RET-10]: grows tax-deferred at its return less its fee, with no RMDs;
     * `basis` is the investment in the contract (the balance when not known, so no gain). A contract has one owner.
     */
    z.object({
      type: z.literal('deferred_annuity'),
      owner: Person,
      ...accountBase,
      basis: NonNegMoney.optional(),
    }),
    /**
     * A 529 education savings plan [FR-GOAL-3, FR-GOAL-12]: grows tax-free and pays only the goals it funds (college,
     * K–12 tuition, adult education); the withdrawal strategy never draws it.
     */
    z.object({
      type: z.literal('education_529'),
      owner: OwnerJ.default('joint'),
      /** Who it's for (a dependent's name, or an adult). */
      beneficiary: z.string().optional(),
      ...accountBase,
    }),
    z.object({
      type: z.literal('cash'),
      owner: OwnerJ.default('joint'),
      id: z.string().optional(),
      label: z.string().optional(),
      ...balance,
      rate: z.number().finite().min(0).max(0.2).default(0.03),
      targetMonths: z.number().finite().min(0).max(60).default(0),
    }),
  ])
}

/** An account as the engine sees it, with its starting balance. */
export const Account = accountUnion(engineBalance)
/** An account as the plan stores it: linked to the ledger, or planned [P15.2]. */
export const PlanAccount = accountUnion(planBalance)

// ---------- scenario: home, inheritances, income, expenses, healthcare ----------

export const Volatile = z.object({ mean: Rate, sd: z.number().finite().min(0).max(1) })

export const SalePlan = z
  .object({
    mode: z.enum(['none', 'planned', 'backstop']).default('none'),
    date: YearMonth.optional(),
    liquidFloor: NonNegMoney.default(0),
    sellingCostPct: Fraction.default(0.07),
    replacementCost: NonNegMoney.default(0),
  })
  .prefault({})

/**
 * A refinance as a dated change [D: OQ-BLD-9]: a new rate and a new term (the payment is recomputed) or payment, with
 * closing costs paid that month.
 */
export const Refinance = z.object({
  date: YearMonth,
  rate: z.number().finite().min(0).max(0.5),
  termMonths: z.int().min(1).max(480).optional(),
  payment: NonNegMoney.optional(),
  closingCosts: NonNegMoney.default(0),
})

/** Fixed-rate mortgage from a statement: balance, rate and the monthly payment; the payoff month is derived [FR-ACC-7]. */
export const Mortgage = z
  .object({
    /** Principal balance on the statement date (after that month's payment). */
    balance: NonNegMoney,
    asOf: YearMonth,
    rate: z.number().finite().min(0).max(0.2),
    /** Monthly principal + interest actually paid (no escrow), including any regular extra principal. */
    payment: z.number().finite().positive(),
    /** Extra principal each month, and dated lump sums [FR-GOAL-6]. */
    extraMonthly: NonNegMoney.optional(),
    lumpSums: z.array(z.object({ date: YearMonth, amount: NonNegMoney })).optional(),
    refinances: z.array(Refinance).optional(),
  })
  .refine((m) => m.payment > (m.balance * m.rate) / 12, {
    message: 'payment must be more than the monthly interest',
    path: ['payment'],
  })

/** Annual home costs in base-date dollars, inflation-indexed; paid while the home is owned, ending at a sale. */
export const HomeCosts = z
  .object({
    propertyTax: NonNegMoney.default(0),
    insurance: NonNegMoney.default(0),
    maintenance: NonNegMoney.default(0),
  })
  .prefault({})

export const Home = z.object({
  value: NonNegMoney,
  basis: NonNegMoney.default(0),
  appreciation: Volatile.prefault({ mean: 0.03, sd: 0.06 }),
  /** No new mortgage is taken on a replacement home. */
  mortgage: Mortgage.optional(),
  costs: HomeCosts,
  /** Fractions by which each cost falls after downsizing to the replacement home (sale.replacementCost > 0). */
  replacementCostCuts: z
    .object({ propertyTax: Fraction.default(0), insurance: Fraction.default(0), maintenance: Fraction.default(0) })
    .prefault({}),
  sale: SalePlan,
})

/**
 * Other real estate the household owns [P15.5, U2, Q4, Q21]: a cabin, a rental, land. An illiquid asset that
 * appreciates, with yearly costs (property tax apart, for itemizing when it isn't rented) and rent, and an optional
 * sale whose gain is taxed from its basis, the proceeds going to `proceedsTo` (an account's id) or the taxable account.
 */
export const RealEstate = z.object({
  id: z.string().optional(),
  label: z.string(),
  ledgerAcctId: z.string().optional(),
  value: NonNegMoney,
  basis: NonNegMoney.default(0),
  appreciation: Volatile.prefault({ mean: 0.03, sd: 0.06 }),
  propertyTax: NonNegMoney.default(0),
  otherCosts: NonNegMoney.default(0),
  rent: NonNegMoney.default(0),
  sale: SalePlan,
  proceedsTo: z.string().optional(),
})

export const InheritedRealEstate = z.object({
  label: z.string(),
  value: NonNegMoney,
  disposition: z.enum(['sell_on_receipt', 'keep']).default('sell_on_receipt'),
  appreciation: Volatile.prefault({ mean: 0.03, sd: 0.06 }),
  carryingCosts: NonNegMoney.default(0),
  rentalIncome: NonNegMoney.default(0),
  sale: SalePlan,
})

export const Inheritance = z.object({
  label: z.string(),
  heir: Person,
  decedentBirthDate: DateStr,
  decedentSex: Sex.default('female'),
  timing: z
    .object({
      mode: z.enum(['mortality', 'fixed', 'window']).default('mortality'),
      date: YearMonth.optional(),
      from: YearMonth.optional(),
      to: YearMonth.optional(),
      ageOffset: z.number().finite().min(-20).max(20).default(0),
    })
    .prefault({}),
  amounts: z
    .object({
      traditionalIra: NonNegMoney.default(0),
      rothIra: NonNegMoney.default(0),
      nonIra: NonNegMoney.default(0),
    })
    .prefault({}),
  realEstate: z.array(InheritedRealEstate).default([]),
  growth: z.object({ realRate: Rate.default(0), annualSpendDown: NonNegMoney.default(0) }).prefault({}),
  probability: Fraction.default(1),
  ifHeirPredeceases: z.enum(['surviving_spouse', 'lost']).default('surviving_spouse'),
  beneficiaryClass: BeneficiaryClass.default('designated'),
})

export const Indexing = z.union([z.enum(['inflation', 'none', 'medical']), z.number().finite().min(-0.5).max(0.5)])

export const Annuity = z.object({
  label: z.string(),
  owner: Person,
  monthly: NonNegMoney,
  start: YearMonth,
  colaPercent: z.number().finite().min(0).max(0.2).default(0),
  survivorPercent: Fraction.default(0),
  qualified: z.boolean().default(true),
  exclusionRatio: Fraction.default(0),
  /** Investment in the contract for a non-qualified annuity; exclusion stops once recovered. */
  basis: NonNegMoney.optional(),
  /**
   * The account that pays for it [FR-RET-11]: a plan account's `ledgerAcctId` or `id` (a deferred annuity or a
   * traditional account). In the month of the first payment the plan takes `amountUsed` (or what's there) out of it.
   */
  fundedBy: z.string().optional(),
  amountUsed: NonNegMoney.optional(),
  /** The premium the quote's monthly payment is for: the payment is scaled by the amount taken over it. */
  quotePremium: NonNegMoney.optional(),
  /** Off leaves the row in place but out of the model, as if it were not there. */
  included: z.boolean().default(true),
})

/** One option of a pension's pending choice [P15.12]: a lump sum rolled into a traditional IRA, or an annuity. */
export const PensionOptionE = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lump-sum'), amount: NonNegMoney, date: YearMonth }),
  z.object({
    kind: z.literal('annuity'),
    monthly: NonNegMoney,
    start: YearMonth,
    survivorPercent: Fraction,
    /** A linked annuity's quote: the premium the payment is for [FR-RET-12]. */
    quotePremium: NonNegMoney.optional(),
  }),
  /** Keep the account that would pay for a linked annuity invested [FR-RET-12]. */
  z.object({ kind: z.literal('keep') }),
])

/**
 * A pension with a choice still to make [P15.12, Q23]: the plan runs with option `picked` (the first until one is
 * chosen); the Console runs each in turn to compare them. A chosen lump sum still to be paid is `decided`.
 */
export const PensionChoice = z.object({
  label: z.string(),
  owner: Person,
  colaPercent: z.number().finite().min(0).max(0.2).default(0),
  options: z.array(PensionOptionE).min(1).max(8),
  picked: z.int().min(0).default(0),
  decided: z.boolean().default(false),
  /** The pension's income account, so a choice can be written back. */
  ledgerAcctId: z.string().optional(),
  /**
   * An annuity paid for by an account [FR-RET-12]: the account (as for `Annuity.fundedBy`), the amount used, and the
   * exclusion ratio its annuitize options are taxed by when a deferred annuity pays.
   */
  fundedBy: z.string().optional(),
  amountUsed: NonNegMoney.optional(),
  exclusionRatio: Fraction.optional(),
})

export const IncomeStream = z.object({
  label: z.string(),
  owner: OwnerJ,
  annual: NonNegMoney,
  start: YearMonth,
  end: YearMonth.optional(),
  indexing: Indexing.default('inflation'),
  tax: z.enum(['ordinary', 'tax_free']).default('ordinary'),
  /** Off leaves the row in place but out of the model, as if it were not there. */
  included: z.boolean().default(true),
})

/**
 * A dated change to an adult's pay [FR-BLD-1, D: OQ-BLD-19]: a new salary (base-date dollars; 0 for a gap such as
 * parental leave or a job loss) or a raise (a fraction), from that month on.
 */
export const WageChange = z
  .object({
    date: YearMonth,
    salary: NonNegMoney.optional(),
    raise: z.number().finite().min(-1).max(5).optional(),
    note: z.string().optional(),
  })
  .refine((c) => (c.salary === undefined) !== (c.raise === undefined), 'a change sets a new salary or a raise')

/** A bonus in base-date dollars, once or yearly in its month (until an end month) [FR-BLD-1]. */
export const Bonus = z.object({
  label: z.string().optional(),
  amount: NonNegMoney,
  date: YearMonth,
  yearly: z.boolean().default(false),
  until: YearMonth.optional(),
})

/** An employer match tier: `rate` of the deferral up to `upTo` of pay, e.g. 100% of the first 3% [D: OQ-BLD-10]. */
export const MatchTier = z.object({ rate: z.number().finite().min(0).max(2), upTo: Fraction })

/**
 * Saving into one of the scenario's accounts from an adult's pay [FR-BLD-2]: a share of pay or a yearly amount
 * (base-date dollars), split between Roth and traditional where the plan allows, with up to two employer match tiers
 * and a non-elective employer contribution. The account (by its id) decides which limits apply: an employer plan
 * (401(k) types), an IRA, or a taxable account (no limit). Employer contributions are assumed vested [D: OQ-BLD-11].
 */
export const PlanContribution = z.object({
  account: z.string(),
  percent: Fraction.optional(),
  amount: NonNegMoney.optional(),
  rothShare: Fraction.default(0),
  match: z.array(MatchTier).max(2).default([]),
  nonElective: Fraction.default(0),
})

/**
 * A sole proprietorship or single-member LLC owned by this adult [FR-BLD-8, D: OQ-BLD-13, D: OQ-BLD-35]: projected net
 * profit (base-date dollars) with real growth and dated changes, like wages; an optional SEP IRA or solo 401(k)
 * [FR-BLD-10]; and self-employed health insurance premiums, for the deduction (the premiums themselves are in the
 * healthcare costs) [FR-BLD-11].
 */
export const Business = z.object({
  label: z.string().default('Business'),
  netProfit: NonNegMoney.default(0),
  realGrowth: z.number().finite().min(-0.2).max(0.2).optional(),
  changes: z.array(WageChange).default([]),
  /** The business ends this month (by default with the owner's retirement). */
  endAt: YearMonth.optional(),
  plan: z
    .object({
      kind: z.enum(['sep', 'solo401k']),
      /** The plan's traditional account (a SEP IRA is a traditional IRA), and a solo 401(k)'s Roth account. */
      account: z.string(),
      rothAccount: z.string().optional(),
      /** Solo 401(k) employee deferral: a share of net earnings or a yearly amount (base-date dollars). */
      deferralPercent: Fraction.optional(),
      deferralAmount: NonNegMoney.optional(),
      rothShare: Fraction.default(0),
      /** The employer contribution as a share of net earnings, at most 20% (the self-employed rate for 25%). */
      employerRate: z.number().finite().min(0).max(0.2).default(0.2),
    })
    .optional(),
  healthInsurance: NonNegMoney.default(0),
})

/**
 * An adult's working years [FR-BLD-1, FR-BLD-3]: pay now (base-date dollars) with real growth (the scenario's wage
 * growth unless set), dated changes and bonuses, the planned retirement month (wages stop then), and saving from pay.
 * With pay entered, projected wages replace the household's projected earnings rows and extend the Social Security
 * earnings record.
 */
export const Work = z
  .object({
    salary: NonNegMoney.default(0),
    realGrowth: z.number().finite().min(-0.05).max(0.1).optional(),
    changes: z.array(WageChange).default([]),
    bonuses: z.array(Bonus).default([]),
    retireAt: YearMonth.optional(),
    contributions: z.array(PlanContribution).default([]),
    businesses: z.array(Business).default([]),
  })
  .prefault({})

/**
 * A debt other than the home's mortgage [FR-GOAL-5, FR-GOAL-7, D: OQ-BLD-7]: its balance on a statement month, rate
 * and required monthly payment, with an optional forgiveness (date and amount; the rest of the balance when no amount)
 * and refinances. Income-driven federal plans aren't modeled.
 */
export const DebtKind = z.enum([
  'federal-student',
  'private-student',
  'auto',
  'credit-card',
  'heloc',
  'personal',
  'other',
])

export const Debt = z.object({
  id: z.string().optional(),
  label: z.string(),
  kind: DebtKind.default('other'),
  ledgerAcctId: z.string().optional(),
  balance: NonNegMoney,
  asOf: YearMonth,
  rate: z.number().finite().min(0).max(0.5),
  payment: NonNegMoney,
  forgiveness: z.object({ date: YearMonth, amount: NonNegMoney.optional() }).optional(),
  refinances: z.array(Refinance).default([]),
})

/** A debt's kind in the stored plan: the engine's kinds, and the home's mortgage [P15.3]. */
export const PlanDebtKind = z.enum([...DebtKind.options, 'mortgage'])

/** Facts of a linked loan that a scenario replaces [P15.3, U8]. */
export const DebtOverride = z.object({
  balance: NonNegMoney.optional(),
  asOf: YearMonth.optional(),
  rate: z.number().finite().min(0).max(0.5).optional(),
  payment: NonNegMoney.optional(),
  kind: PlanDebtKind.optional(),
})

/**
 * A debt as the plan stores it [P15.3, U1]. A linked entry (`ledgerAcctId`) takes its balance from the ledger and its
 * rate, payment and kind from the loan account's role attributes, unless `override` replaces them; it keeps only the
 * scenario's choices about the future: refinances, forgiveness, and for the mortgage extra principal and lump sums.
 * `included: false` leaves a loan account out of this scenario. A planned entry (no `ledgerAcctId`) holds its own
 * facts, as before; kind `mortgage` makes it the home's mortgage.
 */
export const PlanDebt = z
  .object({
    id: z.string().optional(),
    label: z.string().optional(),
    kind: PlanDebtKind.optional(),
    ledgerAcctId: z.string().optional(),
    included: z.boolean().optional(),
    balance: NonNegMoney.optional(),
    asOf: YearMonth.optional(),
    rate: z.number().finite().min(0).max(0.5).optional(),
    payment: NonNegMoney.optional(),
    forgiveness: z.object({ date: YearMonth, amount: NonNegMoney.optional() }).optional(),
    refinances: z.array(Refinance).default([]),
    /** The mortgage's extra principal each month, and dated lump sums [FR-GOAL-6]. */
    extraMonthly: NonNegMoney.optional(),
    lumpSums: z.array(z.object({ date: YearMonth, amount: NonNegMoney })).optional(),
    override: DebtOverride.optional(),
  })
  .superRefine((d, ctx) => {
    if (d.ledgerAcctId) return
    for (const k of ['label', 'balance', 'asOf', 'rate', 'payment'] as const)
      if (d[k] === undefined) ctx.addIssue({ code: 'custom', path: [k], message: `a planned debt needs its ${k}` })
  })

/**
 * How extra money goes to debts [FR-GOAL-5]: minimum payments only, or a monthly extra (and the payments of loans
 * already paid off) toward the highest rate first (avalanche), the smallest balance first (snowball), or a chosen loan.
 */
export const DebtStrategy = z
  .object({
    kind: z.enum(['minimum', 'avalanche', 'snowball', 'targeted']).default('minimum'),
    extraMonthly: NonNegMoney.default(0),
    /** The loan targeted first (its id or label). */
    target: z.string().optional(),
  })
  .prefault({})

/** The waterfall's steps [FR-BLD-4, D: OQ-BLD-2]. */
export const WaterfallStep = z.enum([
  'match',
  'pledges',
  'emergency-month',
  'high-rate-debt',
  'emergency-full',
  'hsa',
  'retirement',
  'must-have-goals',
  'nice-to-have-goals',
  'extra-mortgage',
  'taxable',
])

/**
 * Where a working year's surplus goes, and where a shortfall comes from [FR-BLD-4, D: OQ-BLD-2, D: OQ-BLD-27]: the
 * priority order (the default order unless changed), the emergency fund (months of spending, in a cash account), the
 * rate above which debt is paid down early, the retirement savings target (a share of pay), and the order savings are
 * drawn in a short year.
 */
export const Saving = z
  .object({
    order: z.array(WaterfallStep).default([...WaterfallStep.options]),
    emergencyMonths: z.number().finite().min(0).max(24).default(6),
    /** The cash account holding the emergency fund (its id); the first cash account if not set. */
    emergencyAccount: z.string().optional(),
    debtRate: z.number().finite().min(0).max(0.5).default(0.06),
    retirementTarget: Fraction.default(0.15),
    shortfallOrder: z
      .array(
        z.enum([
          'cash',
          'taxable',
          'traditional',
          'inherited_traditional',
          'roth',
          'inherited_roth',
          'hsa',
          'deferred_annuity',
        ]),
      )
      .default(['cash', 'taxable', 'roth', 'traditional', 'inherited_traditional', 'inherited_roth', 'hsa']),
  })
  .prefault({})

/** Every goal kind [FR-GOAL-1]: the common ones, Section 7.4's, and the mainly-retirement ones. */
export const GoalKind = z.enum([
  'emergency-fund',
  'college',
  'k12',
  'house',
  'second-home',
  'debt-payoff',
  'debt-free',
  'mortgage-paydown',
  'retirement-savings',
  'vehicle',
  'major-purchase',
  'giving',
  'giving-pledge',
  'legacy',
  'windfall-giving',
  'gift-bunching',
  'new-child',
  'career-break',
  'adult-children',
  'aging-parents',
  'home-project',
  'repair-reserve',
  'financial-independence',
  'phased-retirement',
  'adult-education',
  'trip',
  'child-account',
  'travel-phase',
  'aging-in-place',
  'last-vehicles',
  'ltc-reserve',
  'downsizing',
  'service-years',
  'custom',
])

/**
 * How a goal's target grows [FR-GOAL-1]: with general inflation, college costs (inflation plus a spread), home prices
 * (the home's expected appreciation), medical costs, not at all, or a fixed yearly rate.
 */
export const GoalIndex = z.union([
  z.enum(['inflation', 'college', 'home', 'medical', 'none']),
  z.number().finite().min(-0.5).max(0.5),
])

/**
 * A goal [FR-GOAL-1, FR-GOAL-36]: a cash need at a date (or age), once, every N years, or yearly through an end date,
 * in today's dollars (indexed) or nominal; its priority and importance; the accounts that fund it (their balances are
 * its starting reserve); and how it's saved for while working: a fixed amount, a share of pay, or what it takes. A
 * flexible goal has an earliest and latest date instead of one date (FR-GOAL-11). Kind-specific settings live in the
 * kind's own object.
 */
export const Goal = z.object({
  id: z.string(),
  kind: GoalKind.default('custom'),
  name: z.string().default('Goal'),
  /** Each occurrence's cost (a yearly amount when `end` is set without `every`). */
  amount: NonNegMoney.default(0),
  dollars: z.enum(['today', 'nominal']).default('today'),
  date: YearMonth.optional(),
  /** The date as an adult's age (the month they reach it), when no date is given. */
  atAge: z.object({ person: Person, age: z.number().finite().min(0).max(120) }).optional(),
  /** Yearly from the date through this month (inclusive), or with `every`, the last month a repeat can fall in. */
  end: YearMonth.optional(),
  endAge: z.number().finite().min(0).max(120).optional(),
  /** Repeat every N years (a car every 8 years). */
  every: z.int().min(1).max(50).optional(),
  index: GoalIndex.default('inflation'),
  /** College costs: the spread over inflation (default 2%). */
  indexSpread: z.number().finite().min(-0.05).max(0.1).optional(),
  /** Lower numbers are funded first [FR-GOAL-8]. */
  priority: z.int().min(1).max(10).default(5),
  importance: z.enum(['must', 'nice']).default('must'),
  /** Funding accounts, by id or label [FR-GOAL-1]. */
  funding: z.array(z.string()).default([]),
  /**
   * How it's saved for while working. 'budget' (the stored plan's, P15.8, FR-BUD-24): the year-1 budget's lines into
   * its funding accounts, and its linked earmark's line, as a yearly amount; `assemblePlan` turns it into 'fixed', so
   * the engine treats the two alike.
   */
  contribution: z
    .object({
      plan: z.enum(['none', 'fixed', 'percent', 'required', 'budget']).default('required'),
      /** Fixed: the amount per period, in today's dollars. */
      amount: NonNegMoney.optional(),
      period: z.enum(['month', 'year']).default('month'),
      /** Percent: a share of the household's pay. */
      percent: Fraction.optional(),
    })
    .prefault({}),
  flexible: z.object({ earliest: YearMonth, latest: YearMonth }).optional(),
  /**
   * The earmark (sinking fund) that saves for it [FR-BUD-20, P15.8]: the ledger expense account whose earmarked budget
   * line sets money aside for it. The earmark's balance is its starting point, the line is its saving rather than
   * spending, and its money sits in the goal's funding account.
   */
  earmark: z.string().optional(),
  /**
   * The engine's: money already set aside for it in its funding account, so its starting reserve is at most this
   * (`assemblePlan` fills it from the earmark's balance).
   */
  setAside: NonNegMoney.optional(),
  /** The dependent it's for (by name): college, K–12 tuition, a child's own account. */
  child: z.string().optional(),
  /**
   * Emergency fund [FR-GOAL-2, D: OQ-BLD-17]: months of essential expenses (needs, housing and healthcare), or the
   * goal's amount when the basis is fixed. It sets the waterfall's emergency-fund steps and their account.
   */
  emergency: z
    .object({
      basis: z.enum(['months', 'fixed']).default('months'),
      months: z.number().finite().min(0).max(24).default(6),
    })
    .optional(),
  /**
   * College [FR-GOAL-3, D: OQ-BLD-4, D: OQ-BLD-5]: a preset from published averages (the goal's amount when custom),
   * the years of school, the share the parents fund and yearly aid (today's dollars). Starts the August the child turns
   * 18 unless the goal has a date.
   */
  college: z
    .object({
      preset: z.enum(['public-in-state', 'public-out-of-state', 'private', 'custom']).default('public-in-state'),
      years: z.int().min(1).max(10).default(4),
      share: Fraction.default(1),
      aid: NonNegMoney.default(0),
    })
    .optional(),
  /**
   * House purchase or second home [FR-GOAL-4, FR-GOAL-19, D: OQ-BLD-8]: the goal's amount is the price (today's
   * dollars, grown by home prices) and its date the purchase. The down payment and closing costs are the goal's need;
   * the rest is a mortgage with PMI below 20% down. At purchase the home and the mortgage begin, carrying costs start,
   * and a rent line stops. A second home keeps the rent line and may be sold later.
   */
  house: z
    .object({
      downPct: Fraction.default(0.2),
      closingPct: Fraction.default(0.03),
      rate: z.number().finite().min(0).max(0.2).default(0.065),
      termYears: z.int().min(1).max(40).default(30),
      /** PMI, a yearly share of the loan, while the balance is above 78% of the price. */
      pmiRate: Fraction.default(0.006),
      /** Property tax and maintenance as yearly shares of the price; insurance a yearly amount (today's dollars). */
      propertyTaxRate: Fraction.default(0.006),
      maintenanceRate: Fraction.default(0.01),
      insurance: NonNegMoney.default(1_800),
      /** The expense line (by label) that stops at purchase: the rent. */
      rentLine: z.string().optional(),
      /** Rent growth for rent vs. buy (the rent line's own indexing otherwise). */
      rentGrowth: z.number().finite().min(-0.1).max(0.2).optional(),
      appreciation: Volatile.optional(),
      sellingCostPct: Fraction.default(0.07),
      /** A second home's sale, optional. */
      sellAt: YearMonth.optional(),
    })
    .optional(),
  /**
   * Debt-free date [FR-GOAL-22]: the debts it covers (ids or labels; none means all), whether the mortgage counts, and
   * the strategy for the extra payment it reports. The goal's date is the target. Debt payoff goals use it for one debt.
   */
  debtFree: z
    .object({
      debts: z.array(z.string()).default([]),
      includeMortgage: z.boolean().default(true),
      strategy: z.enum(['avalanche', 'snowball', 'targeted']).default('avalanche'),
    })
    .optional(),
  /**
   * Vehicle or major purchase [FR-GOAL-8, D: OQ-BLD-16]: the share paid with a loan (which joins the debts at each
   * purchase), its rate and term, and the vehicle's yearly personal property tax (today's dollars) where levied.
   */
  vehicle: z
    .object({
      loanShare: Fraction.default(0),
      rate: z.number().finite().min(0).max(0.3).default(0.07),
      termMonths: z.int().min(1).max(120).default(60),
      propertyTax: NonNegMoney.default(0),
    })
    .optional(),
  /**
   * New child or adoption [FR-GOAL-9, FR-GOAL-13]: the goal's amount is the one-time cost at its date (the birth or
   * adoption), which adds a dependent; childcare by age band (yearly, today's dollars) until an age, and other yearly
   * costs until 18.
   */
  newChild: z
    .object({
      name: z.string().default('Baby'),
      infant: NonNegMoney.default(0),
      preschool: NonNegMoney.default(0),
      afterSchool: NonNegMoney.default(0),
      childcareEndAge: z.int().min(1).max(18).default(13),
      other: NonNegMoney.default(0),
    })
    .optional(),
  /**
   * Career break, one income, service years [FR-GOAL-14, FR-GOAL-35]: one adult's pay falls by a share (all of it to
   * stop) from the goal's date through its end; the goal's amount is any extra yearly cost meanwhile.
   */
  careerBreak: z.object({ person: Person.default('person1'), cut: Fraction.default(1) }).optional(),
  /** Helping adult children [FR-GOAL-15, D: OQ-BLD-24]: gifts by date and child. */
  gifts: z
    .array(z.object({ child: z.string(), date: YearMonth, amount: NonNegMoney, note: z.string().optional() }))
    .optional(),
  /**
   * Home project or aging in place [FR-GOAL-17, FR-GOAL-31, D: OQ-BLD-25]: the share paid with a home equity loan (it
   * joins the debts at the project's date), and the share of the cost added to the home's value (none by default).
   */
  homeProject: z
    .object({
      loanShare: Fraction.default(0),
      rate: z.number().finite().min(0).max(0.3).default(0.08),
      termMonths: z.int().min(1).max(360).default(120),
      valueIncrease: Fraction.default(0),
    })
    .optional(),
  /**
   * Home repair reserve [FR-GOAL-18]: components with a replacement cost (today's dollars), a life in years and the
   * year last replaced. Each falls due every life after; the reserve is funded steadily (each component's cost over its
   * life, each year) and spent while the home is owned: until its planned sale, or the goal's end.
   */
  repairs: z
    .array(
      z.object({
        name: z.string(),
        cost: NonNegMoney,
        life: z.int().min(1).max(100),
        lastReplaced: z.int().min(1900).max(2100),
      }),
    )
    .optional(),
  /** Phased retirement [FR-GOAL-21]: one adult works part time (a share of pay) from the goal's date to its end. */
  phased: z.object({ person: Person.default('person1'), share: Fraction.default(0.5) }).optional(),
  /**
   * Retirement travel phase [FR-GOAL-30, D: OQ-BLD-33]: the goal's yearly amount from its date (the hand-off to
   * retirement by default) through its end, stepping down to a share of it from an age.
   */
  travel: z
    .object({ stepDownAge: z.number().finite().min(0).max(120).optional(), stepDownTo: Fraction.default(0.5) })
    .optional(),
  /**
   * A reserve to hold, not spend [FR-GOAL-33]: the goal's amount (today's dollars) set aside by its date or age, kept
   * invested in its funding account; it's spent only if a care cost is planned as an expense.
   */
  reserveTarget: z.boolean().optional(),
  /**
   * Downsizing or relocating [FR-GOAL-34]: sell the home at the goal's date and buy a smaller one (its cost, today's
   * dollars; carrying costs cut by a share), or move to rent; optionally to another state.
   */
  downsize: z
    .object({
      replacementCost: NonNegMoney.default(0),
      carryingCut: Fraction.default(0.3),
      rentAfter: NonNegMoney.default(0),
      state: StateCode.optional(),
      /** The goal presents the home's own sale plan (Setup › Home) as it is, instead of setting one. */
      useSalePlan: z.boolean().default(false),
    })
    .optional(),
  /**
   * Giving pledge [FR-GOAL-23, D: OQ-BLD-27]: to a named recipient, the goal's amount each year for a number of years,
   * or a total spread over them. Pledges are saved for at the waterfall's pledge step.
   */
  pledge: z
    .object({
      recipient: z.string().optional(),
      total: NonNegMoney.optional(),
      years: z.int().min(1).max(50).default(1),
    })
    .optional(),
  /**
   * Legacy [FR-GOAL-24, D: OQ-BLD-28]: leave the goal's amount (today's dollars, after tax) at the end. A soft target
   * by default, reported as the chance of meeting it; as a hard floor, paths that end below it fail.
   */
  legacy: z.object({ hardFloor: z.boolean().default(false) }).optional(),
  /** Windfall giving [FR-GOAL-25]: a share of bonuses, inheritances and home-sale gains, given when they come. */
  windfall: z.object({ share: Fraction.default(0.1) }).optional(),
  /**
   * Gift bunching [FR-GOAL-26, D: OQ-BLD-29]: the goal's yearly gifts deducted N years at a time (to a donor-advised
   * fund), so itemizing beats the standard deduction in those years. Only the deduction's timing changes.
   */
  bunching: z.object({ years: z.int().min(1).max(10).default(3) }).optional(),
  /**
   * Adult education [FR-GOAL-27]: the goal's amount each year from its date to its end, with one adult's pay cut by a
   * share meanwhile and raised by a share afterwards. A 529 with the adult as beneficiary can fund it.
   */
  education: z
    .object({
      person: Person.default('person1'),
      cut: Fraction.default(0),
      raiseAfter: z.number().finite().min(0).max(2).default(0),
    })
    .optional(),
  /**
   * A child's own account [FR-GOAL-29, D: OQ-BLD-30]: a custodial (UTMA/UGMA) account or a Roth IRA for a child with
   * earned income, owned by the child. Its balance now, its expected return, and the goal's amount added each year from
   * its date to its end. It counts in the household's net worth but not in the money for the parents' goals and
   * retirement. Kiddie tax and financial aid effects aren't modeled.
   */
  childAccount: z
    .object({
      type: z.enum(['custodial', 'roth']).default('custodial'),
      balance: NonNegMoney.default(0),
      return: z.number().finite().min(-0.5).max(0.5).default(0.06),
    })
    .optional(),
  /** K–12 tuition [FR-GOAL-12]: the goal's amount each school year from a start grade to an end grade (0 is K). */
  k12: z
    .object({ startGrade: z.int().min(0).max(12).default(0), endGrade: z.int().min(0).max(12).default(12) })
    .optional(),
  /** Counts as an itemized deduction [FR-TAX-6]. */
  deductible: z.enum(['charity', 'medical']).optional(),
  /** Scaled by the survivor fraction after the first death [FR-EXP-2]. */
  perPerson: z.boolean().default(false),
  /** Scaled by the spending levers like an expense line: a need or a want. */
  spending: z.enum(['need', 'want']).optional(),
  included: z.boolean().default(true),
  notes: z.string().optional(),
})

/** Settings for every goal [FR-GOAL-39, D: OQ-BLD-31]. */
export const GoalSettings = z
  .object({
    /** Skip nice-to-have goals on paths whose savings fall below this (today's dollars); off when not set. */
    skipNiceBelow: NonNegMoney.optional(),
    /** The probability a goal must reach to count as affordable (a flexible goal's earliest date, FR-GOAL-11). */
    targetProbability: Fraction.default(0.8),
  })
  .prefault({})

export const ExpenseItem = z.object({
  label: z.string(),
  /** The ledger expense account this line plans for [FR-MIG-2]. */
  ledgerAcctId: z.string().optional(),
  /** Annual amount in base-date dollars (or nominal when indexing is 'none'); for oneTime, the total amount. */
  annual: NonNegMoney,
  start: YearMonth,
  end: YearMonth.optional(),
  indexing: Indexing.default('inflation'),
  oneTime: z.boolean().default(false),
  /** Scaled by survivorFraction after the first death [FR-EXP-2]. */
  perPerson: z.boolean().default(false),
  /** Counts as an itemized deduction: a charitable gift or a medical cost [FR-TAX-6]. */
  deductible: z.enum(['charity', 'medical']).optional(),
  /** Off leaves the row in place but out of the model, as if it were not there. */
  included: z.boolean().default(true),
})

/**
 * Personal property tax from the bill, on a vehicle or other property, in base-date dollars and indexed [FR-TAX-13,
 * D: OQ-TAX-6]. It is paid only in years the state of residence levies it, and is deductible as SALT when itemizing.
 */
export const PersonalPropertyTax = z.object({
  label: z.string(),
  annual: NonNegMoney,
  start: YearMonth,
  end: YearMonth.optional(),
  indexing: Indexing.default('inflation'),
  /** Off leaves the row in place but out of the model, as if it were not there. */
  included: z.boolean().default(true),
})

/**
 * Health coverage before Medicare [FR-RET-6]: COBRA, an employer plan, or an ACA marketplace plan (with the premium
 * tax credit). `cobraMonthly` is the monthly premium paid for whichever coverage it is.
 */
export const Pre65 = z.object({
  coverage: z.enum(['cobra', 'employer', 'aca']).default('cobra'),
  cobraMonthly: NonNegMoney.default(0),
  /** Marketplace only: the benchmark (second-lowest-cost silver) premium for this person, monthly, base-date dollars. */
  acaBenchmarkMonthly: NonNegMoney.optional(),
  start: YearMonth.optional(),
  outOfPocket: NonNegMoney.default(0),
})

export const Healthcare = z
  .object({
    medicalInflationSpread: z.number().finite().min(-0.05).max(0.1).default(0.015),
    pre65: z.object({ person1: Pre65.prefault({}), person2: Pre65.prefault({}) }).prefault({}),
    medicare: z
      .object({
        medigapAnnual: NonNegMoney.default(0),
        outOfPocket: NonNegMoney.default(0),
      })
      .prefault({}),
  })
  .prefault({})

// ---------- scenario: strategy, assumptions, simulation, objective ----------

export const Bracket = z.union([z.literal(0.1), z.literal(0.12), z.literal(0.22), z.literal(0.24), z.literal(0.32)])
export const AccountType = z.enum([
  'cash',
  'taxable',
  'traditional',
  'inherited_traditional',
  'roth',
  'inherited_roth',
  'hsa',
  'deferred_annuity',
])

export const Strategy = z
  .object({
    withdrawal: z.enum(['conventional', 'bracket_fill', 'proportional', 'custom']).default('bracket_fill'),
    targetBracket: Bracket.default(0.12),
    /** Highest IRMAA tier (0 = no surcharge) that bracket-fill may push MAGI into. */
    irmaaCapTier: z.int().min(0).max(5).default(5),
    customOrder: z.array(AccountType).default([]),
    inheritedIraSchedule: z
      .object({ traditional: InheritedSchedule.default('even'), roth: InheritedSchedule.default('back_loaded') })
      .prefault({}),
    rothConversions: z
      .object({
        enabled: z.boolean().default(false),
        upToBracket: Bracket.default(0.22),
        irmaaCapTier: z.int().min(0).max(5).default(5),
        startYear: z.int().optional(),
        until: z.union([z.enum(['claim', 'rmd']), z.int()]).default('claim'),
      })
      .prefault({}),
  })
  .prefault({})

export const TrustFund = z
  .object({
    preset: z.enum(['none', 'trustees_2026_oasi', 'trustees_2026_oasdi', 'custom']).default('trustees_2026_oasi'),
    steps: z.array(z.object({ effective: YearMonth, payablePercent: z.number().min(0).max(100) })).default([]),
  })
  .prefault({})

export const Assumptions = z
  .object({
    inflation: z
      .object({
        mean: z.number().finite().min(-0.05).max(0.2).default(0.025),
        sd: z.number().finite().min(0).max(0.2).default(0.012),
        phi: z.number().finite().min(0).max(0.99).default(0.6),
      })
      .prefault({}),
    returns: z
      .object({
        model: z.enum(['parametric', 'bootstrap', 'deterministic']).default('parametric'),
        crossAccountCorrelation: z.number().min(-1).max(1).default(0.85),
        inflationCorrelation: z.number().min(-1).max(1).default(-0.1),
        realReturnShift: z.number().finite().min(-0.1).max(0.1).default(0),
        volatilityMultiplier: z.number().finite().min(0).max(3).default(1),
        blockLength: z.int().min(1).max(20).default(5),
      })
      .prefault({}),
    mortality: z
      .object({
        mode: z.enum(['stochastic', 'fixed']).default('stochastic'),
        deathAge: z.object({ person1: z.number().default(90), person2: z.number().default(92) }).prefault({}),
        ageOffset: z.object({ person1: z.number().default(0), person2: z.number().default(0) }).prefault({}),
      })
      .prefault({}),
    heirTaxRate: Fraction.default(0.22),
    /** Federal income tax beyond current law [FR-TAX-7]; the defaults are current law. */
    futureTax: z
      .object({
        /** Points added to every ordinary federal rate from `fromYear` (0.03 = +3 points). */
        rateIncrease: z.number().finite().min(-0.1).max(0.2).default(0),
        fromYear: z.int().min(2026).max(2100).default(2030),
        /** Federal brackets and deductions grow this much less than inflation each year. */
        indexingGap: z.number().finite().min(0).max(0.03).default(0),
      })
      .prefault({}),
    realWageGrowth: z.number().finite().min(-0.05).max(0.05).default(0.011),
    /** Real decline in spending per year of retirement (0.01 = 1% a year), from the hand-off [D: OQ-BLD-33]. */
    retirementSpendingDecline: z.number().finite().min(0).max(0.05).default(0),
    /** Scale on nondiscretionary expenses (expenses.items); healthcare and home costs are not scaled. */
    expenseScale: z.number().finite().min(0).max(3).default(1),
    /** Scale on discretionary expenses (expenses.discretionary). */
    discretionaryScale: z.number().finite().min(0).max(3).default(1),
    inheritancesEnabled: z.boolean().default(true),
    inheritanceScale: z.number().finite().min(0).max(3).default(1),
  })
  .prefault({})

export const Simulation = z
  .object({
    paths: z.int().min(100).max(100_000).default(5000),
    seed: z.int().min(0).default(20270101),
    maxAge: z.int().min(85).max(120).default(100),
  })
  .prefault({})

export const Objective = z
  .object({
    metric: z.enum(['median_terminal_real_after_tax']).default('median_terminal_real_after_tax'),
    successFloor: Fraction.default(0.9),
    bequestFloor: Fraction.default(0.5),
    runnerUpTolerance: Fraction.default(0.02),
  })
  .prefault({})

export const ConsoleLever = z.object({
  path: z.string(),
  min: z.number(),
  max: z.number(),
  step: z.number().positive(),
  label: z.string().optional(),
})

export const Scenario = z.object({
  id: z.string(),
  name: z.string(),
  trustFund: TrustFund,
  accounts: z.array(Account).default([]),
  /** Each adult's pay and saving from it, through their retirement date [FR-BLD-1, FR-BLD-2]. */
  work: z.object({ person1: Work, person2: Work }).prefault({}),
  /** Student loans, auto loans, cards and other debts, and how extra money pays them down [FR-GOAL-5, FR-GOAL-7]. */
  debts: z.array(Debt).default([]),
  debtStrategy: DebtStrategy,
  saving: Saving,
  /** Goals in either phase, funded by the waterfall while working and by withdrawals in retirement [FR-GOAL-1]. */
  goals: z.array(Goal).default([]),
  goalSettings: GoalSettings,
  home: Home.optional(),
  realEstate: z.array(RealEstate).default([]),
  inheritances: z.array(Inheritance).default([]),
  income: z
    .object({
      annuities: z.array(Annuity).default([]),
      streams: z.array(IncomeStream).default([]),
      /** Pensions with a choice still to make [P15.12]. */
      choices: z.array(PensionChoice).default([]),
    })
    .prefault({}),
  expenses: z
    .object({
      survivorFraction: Fraction.default(0.75),
      bequestTarget: NonNegMoney.default(0),
      /** Nondiscretionary expenses (needs), scaled by assumptions.expenseScale. */
      items: z.array(ExpenseItem).default([]),
      /** Discretionary expenses (wants: travel, gifts, hobbies), scaled by assumptions.discretionaryScale. */
      discretionary: z.array(ExpenseItem).default([]),
    })
    .prefault({}),
  healthcare: Healthcare,
  personalPropertyTaxes: z.array(PersonalPropertyTax).default([]),
  strategy: Strategy,
  assumptions: Assumptions,
  simulation: Simulation,
  objective: Objective,
  consoleLevers: z.array(ConsoleLever).default([]),
})

/** With one adult, nothing may belong to Person 2. */
function noPerson2(
  f: {
    household: { people: { person2?: unknown } }
    scenarios: {
      accounts: ({ owner?: string } | { beneficiary?: string })[]
      inheritances: { heir: string }[]
      income: { annuities: { owner?: string }[]; streams: { owner?: string }[] }
    }[]
  },
  ctx: z.RefinementCtx,
) {
  if (f.household.people.person2) return
  const bad = (path: (string | number)[]) =>
    ctx.addIssue({ code: 'custom', path, message: 'there is no Person 2 in this household' })
  for (const [i, s] of f.scenarios.entries()) {
    for (const [j, a] of s.accounts.entries()) {
      if ('owner' in a && a.owner === 'person2') bad(['scenarios', i, 'accounts', j, 'owner'])
      if ('beneficiary' in a && a.beneficiary === 'person2') bad(['scenarios', i, 'accounts', j, 'beneficiary'])
    }
    for (const [j, h] of s.inheritances.entries())
      if (h.heir === 'person2') bad(['scenarios', i, 'inheritances', j, 'heir'])
    for (const [j, a] of s.income.annuities.entries())
      if (a.owner === 'person2') bad(['scenarios', i, 'income', 'annuities', j, 'owner'])
    for (const [j, a] of s.income.streams.entries())
      if (a.owner === 'person2') bad(['scenarios', i, 'income', 'streams', j, 'owner'])
  }
}

/** The engine's input [P15.2]: the plan with every fact filled in from the ledger (frozen at schema version 4). */
export const EngineHousehold = z
  .object({
    schemaVersion: z.literal(ENGINE_SCHEMA_VERSION),
    household: Household,
    scenarios: z.array(Scenario).min(1),
  })
  .superRefine(noPerson2)

/** A scenario as the plan stores it [P15.2]: accounts are linked or planned. */
/** A linked home's facts that a scenario replaces [P15.4]: value, basis, and costs the budget would give. */
export const HomeOverride = z.object({
  value: NonNegMoney.optional(),
  basis: NonNegMoney.optional(),
  costs: z
    .object({
      propertyTax: NonNegMoney.optional(),
      insurance: NonNegMoney.optional(),
      maintenance: NonNegMoney.optional(),
    })
    .optional(),
})

/**
 * The home as the plan stores it [P15.3, P15.4]: its mortgage is one of the debts. A home linked to the ledger's
 * `primary-home` account takes its value from the account's balance and its basis from the account's cost basis, and,
 * when the scenario's spending comes from the budget, its costs from the budget's lines on home roles; `override`
 * replaces any of them in this scenario. A planned home (no account yet) keeps its own value and basis. `costs` are the
 * entered costs, used when they don't come from the budget.
 */
export const PlanHome = Home.omit({ mortgage: true, value: true, basis: true })
  .extend({
    ledgerAcctId: z.string().optional(),
    value: NonNegMoney.optional(),
    basis: NonNegMoney.optional(),
    override: HomeOverride.optional(),
  })
  .superRefine((h, ctx) => {
    if (!h.ledgerAcctId && h.value === undefined)
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'A planned home needs its value.' })
  })

/** A linked property's facts that a scenario replaces [P15.5]. */
export const RealEstateOverride = z.object({
  value: NonNegMoney.optional(),
  basis: NonNegMoney.optional(),
  propertyTax: NonNegMoney.optional(),
  otherCosts: NonNegMoney.optional(),
  rent: NonNegMoney.optional(),
})

/**
 * Other real estate as the plan stores it [P15.5]: linked to an `other-real-estate` account, whose balance is the
 * value and cost basis the basis, with costs and rent from the budget's lines linked to the property; or planned, with
 * its own facts. The scenario keeps appreciation, the sale plan and where the proceeds go.
 */
export const PlanRealEstate = z
  .object({
    id: z.string().optional(),
    label: z.string().optional(),
    ledgerAcctId: z.string().optional(),
    /** False leaves a linked property out of this scenario. */
    included: z.boolean().optional(),
    value: NonNegMoney.optional(),
    basis: NonNegMoney.optional(),
    propertyTax: NonNegMoney.optional(),
    otherCosts: NonNegMoney.optional(),
    rent: NonNegMoney.optional(),
    appreciation: Volatile.prefault({ mean: 0.03, sd: 0.06 }),
    sale: SalePlan,
    proceedsTo: z.string().optional(),
    override: RealEstateOverride.optional(),
  })
  .superRefine((r, ctx) => {
    if (r.ledgerAcctId) return
    if (!r.label) ctx.addIssue({ code: 'custom', path: ['label'], message: 'A planned property needs a name.' })
    if (r.value === undefined)
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'A planned property needs its value.' })
  })

/** A linked annuity's facts that a scenario replaces [P15.6]: the pension statement's or contract's, as entered. */
export const AnnuityOverride = z.object({
  owner: Person.optional(),
  monthly: NonNegMoney.optional(),
  start: YearMonth.optional(),
  colaPercent: z.number().finite().min(0).max(0.2).optional(),
  survivorPercent: Fraction.optional(),
  qualified: z.boolean().optional(),
  exclusionRatio: Fraction.optional(),
  basis: NonNegMoney.optional(),
  /** The account that pays for an annuity, the amount used and the quote's premium [FR-RET-11]. */
  fundedBy: z.string().optional(),
  amountUsed: NonNegMoney.optional(),
  quotePremium: NonNegMoney.optional(),
})

/**
 * A pension or annuity as the plan stores it [P15.6, U4]: linked to an income account in the `pension` or `annuity`
 * role, whose attributes give the payout facts, each overridable; or planned (a pension that hasn't started and has
 * no account yet), with its own facts.
 */
export const PlanAnnuity = z
  .object({
    ledgerAcctId: z.string().optional(),
    included: z.boolean().optional(),
    label: z.string().optional(),
    owner: Person.optional(),
    monthly: NonNegMoney.optional(),
    start: YearMonth.optional(),
    colaPercent: z.number().finite().min(0).max(0.2).optional(),
    survivorPercent: Fraction.optional(),
    qualified: z.boolean().optional(),
    exclusionRatio: Fraction.optional(),
    basis: NonNegMoney.optional(),
    fundedBy: z.string().optional(),
    amountUsed: NonNegMoney.optional(),
    quotePremium: NonNegMoney.optional(),
    override: AnnuityOverride.optional(),
  })
  .superRefine((a, ctx) => {
    if (a.ledgerAcctId) return
    for (const k of ['label', 'owner', 'monthly', 'start'] as const)
      if (a[k] === undefined) ctx.addIssue({ code: 'custom', path: [k], message: `A planned annuity needs its ${k}.` })
  })

/** A linked income stream's facts that a scenario replaces [P15.6]. */
export const StreamOverride = z.object({
  owner: OwnerJ.optional(),
  annual: NonNegMoney.optional(),
  start: YearMonth.optional(),
  end: YearMonth.optional(),
  indexing: Indexing.optional(),
})

/**
 * An income stream as the plan stores it [P15.6, U4]: linked to an `other-taxable-income` or
 * `other-non-taxable-income` account (the role gives its tax) with a yearly amount; or planned ("consulting after I
 * retire"), with its own facts.
 */
export const PlanStream = z
  .object({
    ledgerAcctId: z.string().optional(),
    included: z.boolean().optional(),
    label: z.string().optional(),
    owner: OwnerJ.optional(),
    annual: NonNegMoney.optional(),
    start: YearMonth.optional(),
    end: YearMonth.optional(),
    indexing: Indexing.optional(),
    tax: z.enum(['ordinary', 'tax_free']).optional(),
    override: StreamOverride.optional(),
  })
  .superRefine((a, ctx) => {
    if (a.ledgerAcctId) return
    for (const k of ['label', 'annual', 'start'] as const)
      if (a[k] === undefined) ctx.addIssue({ code: 'custom', path: [k], message: `A planned stream needs its ${k}.` })
  })

/**
 * Saving from pay as the plan stores it [P15.7, U3, Q22]. Linked (`ledgerAcctId`): a paycheck template's line to that
 * retirement or HSA account gives the share of pay and the account's role the Roth share; `percent`, `amount` and
 * `rothShare` here override them. The match and employer contribution are always the scenario's (the stub doesn't
 * show the formula). `included: false` leaves the line out. Planned (no `ledgerAcctId`): saving the paychecks don't
 * show, such as an IRA, with its own facts, as before.
 */
export const PlanWorkContribution = z
  .object({
    ledgerAcctId: z.string().optional(),
    included: z.boolean().optional(),
    account: z.string().optional(),
    percent: Fraction.optional(),
    amount: NonNegMoney.optional(),
    rothShare: Fraction.optional(),
    match: z.array(MatchTier).max(2).default([]),
    nonElective: Fraction.default(0),
  })
  .superRefine((c, ctx) => {
    if (!c.ledgerAcctId && !c.account)
      ctx.addIssue({ code: 'custom', path: ['account'], message: 'Planned saving needs its account.' })
  })

/**
 * An adult's work as the plan stores it [P15.7, U3, Q6]: with paycheck templates, `salary` empty means the templates'
 * gross a year and a value is this scenario's own; without templates it's entered, as before (empty is no pay).
 * Growth, dated changes, bonuses and the retirement month are the future, as before.
 */
export const PlanWork = z
  .object({
    salary: NonNegMoney.optional(),
    realGrowth: z.number().finite().min(-0.05).max(0.1).optional(),
    changes: z.array(WageChange).default([]),
    bonuses: z.array(Bonus).default([]),
    retireAt: YearMonth.optional(),
    contributions: z.array(PlanWorkContribution).default([]),
    businesses: z.array(Business).default([]),
  })
  .prefault({})

/**
 * The planning groups spending changes can target [P15.9, U5]: the budget's groups the plan takes as spending. Taxes,
 * healthcare and debt interest are the plan's own models, so they take no changes.
 */
export const SpendingGroup = z.enum(['essential', 'discretionary', 'housing', 'giving', 'other'])

/**
 * A dated change to spending [P15.9, U5, Q11, FR-BUD-23]: "childcare ends in 2031", "wants −20% at 75", "needs
 * +$6,000 when we retire". It targets a planning group or one budget (expense) account, and is either an amount a year
 * in base-date dollars (negative lowers spending), indexed like an expense line, or a percent of the target's spending
 * while it runs (−100% stops it). The base is the budget's spending for years 1 and 2, carried forward.
 */
export const SpendingChange = z
  .object({
    label: z.string().max(200).default(''),
    group: SpendingGroup.optional(),
    /** A ledger expense account; its planning group comes from its role. */
    ledgerAcctId: z.string().min(1).optional(),
    /** A year, in base-date dollars (nominal when indexing is 'none'); negative lowers spending. */
    annual: z.number().finite().optional(),
    /** A share of the target's spending while the change runs: −0.2 is 20% less, −1 stops it. */
    percent: z.number().finite().min(-1).max(10).optional(),
    start: YearMonth,
    end: YearMonth.optional(),
    /** An amount's indexing; the target's own (its role's, else inflation) when not set. */
    indexing: Indexing.optional(),
    /** An amount scaled by the survivor fraction after the first death; its group's rule when not set (Q19). */
    perPerson: z.boolean().optional(),
    /** An amount that counts as an itemized deduction; its account's role's rule when not set [FR-TAX-6]. */
    deductible: z.enum(['charity', 'medical']).optional(),
    /** Off leaves the row in place but out of the model, as if it were not there. */
    included: z.boolean().default(true),
  })
  .superRefine((c, ctx) => {
    if ((c.group === undefined) === (c.ledgerAcctId === undefined))
      ctx.addIssue({ code: 'custom', path: ['group'], message: 'A change targets a group or an account, not both.' })
    if ((c.annual === undefined) === (c.percent === undefined))
      ctx.addIssue({ code: 'custom', path: ['annual'], message: 'A change is an amount or a percent, not both.' })
    if (c.percent !== undefined && (c.indexing !== undefined || c.perPerson !== undefined || c.deductible))
      ctx.addIssue({ code: 'custom', path: ['indexing'], message: 'A percent follows its target’s settings.' })
    if (c.end !== undefined && c.end < c.start)
      ctx.addIssue({ code: 'custom', path: ['end'], message: 'A change ends after it starts.' })
  })

/**
 * The planning groups a scenario can set its own yearly spending for (Q20): every group the plan takes from the
 * budget, debt interest included (a mortgage's interest is spending while the scenario has no home).
 */
export const SpendingOverrideGroup = z.enum([...SpendingGroup.options, 'debt-interest'])

/**
 * A scenario's spending [P15.10, U5, FR-BUD-23]: the budget's planning groups for years 1 and 2, carried forward,
 * with dated changes (`spendingChanges`). `override` sets a group's own yearly amount in base-date dollars, indexed
 * with inflation from January of the base year, in place of the budget's (Q20: a scenario that had entered expenses
 * keeps their totals). No expense lists: spending is the budget's.
 */
export const PlanExpenses = z
  .object({
    survivorFraction: Fraction.default(0.75),
    bequestTarget: NonNegMoney.default(0),
    override: z.partialRecord(SpendingOverrideGroup, NonNegMoney).optional(),
  })
  .prefault({})

/**
 * A scenario as the plan stores it [P15.2–P15.10]: accounts, debts, the home, real estate and income link to the
 * ledger, and spending is the budget's with dated changes. A one-time cost is a goal (P15.8, U6).
 */
export const PlanScenarioBase = Scenario.extend({
  accounts: z.array(PlanAccount).default([]),
  debts: z.array(PlanDebt).default([]),
  home: PlanHome.optional(),
  realEstate: z.array(PlanRealEstate).default([]),
  income: z
    .object({ annuities: z.array(PlanAnnuity).default([]), streams: z.array(PlanStream).default([]) })
    .prefault({}),
  work: z.object({ person1: PlanWork, person2: PlanWork }).prefault({}),
  expenses: PlanExpenses,
  /**
   * Dated changes to the budget's spending [P15.9, U5]. Applied in order of start; a percent scales what its target
   * spends at that point.
   */
  spendingChanges: z.array(SpendingChange).optional(),
})

export const PlanScenario = PlanScenarioBase

/** What the .plens file stores [FR-STO-8, P15.2]: versioned; only the current version is read (P15.13). */
export const PlanDocument = z
  .object({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    household: Household,
    scenarios: z.array(PlanScenario).min(1),
  })
  .superRefine(noPerson2)

export type EngineHousehold = z.output<typeof EngineHousehold>
export type EngineHouseholdInput = z.input<typeof EngineHousehold>
export type PlanDocument = z.output<typeof PlanDocument>
export type PlanDocumentInput = z.input<typeof PlanDocument>
export type PlanScenarioT = z.output<typeof PlanScenario>
export type SpendingChangeT = z.output<typeof SpendingChange>
export type SpendingGroupT = z.output<typeof SpendingGroup>
export type SpendingOverrideGroupT = z.output<typeof SpendingOverrideGroup>
export type PlanExpensesT = z.output<typeof PlanExpenses>
export type PlanAccountT = z.output<typeof PlanAccount>
export type PlanDebtT = z.output<typeof PlanDebt>
export type PlanDebtKindT = z.output<typeof PlanDebtKind>
export type DebtOverrideT = z.output<typeof DebtOverride>
export type PlanHomeT = z.output<typeof PlanHome>
export type HomeOverrideT = z.output<typeof HomeOverride>
export type RealEstateT = z.output<typeof RealEstate>
export type PlanAnnuityT = z.output<typeof PlanAnnuity>
export type PlanStreamT = z.output<typeof PlanStream>
export type AnnuityOverrideT = z.output<typeof AnnuityOverride>
export type StreamOverrideT = z.output<typeof StreamOverride>
export type PlanRealEstateT = z.output<typeof PlanRealEstate>
export type RealEstateOverrideT = z.output<typeof RealEstateOverride>
export type AccountOverrideT = z.output<typeof AccountOverride>
export type HouseholdT = z.output<typeof Household>
export type ScenarioT = z.output<typeof Scenario>
export type AccountT = z.output<typeof Account>
export type InheritanceT = z.output<typeof Inheritance>
export type ExpenseItemT = z.output<typeof ExpenseItem>
export type WorkT = z.output<typeof Work>
export type BusinessT = z.output<typeof Business>
export type DebtT = z.output<typeof Debt>
export type DebtStrategyT = z.output<typeof DebtStrategy>
export type RefinanceT = z.output<typeof Refinance>
export type PlanContributionT = z.output<typeof PlanContribution>
export type PlanWorkT = z.output<typeof PlanWork>
export type PlanWorkContributionT = z.output<typeof PlanWorkContribution>
export type GoalT = z.output<typeof Goal>
export type GoalKindT = z.output<typeof GoalKind>
export type PersonalPropertyTaxT = z.output<typeof PersonalPropertyTax>
export type IncomeStreamT = z.output<typeof IncomeStream>
export type AnnuityT = z.output<typeof Annuity>
export type PensionChoiceT = z.output<typeof PensionChoice>
export type PensionOptionT = z.output<typeof PensionOptionE>
export type HomeT = z.output<typeof Home>
export type ReturnSpecT = z.output<typeof ReturnSpec>
export type IndexingT = z.output<typeof Indexing>
export type PersonT = z.output<typeof Person>
export type DependentT = z.output<typeof Dependent>
export type AdultT = z.output<typeof Person1>
export type SsStatusT = z.output<typeof SsStatus>
export type OwnerT = z.output<typeof OwnerJ>
export type AccountTypeT = z.output<typeof AccountType>
export type BracketT = z.output<typeof Bracket>
