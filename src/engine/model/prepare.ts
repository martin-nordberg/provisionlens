// Turns a validated household file + scenario into the engine's prepared form: everything that does not depend
// on random draws or the claiming date is resolved once here.
import type { EngineHousehold, ScenarioT, WorkT } from '../../schema/model.ts'
import { type InheritedRules, inheritedRules } from '../accounts/inheritedIra.ts'
import { makeMortgage } from '../accounts/mortgage.ts'
import type { EngineProperty } from '../accounts/property.ts'
import {
  type EngineContribution,
  mortgageSchedule,
  type PreparedDebts,
  prepareContributions,
  prepareDebts,
  seHealthPremiums,
} from '../building/prepareBuilding.ts'
import { hasWork, projectProfit, projectWages } from '../building/wages.ts'
import { type EngineAnnuity, toEngineAnnuity } from '../cashflow/annuities.ts'
import type { ExpenseItem, IncomeStream } from '../cashflow/expenses.ts'
import { claimCandidates, parseYM, SsaAge, taxBirthYear, type YM, ym, ymYear } from '../core/dates.ts'
import { goalDependents, vehicleLoans, vehiclePropertyTaxes, wagePauses } from '../goals/kinds/family.ts'
import { projectLoans, projectValueAdds } from '../goals/kinds/home.ts'
import { goalProperties } from '../goals/kinds/house.ts'
import { applyDownsizing, handOffMonth } from '../goals/kinds/retirement.ts'
import { type EngineGoal, prepareGoals } from '../goals/model.ts'
import { type EngineDependent, prepareDependents } from '../household/dependents.ts'
import { encodePair } from '../recommend/claims.ts'
import { ssaRules } from '../rules/tables.ts'
import { PRESET_MIX } from '../sim/bootstrap.ts'
import { resolveReturn } from '../sim/returnPresets.ts'
import { type Haircut, haircutSchedule } from '../ss/haircut.ts'
import { PiaCalculator, projectedAwi, type StatementCheck, statementCrossCheck, taxableMax } from '../ss/pia.ts'
import { piaFromCurrentBenefit } from '../ss/spouse.ts'
import type { PersonalPropertyItem } from '../tax/property.ts'
import { residenceInYear, stateModel } from '../tax/state/index.ts'
import type { StateTaxModel } from '../tax/state/parameterized.ts'
import type { PersonIndex, SolverKind } from '../withdraw/solver.ts'

export type EngineAccount = {
  index: number
  label: string
  kind: SolverKind
  owner: PersonIndex
  joint: boolean
  balance: number
  /** A taxable account's cost basis; a deferred annuity's remaining investment in the contract [FR-RET-10]. */
  basis: number
  mean: number
  sd: number
  fee: number
  dividendYield: number
  cashRate: number
  cashTargetMonths: number
  currentEmployer: boolean
  inherited: (InheritedRules & { schedule: 'even' | 'back_loaded' | 'bracket_aware' }) | null
  hsaContribution: number
  hsaPayMedicalFirst: boolean
  proxyMix: { stocks: number; bonds: number; cash: number } | null
  /** A 529: only the goals it funds draw it; the withdrawal strategy never does [FR-GOAL-3]. */
  goalOnly?: boolean
  /** A 401(k) (traditional or Roth): leaving work at 55 or later frees it of the early-distribution tax [FR-TAX-15]. */
  employerPlan?: boolean
  /**
   * A Roth account's earnings: the part of its balance beyond contributions and conversions, taxed and with the
   * additional tax if drawn before 59½ [FR-TAX-15]. Returns add to it; deposits don't.
   */
  earnings?: number
  /** Taken over by the survivor at a spouse's death: no early-distribution tax (a beneficiary's) [FR-TAX-15]. */
  tookOver?: boolean
}

export type EngineInheritance = {
  index: number
  label: string
  heir: PersonIndex
  decedentBirthDate: string
  decedentSex: 'male' | 'female'
  timing: ScenarioT['inheritances'][number]['timing']
  /** Base-date amounts after the inheritance scale; zero when inheritances are disabled. */
  amounts: { traditionalIra: number; rothIra: number; nonIra: number }
  growth: { realRate: number; annualSpendDown: number }
  probability: number
  ifHeirPredeceases: 'surviving_spouse' | 'lost'
  beneficiaryClass: 'designated' | 'eligible_designated'
  /** Placeholder account indexes that receive the IRA parts. */
  accountIndex: { traditional: number; roth: number }
}

/** A person's Social Security [FR-HH-3]: an earnings record (not yet claiming) or a benefit already started. */
export type EngineSs =
  | {
      kind: 'not_claiming'
      pia: PiaCalculator
      /** The claim assumed when this person's claim isn't the one searched (FRA unless planned). */
      plannedClaim: YM
    }
  | {
      kind: 'claiming'
      claimed: YM
      currentMonthly: number
      /** PIA in base-year dollars (COLAs through the base year included). */
      pia: number
    }

export type EnginePerson = {
  /** False for the placeholder second adult of a one-adult household (dead before the base date). */
  present: boolean
  name: string
  birthDate: string
  sex: 'male' | 'female'
  age: SsaAge
  birthYear: number
  /** The birth year for tax ages (a January 1 birthday counts the year before, taxBirthYear). */
  taxBirthYear: number
  earnings: { year: number; wages: number; selfEmployment: number }[]
  /** The scenario's work model for this adult, and the month wages stop (null: no planned retirement) [FR-BLD-3]. */
  work: WorkT
  retireYM: YM | null
  /**
   * The year this adult leaves work (the planned retirement, or the last year with earnings when there's no pay now),
   * for the separation-from-service exception [FR-TAX-15]; null while working with no planned retirement.
   */
  leftWorkYear: number | null
  pre65: {
    coverage: 'cobra' | 'employer' | 'aca'
    cobraMonthly: number
    cobraStart: YM
    outOfPocket: number
    /** Marketplace benchmark premium (monthly, base-date dollars). */
    acaBenchmarkMonthly: number
  }
  fixedDeathAge: number
  ageOffset: number
  ss: EngineSs
}

export type Prepared = {
  scenario: ScenarioT
  baseYM: YM
  baseYear: number
  /** Last simulated year: the younger adult reaches maxAge. */
  endYear: number
  /** Person 1 and Person 2; a one-adult household has a placeholder Person 2 (`present` false). */
  people: [EnginePerson, EnginePerson]
  /** The state tax model for each simulated year (index = year - baseYear) [FR-HH-6, FR-TAX-11]. */
  stateByYear: StateTaxModel[]
  /** Personal property taxes from the bill [FR-TAX-13]. */
  personalPropertyTaxes: PersonalPropertyItem[]
  /** Children and other dependents [FR-HH-4]. */
  dependents: EngineDependent[]
  /**
   * The people whose claiming months are searched: those not yet claiming and within 10 years of 62 at the base
   * date [FR-RET-2, FR-RET-3]. Others use their planned claim (FRA unless set), as an assumption.
   */
  claimants: PersonIndex[]
  /** The first searched person, or null when nobody's claim is searched. */
  claimant: PersonIndex | null
  /**
   * Claim keys to evaluate (./recommend/claims.ts): claiming months for one searched person, yearly pairs for two
   * (the quarterly pairs are narrowed by jointPrefilter), or just the base month when nobody's claim is searched.
   */
  candidates: number[]
  /** Every quarterly pair, when two people's claims are searched [NFR-SIM-4]. */
  pairCandidates: number[]
  accounts: EngineAccount[]
  expenses: ExpenseItem[]
  incomes: IncomeStream[]
  haircut: Haircut
  priorMagi: Map<number, number>
  statementCheck: StatementCheck | null
  /** Nominal AWI growth used for PIA projections (mean inflation + real wage growth). */
  awiGrowth: number
  /** Payable fraction of benefits by month, indexed from baseYM [FR-TF-1]. */
  haircutByMonth: Float64Array
  /** OASDI taxable maximum by year, indexed from baseYear. */
  taxableMaxByYear: Float64Array
  /** Future inheritances [§3.9]; placeholders keep the account list identical when they are disabled. */
  inheritances: EngineInheritance[]
  /** Home (first, if any) and inherited real estate [FR-ACC-7, FR-INH-7]. */
  properties: EngineProperty[]
  annuities: EngineAnnuity[]
  /** Pension lump sums rolled into a traditional IRA [P15.12]: nominal dollars into `accountIndex` in `month`. */
  rollovers: { label: string; month: YM; amount: number; accountIndex: number }[]
  /** Saving from pay, resolved to accounts [FR-BLD-2]. */
  contributions: EngineContribution[]
  /** Self-employed health insurance premiums per adult, base-date dollars [FR-BLD-11]. */
  seHealth: [number, number]
  /** Debts other than the mortgage, run to the base date [FR-GOAL-5, FR-GOAL-7]. */
  debts: PreparedDebts
  /** Goals in either phase [FR-GOAL-1, FR-GOAL-36]. */
  goals: EngineGoal[]
  /**
   * The emergency fund goal's settings for the waterfall [FR-GOAL-2, D: OQ-BLD-17]: its account, and its target as
   * months of essential spending or a fixed amount (base-date dollars); null without one.
   */
  emergency: { account: number; months: number; fixed: number | null } | null
  /** Projected bonuses by year (both adults, nominal), the windfalls windfall giving shares [FR-GOAL-25]. */
  bonusByYear: Float64Array
  /** The year retirement begins for the spending decline: the hand-off year, or the base year without a work model. */
  retireYear: number
  /** Value home projects add to the home: the month and nominal amount [FR-GOAL-17, D: OQ-BLD-25]. */
  homeValueAdds: { month: YM; amount: number; cost: number }[]
}

export function accountKind(a: ScenarioT['accounts'][number]): SolverKind {
  switch (a.type) {
    case 'traditional_ira':
    case 'traditional_401k':
      return 'traditional'
    case 'roth_ira':
    case 'roth_401k':
      return 'roth'
    case 'inherited_ira':
      return a.flavor === 'roth' ? 'inherited_roth' : 'inherited_traditional'
    case 'hsa':
      return 'hsa'
    case 'taxable':
      return 'taxable'
    case 'cash':
      return 'cash'
    case 'deferred_annuity':
      return 'deferred_annuity'
    case 'education_529':
      // Tax-free growth and withdrawals, like a Roth; only its goals draw it (EngineAccount.goalOnly).
      return 'roth'
  }
}

const TYPE_LABELS: Record<ScenarioT['accounts'][number]['type'], string> = {
  traditional_ira: 'Traditional IRA',
  traditional_401k: 'Traditional 401(k)',
  roth_ira: 'Roth IRA',
  roth_401k: 'Roth 401(k)',
  inherited_ira: 'Inherited IRA',
  hsa: 'HSA',
  taxable: 'Taxable',
  cash: 'Cash',
  education_529: '529 plan',
  deferred_annuity: 'Deferred annuity',
}

function defaultLabel(acc: ScenarioT['accounts'][number]): string {
  const who = 'owner' in acc ? acc.owner : acc.beneficiary
  const name =
    acc.type === 'inherited_ira' ? `Inherited ${acc.flavor === 'roth' ? 'Roth' : 'IRA'}` : TYPE_LABELS[acc.type]
  return who === 'joint' ? name : `${name} (${who === 'person1' ? 'Person 1' : 'Person 2'})`
}

const personIndex = (p: 'person1' | 'person2' | 'joint'): PersonIndex => (p === 'person2' ? 1 : 0)

/**
 * An annuity with the account that pays for it [FR-RET-11], found by its ledger id or plan id: a deferred annuity's
 * payments are non-qualified (the basis carries over when the money moves), a traditional account's qualified. A link
 * to an account the plan doesn't have, or of another kind, is ignored.
 */
function fundedAnnuity(
  a: ScenarioT['income']['annuities'][number],
  plan: ScenarioT['accounts'],
  accounts: EngineAccount[],
): EngineAnnuity {
  const e = toEngineAnnuity(a)
  if (a.fundedBy === undefined) return e
  const i = plan.findIndex((x) => x.ledgerAcctId === a.fundedBy || x.id === a.fundedBy)
  const kind = accounts[i]?.kind
  if (kind !== 'deferred_annuity' && kind !== 'traditional') return e
  const reference = a.quotePremium ?? a.amountUsed ?? null
  return {
    ...e,
    qualified: kind === 'traditional',
    basis: kind === 'traditional' ? null : 0,
    funding: { account: i, amountUsed: a.amountUsed ?? null, reference },
  }
}

/**
 * Projected earnings [FR-BLD-1, FR-SS-2]: with pay in the scenario's work model, wages from it replace the household's
 * projected wages from the base year on (self-employment stays as entered); otherwise the household's rows as entered.
 */
function projectedEarnings(
  rows: { year: number; wages: number; selfEmployment: number }[],
  work: WorkT,
  baseYM: YM,
  endYear: number,
  a: ScenarioT['assumptions'],
  pauses: ReturnType<typeof wagePauses> = [],
): { year: number; wages: number; selfEmployment: number }[] {
  if (!hasWork(work)) return rows
  const growth = (1 + a.inflation.mean) * (1 + (work.realGrowth ?? a.realWageGrowth)) - 1
  const baseYear = ymYear(baseYM)
  const projected = projectWages(work, baseYM, endYear, growth, pauses)
  // A business's projected profit replaces the entered self-employment rows [FR-BLD-8].
  const se =
    work.businesses.length > 0
      ? new Map(projectProfit(work, baseYM, endYear, a.inflation.mean, a.realWageGrowth).map((p) => [p.year, p.wages]))
      : new Map(rows.map((r) => [r.year, r.selfEmployment]))
  return [
    ...rows.filter((r) => r.year < baseYear),
    ...projected
      .map((w) => ({ year: w.year, wages: w.wages, selfEmployment: se.get(w.year) ?? 0 }))
      .filter((r) => r.wages > 0 || r.selfEmployment > 0),
    ...rows
      .filter((r) => r.year >= baseYear && !projected.some((w) => w.year === r.year) && r.selfEmployment > 0)
      .map((r) => ({ ...r, wages: 0 })),
  ]
}

export function prepare(file: EngineHousehold, scenarioId?: string): Prepared {
  const hh = file.household
  // A downsizing goal plans the home's sale and any move [FR-GOAL-34].
  const { scenario, moves } = applyDownsizing(file.scenarios.find((s) => s.id === scenarioId) ?? file.scenarios[0]!, hh)
  const baseYM = parseYM(hh.baseDate)
  const baseYear = ymYear(baseYM)
  const a = scenario.assumptions
  const awiGrowth = a.inflation.mean + a.realWageGrowth
  const awi = projectedAwi(awiGrowth)

  const p = hh.people.person1
  // A one-adult household gets a placeholder Person 2: same birth date, no benefits, dead before the base date.
  const s = hh.people.person2 ?? {
    ...p,
    name: '',
    earningsRecord: [],
    earnings: [],
    ss: { status: 'claiming' as const, currentMonthly: 0, claimedDate: hh.baseDate },
  }
  const mk = (
    adult: typeof p,
    pre65: ScenarioT['healthcare']['pre65']['person1'],
    key: 'person1' | 'person2',
    present: boolean,
  ): EnginePerson => {
    const age = new SsaAge(adult.birthDate)
    const work = scenario.work[key]
    const earnings = present
      ? projectedEarnings(
          adult.earnings,
          work,
          baseYM,
          age.birth.year + scenario.simulation.maxAge,
          a,
          wagePauses(scenario, key),
        )
      : adult.earnings
    const ss: EngineSs =
      adult.ss.status === 'claiming'
        ? {
            kind: 'claiming',
            claimed: parseYM(adult.ss.claimedDate),
            currentMonthly: adult.ss.currentMonthly,
            pia: present ? piaFromCurrentBenefit(adult.ss.currentMonthly, parseYM(adult.ss.claimedDate), age) : 0,
          }
        : {
            kind: 'not_claiming',
            pia: new PiaCalculator(
              { birthDate: adult.birthDate, record: adult.earningsRecord, projected: earnings },
              awi,
            ),
            plannedClaim: adult.ss.plannedClaim ? parseYM(adult.ss.plannedClaim) : age.fraMonth,
          }
    return {
      present,
      name: adult.name,
      birthDate: adult.birthDate,
      sex: adult.sex,
      age,
      birthYear: age.birth.year,
      taxBirthYear: taxBirthYear(adult.birthDate),
      earnings,
      work,
      retireYM: work.retireAt ? parseYM(work.retireAt) : null,
      leftWorkYear: leftWorkYear(work, adult.earningsRecord, adult.earnings),
      pre65: {
        coverage: pre65.coverage,
        acaBenchmarkMonthly: pre65.acaBenchmarkMonthly ?? pre65.cobraMonthly,
        cobraMonthly: pre65.cobraMonthly,
        cobraStart: pre65.start ? parseYM(pre65.start) : baseYM,
        outOfPocket: pre65.outOfPocket,
      },
      fixedDeathAge: a.mortality.deathAge[key],
      ageOffset: a.mortality.ageOffset[key],
      ss,
    }
  }
  const people: [EnginePerson, EnginePerson] = [
    mk(p, scenario.healthcare.pre65.person1, 'person1', true),
    mk(s, scenario.healthcare.pre65.person2, 'person2', hh.people.person2 !== undefined),
  ]
  // A claim is searched only within 10 years of age 62 [FR-RET-3, D: OQ-RET-2].
  const searchable = (pe: EnginePerson) =>
    pe.present &&
    pe.ss.kind === 'not_claiming' &&
    pe.age.ageAt(baseYM) >= 52 * 12 &&
    claimCandidates(pe.age, baseYM).length > 0
  const claimants = ([0, 1] as const).filter((i) => searchable(people[i]))
  const claimant: PersonIndex | null = claimants[0] ?? null
  const single = claimant === null ? [baseYM] : claimCandidates(people[claimant].age, baseYM)
  const pairCandidates =
    claimants.length === 2
      ? claimCandidates(people[0].age, baseYM).flatMap((c1) =>
          claimCandidates(people[1].age, baseYM).map((c2) => encodePair(c1, c2)),
        )
      : []
  // Yearly pairs (every fourth quarter, plus 70) for choosing one in Results.
  const yearly = (age: SsaAge) => {
    const all = claimCandidates(age, baseYM)
    return all.filter((_, i) => i % 4 === 0 || i === all.length - 1)
  }
  const candidates =
    claimants.length === 2
      ? yearly(people[0].age).flatMap((c1) => yearly(people[1].age).map((c2) => encodePair(c1, c2)))
      : single

  // The SSA statement's FRA estimate cross-checks the claimant's (or Person 1's) earnings record.
  let statementCheck: StatementCheck | null = null
  const checked = [hh.people.person1, hh.people.person2][claimant ?? 0]!
  if (checked.ss.status === 'not_claiming' && checked.ss.fraEstimateMonthly && checked.earningsRecord.length > 0) {
    const asOf = checked.ss.estimateAsOf ? ymYear(parseYM(checked.ss.estimateAsOf)) : ssaRules.latestColaYear - 1
    statementCheck = statementCrossCheck(
      { birthDate: checked.birthDate, record: checked.earningsRecord, projected: [] },
      checked.ss.fraEstimateMonthly,
      asOf,
      awi,
    )
  }

  const accounts: EngineAccount[] = scenario.accounts.map((acc, index) => {
    const kind = accountKind(acc)
    const ret = acc.type === 'cash' ? { mean: acc.rate, sd: 0.005 } : resolveReturn(acc.return)
    const owner = acc.type === 'inherited_ira' ? personIndex(acc.beneficiary) : personIndex(acc.owner)
    let inherited: EngineAccount['inherited'] = null
    if (acc.type === 'inherited_ira') {
      const ben = people[owner].birthDate
      const rules = inheritedRules({
        flavor: acc.flavor,
        decedentBirthDate: acc.decedentBirthDate,
        decedentDeathDate: acc.decedentDeathDate,
        beneficiaryBirthDate: ben,
        beneficiaryClass: acc.beneficiaryClass,
      })
      inherited = { ...rules, schedule: acc.schedule ?? scenario.strategy.inheritedIraSchedule[acc.flavor] }
    }
    return {
      index,
      label: acc.label ?? defaultLabel(acc),
      kind,
      owner,
      joint: 'owner' in acc && acc.owner === 'joint',
      balance: acc.balance,
      basis:
        acc.type === 'taxable'
          ? (acc.costBasis ?? acc.balance)
          : acc.type === 'deferred_annuity'
            ? (acc.basis ?? acc.balance)
            : 0,
      mean: ret.mean,
      sd: ret.sd,
      fee: acc.type === 'cash' ? 0 : acc.fee,
      dividendYield: acc.type === 'taxable' ? acc.dividendYield : 0,
      cashRate: acc.type === 'cash' ? acc.rate : 0,
      cashTargetMonths: acc.type === 'cash' ? acc.targetMonths : 0,
      currentEmployer: acc.type === 'traditional_401k' ? acc.currentEmployer : false,
      ...(acc.type === 'education_529' ? { goalOnly: true } : {}),
      ...(acc.type === 'traditional_401k' || acc.type === 'roth_401k' ? { employerPlan: true } : {}),
      // A Roth's contributions are its basis; blank: the whole balance, so no earnings [FR-TAX-15].
      ...(acc.type === 'roth_ira' || acc.type === 'roth_401k'
        ? { earnings: Math.max(0, acc.balance - (acc.basis ?? acc.balance)) }
        : {}),
      inherited,
      hsaContribution: acc.type === 'hsa' ? acc.annualContribution : 0,
      hsaPayMedicalFirst: acc.type === 'hsa' ? acc.payMedicalFirst : false,
      proxyMix:
        acc.type === 'cash'
          ? null
          : (acc.return.proxyMix ??
            (acc.return.preset && acc.return.mean === undefined ? (PRESET_MIX[acc.return.preset] ?? null) : null)),
    }
  })

  // Placeholder accounts for inherited IRAs received later; present even when disabled so that the account list
  // (and with it every random draw) is the same with and without inheritances [FR-MC-4, FR-INH-6].
  const enabled = a.inheritancesEnabled
  const inheritances: EngineInheritance[] = scenario.inheritances.map((h, index) => {
    const heir = personIndex(h.heir)
    const placeholder = (kind: 'inherited_traditional' | 'inherited_roth', what: string): number => {
      const ret = resolveReturn({ preset: 'moderate' })
      accounts.push({
        index: accounts.length,
        label: `${h.label} (${what})`,
        kind,
        owner: heir,
        joint: false,
        balance: 0,
        basis: 0,
        mean: ret.mean,
        sd: ret.sd,
        fee: 0,
        dividendYield: 0,
        cashRate: 0,
        cashTargetMonths: 0,
        currentEmployer: false,
        inherited: null,
        hsaContribution: 0,
        hsaPayMedicalFirst: false,
        proxyMix: null,
      })
      return accounts.length - 1
    }
    const scale = enabled ? a.inheritanceScale : 0
    return {
      index,
      label: h.label,
      heir,
      decedentBirthDate: h.decedentBirthDate,
      decedentSex: h.decedentSex,
      timing: h.timing,
      amounts: {
        traditionalIra: h.amounts.traditionalIra * scale,
        rothIra: h.amounts.rothIra * scale,
        nonIra: h.amounts.nonIra * scale,
      },
      growth: h.growth,
      probability: h.probability,
      ifHeirPredeceases: h.ifHeirPredeceases,
      beneficiaryClass: h.beneficiaryClass,
      accountIndex: {
        traditional: placeholder('inherited_traditional', 'inherited IRA'),
        roth: placeholder('inherited_roth', 'inherited Roth'),
      },
    }
  })

  // Pension choices [P15.12, Q23]: the option picked is an annuity or a lump sum rolled into a traditional IRA. A
  // choice that offers a lump sum gets its IRA whichever option is picked, so the account list (and with it every
  // random draw) is the same for each option and the Console's comparison is like for like [FR-MC-4].
  const pensionAnnuities: EngineAnnuity[] = []
  const rollovers: Prepared['rollovers'] = []
  for (const c of scenario.income.choices) {
    let ira = -1
    if (c.options.some((o) => o.kind === 'lump-sum')) {
      const ret = resolveReturn({ preset: 'moderate' })
      accounts.push({
        index: accounts.length,
        label: `${c.label} (rollover IRA)`,
        kind: 'traditional',
        owner: personIndex(c.owner),
        joint: false,
        balance: 0,
        basis: 0,
        mean: ret.mean,
        sd: ret.sd,
        fee: 0,
        dividendYield: 0,
        cashRate: 0,
        cashTargetMonths: 0,
        currentEmployer: false,
        inherited: null,
        hsaContribution: 0,
        hsaPayMedicalFirst: false,
        proxyMix: null,
      })
      ira = accounts.length - 1
    }
    const o = c.options[Math.min(c.picked, c.options.length - 1)]!
    if (o.kind === 'lump-sum')
      rollovers.push({ label: c.label, month: parseYM(o.date), amount: o.amount, accountIndex: ira })
    // Keep the account [FR-RET-12]: no annuity; the account stays invested.
    else if (o.kind === 'annuity')
      pensionAnnuities.push(
        // A linked annuity's option annuitizes its account on that quote (FR-RET-11); a pension's is qualified.
        fundedAnnuity(
          {
            label: c.label,
            owner: c.owner,
            monthly: o.monthly,
            start: o.start,
            colaPercent: c.colaPercent,
            survivorPercent: o.survivorPercent,
            qualified: true,
            exclusionRatio: c.exclusionRatio ?? 0,
            included: true,
            ...(c.fundedBy !== undefined ? { fundedBy: c.fundedBy } : {}),
            ...(c.amountUsed !== undefined ? { amountUsed: c.amountUsed } : {}),
            ...(o.quotePremium !== undefined ? { quotePremium: o.quotePremium } : {}),
          },
          scenario.accounts,
          accounts,
        ),
      )
  }

  // Roth conversions need a Roth account for each spouse with traditional money; present whether or not
  // conversions are enabled so the random draws are the same either way [FR-WD-4, FR-MC-4].
  for (const owner of [0, 1] as const) {
    const hasTrad = accounts.some((x) => x.kind === 'traditional' && x.owner === owner)
    const hasRoth = accounts.some((x) => x.kind === 'roth' && x.owner === owner && !x.goalOnly)
    if (!hasTrad || hasRoth) continue
    const ret = resolveReturn({ preset: 'moderate' })
    accounts.push({
      index: accounts.length,
      label: `Roth IRA (conversions, ${owner === 0 ? 'Person 1' : 'Person 2'})`,
      kind: 'roth',
      owner,
      joint: false,
      balance: 0,
      basis: 0,
      mean: ret.mean,
      sd: ret.sd,
      fee: 0,
      dividendYield: 0,
      cashRate: 0,
      cashTargetMonths: 0,
      currentEmployer: false,
      inherited: null,
      hsaContribution: 0,
      hsaPayMedicalFirst: false,
      proxyMix: null,
    })
  }

  // Planned homes from house goals [FR-GOAL-4, FR-GOAL-19].
  const purchases = goalProperties(scenario, baseYM)
  // Non-IRA inheritances and sale proceeds need a taxable account to land in.
  if (
    (scenario.inheritances.length > 0 || scenario.home || purchases.length > 0) &&
    !accounts.some((x) => x.kind === 'taxable')
  ) {
    const ret = resolveReturn({ preset: 'moderate' })
    accounts.push({
      index: accounts.length,
      label: 'Taxable (proceeds)',
      kind: 'taxable',
      owner: 0,
      joint: true,
      balance: 0,
      basis: 0,
      mean: ret.mean,
      sd: ret.sd,
      fee: 0,
      dividendYield: 0.015,
      cashRate: 0,
      cashTargetMonths: 0,
      currentEmployer: false,
      inherited: null,
      hsaContribution: 0,
      hsaPayMedicalFirst: false,
      proxyMix: null,
    })
  }

  const properties: EngineProperty[] = []
  const saleOf = (sale: ScenarioT['inheritances'][number]['realEstate'][number]['sale']) => ({
    mode: sale.mode,
    month: sale.date ? parseYM(sale.date) : null,
    floor: sale.liquidFloor,
    costPct: sale.sellingCostPct,
    replacement: sale.replacementCost,
  })
  const lastYear = Math.max(people[0].birthYear, people[1].birthYear) + scenario.simulation.maxAge
  if (scenario.home) {
    const h = scenario.home
    const c = h.costs
    const cut = h.replacementCostCuts
    properties.push({
      label: 'Home',
      primaryResidence: true,
      mortgage: h.mortgage
        ? makeMortgage(h.mortgage.balance, h.mortgage.rate, parseYM(h.mortgage.asOf), h.mortgage.payment)
        : null,
      ...(h.mortgage && mortgageSchedule(h.mortgage, baseYM, lastYear)
        ? { mortgageYears: mortgageSchedule(h.mortgage, baseYM, lastYear)! }
        : {}),
      value: h.value,
      basis: h.basis,
      mean: h.appreciation.mean,
      sd: h.appreciation.sd,
      carrying: c.propertyTax + c.insurance + c.maintenance,
      carryingReplacement:
        c.propertyTax * (1 - cut.propertyTax) +
        c.insurance * (1 - cut.insurance) +
        c.maintenance * (1 - cut.maintenance),
      propertyTax: c.propertyTax,
      propertyTaxReplacement: c.propertyTax * (1 - cut.propertyTax),
      rent: 0,
      sale: saleOf(h.sale),
      inheritance: null,
      sellOnReceipt: false,
    })
  }
  // Real estate is listed even when inheritances are disabled (value 0) so the random draws stay aligned.
  for (const [index, h] of scenario.inheritances.entries()) {
    for (const re of h.realEstate) {
      properties.push({
        label: re.label,
        primaryResidence: false,
        mortgage: null,
        value: enabled ? re.value * a.inheritanceScale : 0,
        basis: 0,
        mean: re.appreciation.mean,
        sd: re.appreciation.sd,
        carrying: re.carryingCosts,
        carryingReplacement: re.carryingCosts,
        // Carrying costs of inherited real estate are not split out, so none is itemized as property tax.
        propertyTax: 0,
        propertyTaxReplacement: 0,
        rent: re.rentalIncome,
        sale: saleOf(re.sale),
        inheritance: index,
        sellOnReceipt: re.disposition === 'sell_on_receipt',
      })
    }
  }

  // After the inherited real estate, so the other properties' random draws are unchanged.
  for (const p of purchases) properties.push(p.property)
  // Other real estate last, so every other property's random draws are unchanged [P15.5, Q21]. Its mortgage, if any,
  // is one of the debts. Rented, its costs are a rental expense against the rent (IRS Pub. 527, "Rental Expenses"),
  // so its property tax isn't itemized; not rented, its property tax is itemized like the home's (Schedule A, line 5b).
  for (const re of scenario.realEstate) {
    const carrying = re.propertyTax + re.otherCosts
    const rented = re.rent > 0
    const to = re.proceedsTo
      ? scenario.accounts.findIndex(
          (a) => a.id === re.proceedsTo || a.ledgerAcctId === re.proceedsTo || a.label === re.proceedsTo,
        )
      : -1
    properties.push({
      label: re.label,
      primaryResidence: false,
      mortgage: null,
      value: re.value,
      basis: re.basis,
      mean: re.appreciation.mean,
      sd: re.appreciation.sd,
      carrying,
      carryingReplacement: carrying,
      propertyTax: rented ? 0 : re.propertyTax,
      propertyTaxReplacement: rented ? 0 : re.propertyTax,
      rent: re.rent,
      rentNet: true,
      sale: { ...saleOf(re.sale), replacement: 0 },
      inheritance: null,
      sellOnReceipt: false,
      ...(to >= 0 ? { proceedsTo: to } : {}),
    })
  }

  const younger = people[0].birthYear >= people[1].birthYear ? people[0] : people[1]
  const endYear = younger.birthYear + scenario.simulation.maxAge
  const haircut = haircutSchedule(scenario.trustFund)
  const nMonths = (endYear - baseYear + 1) * 12
  const haircutByMonth = new Float64Array(nMonths)
  for (let i = 0; i < nMonths; i++) haircutByMonth[i] = haircut(ym(baseYear, 1) + i)
  const taxableMaxByYear = new Float64Array(endYear - baseYear + 1)
  for (let y = baseYear; y <= endYear; y++) taxableMaxByYear[y - baseYear] = taxableMax(y, awi)

  return {
    scenario,
    baseYM,
    baseYear,
    endYear,
    people,
    stateByYear: Array.from({ length: endYear - baseYear + 1 }, (_, i) =>
      stateModel(residenceInYear(hh.state, moves, baseYear + i)),
    ),
    // New-child goals add dependents; vehicle goals add their property tax [FR-GOAL-13, FR-GOAL-8].
    dependents: prepareDependents([...hh.dependents, ...goalDependents(scenario)]),
    personalPropertyTaxes: [...scenario.personalPropertyTaxes, ...vehiclePropertyTaxes(scenario)].filter(
      (t) => t.included,
    ),
    claimants,
    claimant,
    candidates,
    pairCandidates,
    accounts,
    expenses: [
      ...scenario.expenses.items.map((e) => ({ ...e, discretionary: false })),
      ...scenario.expenses.discretionary.map((e) => ({ ...e, discretionary: true })),
    ]
      .filter((e) => e.included)
      .map((e) => {
        // A house purchase stops its rent line the month before [FR-GOAL-4].
        const stop = purchases.find((p) => p.rentLine === e.label)?.property.purchase?.month
        const end = e.end ? parseYM(e.end) : undefined
        return {
          ...e,
          startYM: parseYM(e.start),
          endYM: stop === undefined ? end : Math.min(end ?? Number.POSITIVE_INFINITY, stop - 1),
        }
      }),
    incomes: scenario.income.streams.filter((i) => i.included),
    haircut,
    priorMagi: new Map(Object.entries(hh.priorMagi).map(([y, v]) => [Number(y), v])),
    statementCheck,
    awiGrowth,
    haircutByMonth,
    taxableMaxByYear,
    inheritances,
    properties,
    annuities: [
      ...scenario.income.annuities.filter((a) => a.included).map((a) => fundedAnnuity(a, scenario.accounts, accounts)),
      ...pensionAnnuities,
    ],
    rollovers,
    contributions: prepareContributions(scenario),
    seHealth: seHealthPremiums(scenario),
    // Vehicle goals' loans join the debts at each purchase [D: OQ-BLD-16].
    debts: prepareDebts(
      { ...scenario, debts: [...scenario.debts, ...vehicleLoans(scenario, baseYM), ...projectLoans(scenario, baseYM)] },
      baseYM,
    ),
    homeValueAdds: projectValueAdds(scenario, baseYM),
    bonusByYear: bonusesByYear(scenario, baseYM, baseYear, endYear),
    retireYear: (() => {
      const h = handOffMonth(scenario)
      return h === null ? baseYear : ymYear(h)
    })(),
    goals: prepareGoals(
      scenario,
      {
        birth: [people[0].age.birth, people[1].age.birth],
        dependents: hh.dependents.map((d) => ({
          name: d.name,
          year: Number(d.birthDate.slice(0, 4)),
          month: Number(d.birthDate.slice(5, 7)),
        })),
        meanInflation: a.inflation.mean,
        handOff: handOffMonth(scenario),
      },
      baseYM,
      endYear,
      accounts.map((acc, i) => ({
        id: scenario.accounts[i]?.id,
        label: scenario.accounts[i]?.label ?? acc.label,
        ledgerAcctId: scenario.accounts[i]?.ledgerAcctId,
        balance: acc.balance,
        mean: acc.mean,
        fee: acc.fee,
        ...(acc.goalOnly ? { goalOnly: true } : {}),
      })),
    ),
    emergency: emergencySettings(scenario),
  }
}

/** The emergency fund goal's account and target [FR-GOAL-2, D: OQ-BLD-17]: the first one in the plan. */
function emergencySettings(s: ScenarioT): Prepared['emergency'] {
  const g = s.goals.find((x) => x.included && x.kind === 'emergency-fund')
  if (!g) return null
  const ref = g.funding[0] ?? s.saving.emergencyAccount
  const i = ref
    ? s.accounts.findIndex((a) => a.id === ref || a.label === ref)
    : s.accounts.findIndex((a) => a.type === 'cash')
  if (i < 0 || s.accounts[i]!.type !== 'cash') return null
  const e = g.emergency ?? { basis: 'months', months: 6 }
  return { account: i, months: e.months, fixed: e.basis === 'fixed' ? g.amount : null }
}

/** Both adults' projected bonuses by year (nominal), grown like their pay [FR-BLD-1, FR-GOAL-25]. */
function bonusesByYear(s: ScenarioT, baseYM: YM, baseYear: number, endYear: number): Float64Array {
  const out = new Float64Array(endYear - baseYear + 1)
  if (!s.goals.some((g) => g.included && g.windfall)) return out
  for (const key of ['person1', 'person2'] as const) {
    const w = s.work[key]
    if (w.bonuses.length === 0) continue
    const a = s.assumptions
    const growth = (1 + a.inflation.mean) * (1 + (w.realGrowth ?? a.realWageGrowth)) - 1
    const only = projectWages({ ...w, salary: 0, changes: [] }, baseYM, endYear, growth, wagePauses(s, key))
    for (const y of only) if (y.year >= baseYear && y.year <= endYear) out[y.year - baseYear]! += y.wages
  }
  return out
}

/**
 * The year an adult leaves work [FR-TAX-15]: the planned retirement's; with no pay now, the last year with earnings
 * (in the Social Security record or the projected rows); null while working with no planned retirement.
 */
export function leftWorkYear(
  work: Pick<WorkT, 'salary' | 'retireAt'>,
  record: readonly { year: number; amount: number }[],
  projected: readonly { year: number; wages: number; selfEmployment: number }[],
): number | null {
  if (work.retireAt) return ymYear(parseYM(work.retireAt))
  if (work.salary > 0) return null
  let last: number | null = null
  for (const r of record) if (r.amount > 0 && (last === null || r.year > last)) last = r.year
  for (const r of projected) if (r.wages + r.selfEmployment > 0 && (last === null || r.year > last)) last = r.year
  return last
}
