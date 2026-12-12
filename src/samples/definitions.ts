import type { GoalT } from '@/schema/model.ts'

// The eight sample households [FR-HLP-1, D: OQ-HLP-3, D: OQ-HLP-4, NFR-TEST-12]: synthetic, never derived from real
// data. Each is a set of seeded parameters; ./generate.ts turns one into a ledger with about three years of history,
// this year's budget and next year's draft, goals and a plan. Ages and amounts are as of "today"; the generator
// shifts every date so this year is the current one. The hand-tuned details (names, the loans, the goals) are what
// let each sample tell its story.

export type SampleId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7' | 'S8'

export interface SampleAdult {
  name: string
  age: number
  sex: 'male' | 'female'
  /** Yearly gross pay today. */
  salary?: number
  /** Share of pay into the workplace 401(k). */
  contribution?: number
  /** Age they plan to retire. */
  retireAge?: number
  /** A sole proprietorship's yearly net profit today, with a SEP IRA. */
  selfEmployed?: number
  /** Already claiming Social Security: the monthly benefit now and the age they claimed. */
  claiming?: { monthly: number; age: number }
  /** A pension, monthly. */
  pension?: number
  /**
   * A pension still to start, with a choice to make when the adult retires [P15.12]: single life, joint and survivor
   * at 50% and 100% (monthly, in the year it starts), or a lump sum.
   */
  pensionChoice?: { singleLife: number; joint50: number; joint100: number; lumpSum: number }
}

export interface SampleLoan {
  key: string
  name: string
  role: 'mortgage' | 'federal-student-loan' | 'auto-loan'
  /** Balance when the history starts (about three years ago). */
  balance: number
  rate: number
  payment: number
}

export interface SampleSpend {
  name: string
  category: string
  role: string
  /** Monthly amount today. */
  monthly: number
  /** Several purchases a month on the card (otherwise one bill from checking). */
  card?: boolean
  day?: number
}

export interface SampleDef {
  id: SampleId
  title: string
  story: string
  seed: number
  state: 'SC' | 'TX' | 'FL'
  adults: [SampleAdult] | [SampleAdult, SampleAdult]
  dependents: { name: string; age: number }[]
  /** Balances when the history starts, by account key (cash, savings, brokerage, roth1, ira1, hsa, home, 529…). */
  balances: Partial<Record<string, number>>
  loans: SampleLoan[]
  spending: SampleSpend[]
  /** Monthly health insurance premium (from pay while working, otherwise paid directly). */
  healthPremium: number
  /** Yearly withdrawal from the IRA (retirees). */
  iraWithdrawal?: number
  /** Monthly saving into brokerage, Roth IRA (per adult) and 529. */
  monthlySaving: { brokerage?: number; roth?: number; college?: number }
  /** The goals in the plan (ids and dates relative to this year: `+N` years). */
  goals: (Omit<Partial<GoalT>, 'date' | 'end'> & {
    id: string
    name: string
    kind: GoalT['kind']
    date?: string
    end?: string
  })[]
  /** Other real estate rented out (S5) [P15.5]: its value and basis today, and its rent, tax and insurance monthly. */
  rental?: { name: string; value: number; basis: number; rent: number; propertyTax: number; insurance: number }
  /** An inheritance expected (S6). */
  inheritance?: { from: string; age: number; amount: number }
  /**
   * A non-qualified deferred annuity (S6) [P17.5]: its basis (balance is `balances.annuity1`), and a pending choice
   * between keeping it and annuitizing it at an age on two quotes (monthly, single life and joint and 100% survivor),
   * with the exclusion ratio its payments would have.
   */
  deferredAnnuity?: {
    name: string
    basis: number
    annuitizeAge: number
    singleLife: number
    joint100: number
    exclusionRatio: number
  }
}

const living = (groceries: number, dining: number, extra: SampleSpend[] = []): SampleSpend[] => [
  { name: 'Groceries', category: 'Food', role: 'essential-living', monthly: groceries, card: true },
  { name: 'Restaurants', category: 'Food', role: 'discretionary', monthly: dining, card: true },
  ...extra,
]

export const SAMPLES: readonly SampleDef[] = [
  {
    id: 'S1',
    title: 'Alex, 24: first job',
    story: 'Single, first job, renting, paying off student loans and building an emergency fund.',
    seed: 101,
    state: 'SC',
    adults: [{ name: 'Alex', age: 24, sex: 'female', salary: 52_000, contribution: 0.05, retireAge: 65 }],
    dependents: [],
    balances: { cash: 2_500, savings: 1_500, k401_1: 1_000 },
    loans: [
      {
        key: 'student',
        name: 'Student loan',
        role: 'federal-student-loan',
        balance: 31_000,
        rate: 0.055,
        payment: 340,
      },
    ],
    spending: living(320, 180, [
      { name: 'Rent', category: 'Housing', role: 'rent', monthly: 1_150, day: 1 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 120, day: 8 },
      { name: 'Phone', category: 'Bills', role: 'utilities', monthly: 55, day: 12 },
      { name: 'Car and gas', category: 'Transportation', role: 'essential-living', monthly: 260, card: true },
      { name: 'Fun', category: 'Lifestyle', role: 'discretionary', monthly: 150, card: true },
    ]),
    healthPremium: 90,
    monthlySaving: { roth: 100 },
    goals: [
      {
        id: 'ef',
        kind: 'emergency-fund',
        name: 'Emergency fund',
        funding: ['savings'],
        emergency: { basis: 'months', months: 4 },
      },
      {
        id: 'free',
        kind: 'debt-free',
        name: 'Student loan paid off',
        date: '+6-12',
        debtFree: { debts: [], includeMortgage: false, strategy: 'avalanche' },
      },
      { id: 'car', kind: 'vehicle', name: 'Next car', amount: 18_000, date: '+3-06', funding: ['savings'] },
    ],
  },
  {
    id: 'S2',
    title: 'Jordan and Casey: a young family',
    story: 'Married, 31 and 29, one child and another planned, renting and saving for a house and college.',
    seed: 202,
    state: 'SC',
    adults: [
      { name: 'Jordan', age: 31, sex: 'male', salary: 78_000, contribution: 0.06, retireAge: 65 },
      { name: 'Casey', age: 29, sex: 'female', salary: 54_000, contribution: 0.04, retireAge: 65 },
    ],
    dependents: [{ name: 'Mia', age: 2 }],
    balances: { cash: 4_000, savings: 12_000, k401_1: 18_000, k401_2: 9_000, college: 2_000 },
    loans: [{ key: 'car', name: 'Car loan', role: 'auto-loan', balance: 21_000, rate: 0.064, payment: 410 }],
    spending: living(720, 260, [
      { name: 'Rent', category: 'Housing', role: 'rent', monthly: 1_650, day: 1 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 210, day: 8 },
      { name: 'Childcare', category: 'Family', role: 'childcare', monthly: 1_100, day: 5 },
      { name: 'Gas', category: 'Transportation', role: 'essential-living', monthly: 240, card: true },
      { name: 'Church', category: 'Giving', role: 'charitable-giving', monthly: 300, day: 1 },
    ]),
    healthPremium: 420,
    monthlySaving: { college: 150 },
    goals: [
      {
        id: 'house',
        kind: 'house',
        name: 'First home',
        amount: 340_000,
        date: '+3-05',
        funding: ['savings'],
        house: {
          downPct: 0.1,
          closingPct: 0.03,
          rate: 0.065,
          termYears: 30,
          pmiRate: 0.006,
          propertyTaxRate: 0.006,
          maintenanceRate: 0.01,
          insurance: 1_800,
          rentLine: 'Rent',
          sellingCostPct: 0.07,
        },
      },
      {
        id: 'baby',
        kind: 'new-child',
        name: 'Second child',
        amount: 6_000,
        date: '+1-09',
        newChild: {
          name: 'Leo',
          infant: 13_000,
          preschool: 11_000,
          afterSchool: 4_000,
          childcareEndAge: 13,
          other: 5_000,
        },
      },
      {
        id: 'college',
        kind: 'college',
        name: 'Mia’s college',
        child: 'Mia',
        funding: ['college'],
        college: { preset: 'public-in-state', years: 4, share: 0.5, aid: 0 },
      },
    ],
  },
  {
    id: 'S3',
    title: 'Dana, 38: single parent',
    story: 'Single parent of two in a modest home: head of household, the child tax credit, tight cash flow.',
    seed: 303,
    state: 'SC',
    adults: [{ name: 'Dana', age: 38, sex: 'female', salary: 61_000, contribution: 0.03, retireAge: 67 }],
    dependents: [
      { name: 'Eli', age: 12 },
      { name: 'Ruby', age: 8 },
    ],
    balances: { cash: 1_800, savings: 2_500, k401_1: 42_000, home: 210_000 },
    loans: [{ key: 'mortgage', name: 'Mortgage', role: 'mortgage', balance: 168_000, rate: 0.045, payment: 960 }],
    spending: living(640, 120, [
      { name: 'Home insurance', category: 'Housing', role: 'home-insurance', monthly: 110, day: 20 },
      { name: 'Property tax', category: 'Housing', role: 'property-tax', monthly: 95, day: 15 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 230, day: 8 },
      { name: 'After-school care', category: 'Family', role: 'childcare', monthly: 380, day: 5 },
      { name: 'Gas', category: 'Transportation', role: 'essential-living', monthly: 210, card: true },
    ]),
    healthPremium: 260,
    monthlySaving: {},
    goals: [
      {
        id: 'ef',
        kind: 'emergency-fund',
        name: 'Emergency fund',
        funding: ['savings'],
        emergency: { basis: 'fixed', months: 6 },
        amount: 6_000,
      },
      {
        id: 'roof',
        kind: 'home-project',
        name: 'New roof',
        amount: 14_000,
        date: '+4-04',
        homeProject: { loanShare: 0, rate: 0.08, termMonths: 120, valueIncrease: 0 },
      },
      {
        id: 'car',
        kind: 'vehicle',
        name: 'Replace the car',
        amount: 16_000,
        date: '+2-08',
        vehicle: { loanShare: 0.5, rate: 0.07, termMonths: 60, propertyTax: 300 },
      },
    ],
  },
  {
    id: 'S4',
    title: 'Morgan and Taylor: teenagers and a business',
    story:
      'Married, 46 and 44, two teenagers and a mortgage; Taylor is self-employed with a SEP IRA and estimated taxes. College, mortgage paydown, catch-up saving.',
    seed: 404,
    state: 'SC',
    adults: [
      { name: 'Morgan', age: 46, sex: 'male', salary: 132_000, contribution: 0.1, retireAge: 64 },
      { name: 'Taylor', age: 44, sex: 'female', selfEmployed: 68_000, retireAge: 62 },
    ],
    dependents: [
      { name: 'Ava', age: 16 },
      { name: 'Noah', age: 14 },
    ],
    balances: {
      cash: 9_000,
      savings: 25_000,
      brokerage: 60_000,
      k401_1: 290_000,
      sep2: 70_000,
      college: 48_000,
      home: 460_000,
    },
    loans: [{ key: 'mortgage', name: 'Mortgage', role: 'mortgage', balance: 255_000, rate: 0.039, payment: 1_650 }],
    spending: living(1_100, 450, [
      { name: 'Home insurance', category: 'Housing', role: 'home-insurance', monthly: 160, day: 20 },
      { name: 'Property tax', category: 'Housing', role: 'property-tax', monthly: 260, day: 15 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 340, day: 8 },
      { name: 'Teen activities', category: 'Family', role: 'discretionary', monthly: 380, card: true },
      { name: 'Cars and gas', category: 'Transportation', role: 'essential-living', monthly: 420, card: true },
      { name: 'Church', category: 'Giving', role: 'charitable-giving', monthly: 600, day: 1 },
    ]),
    healthPremium: 780,
    monthlySaving: { brokerage: 500, college: 400 },
    goals: [
      {
        id: 'ava',
        kind: 'college',
        name: 'Ava’s college',
        child: 'Ava',
        funding: ['college'],
        college: { preset: 'public-in-state', years: 4, share: 0.8, aid: 2_000 },
      },
      {
        id: 'noah',
        kind: 'college',
        name: 'Noah’s college',
        child: 'Noah',
        college: { preset: 'public-in-state', years: 4, share: 0.8, aid: 2_000 },
      },
      { id: 'paydown', kind: 'mortgage-paydown', name: 'Mortgage paid off by 60', date: '+14-06' },
    ],
  },
  {
    id: 'S5',
    title: 'Sam and Riley: peak earning',
    story:
      'Married, 55 and 53, high income, large 401(k)s, a rental condo and a lake cabin to buy: a giving pledge, gift bunching, financial independence and Roth choices.',
    seed: 505,
    state: 'SC',
    adults: [
      { name: 'Sam', age: 55, sex: 'male', salary: 245_000, contribution: 0.12, retireAge: 62 },
      { name: 'Riley', age: 53, sex: 'female', salary: 160_000, contribution: 0.12, retireAge: 60 },
    ],
    dependents: [],
    balances: {
      cash: 25_000,
      savings: 60_000,
      brokerage: 420_000,
      k401_1: 1_250_000,
      k401_2: 820_000,
      roth1: 140_000,
      roth2: 95_000,
      home: 820_000,
    },
    loans: [{ key: 'mortgage', name: 'Mortgage', role: 'mortgage', balance: 190_000, rate: 0.03, payment: 1_600 }],
    spending: living(1_300, 900, [
      { name: 'Home insurance', category: 'Housing', role: 'home-insurance', monthly: 260, day: 20 },
      { name: 'Property tax', category: 'Housing', role: 'property-tax', monthly: 480, day: 15 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 420, day: 8 },
      { name: 'Travel', category: 'Lifestyle', role: 'discretionary', monthly: 1_200, card: true },
      { name: 'Cars and gas', category: 'Transportation', role: 'essential-living', monthly: 520, card: true },
      { name: 'Giving', category: 'Giving', role: 'charitable-giving', monthly: 1_500, day: 1 },
    ]),
    rental: { name: 'Rental condo', value: 260_000, basis: 190_000, rent: 1_850, propertyTax: 180, insurance: 70 },
    healthPremium: 640,
    monthlySaving: { brokerage: 3_000 },
    goals: [
      { id: 'fi', kind: 'financial-independence', name: 'Independent at 60', amount: 0, date: '+5-01' },
      {
        id: 'pledge',
        kind: 'giving-pledge',
        name: 'Building campaign',
        date: '+1-01',
        deductible: 'charity',
        pledge: { recipient: 'Church', total: 60_000, years: 3 },
      },
      {
        id: 'bunch',
        kind: 'gift-bunching',
        name: 'Yearly giving',
        amount: 18_000,
        date: '+1-01',
        end: '+10-12',
        deductible: 'charity',
        bunching: { years: 3 },
      },
      {
        id: 'cabin',
        kind: 'second-home',
        name: 'Lake cabin',
        amount: 380_000,
        date: '+2-04',
        importance: 'nice',
        house: {
          downPct: 0.3,
          closingPct: 0.03,
          rate: 0.065,
          termYears: 15,
          pmiRate: 0.006,
          propertyTaxRate: 0.006,
          maintenanceRate: 0.01,
          insurance: 2_400,
          sellingCostPct: 0.07,
        },
      },
    ],
  },
  {
    id: 'S6',
    title: 'Chris and Pat: near retirement',
    story:
      'Married, 62 and 60, near retirement: when each should claim Social Security, how Chris should take his pension, whether to annuitize his variable annuity, and an expected inheritance.',
    seed: 606,
    state: 'SC',
    adults: [
      {
        name: 'Chris',
        age: 62,
        sex: 'male',
        salary: 98_000,
        contribution: 0.12,
        retireAge: 64,
        pensionChoice: { singleLife: 2_400, joint50: 2_200, joint100: 2_020, lumpSum: 380_000 },
      },
      { name: 'Pat', age: 60, sex: 'female', salary: 64_000, contribution: 0.1, retireAge: 63 },
    ],
    dependents: [],
    balances: {
      cash: 15_000,
      savings: 45_000,
      brokerage: 180_000,
      k401_1: 640_000,
      k401_2: 310_000,
      roth1: 60_000,
      annuity1: 150_000,
      home: 390_000,
    },
    loans: [],
    spending: living(900, 380, [
      { name: 'Home insurance', category: 'Housing', role: 'home-insurance', monthly: 150, day: 20 },
      { name: 'Property tax', category: 'Housing', role: 'property-tax', monthly: 210, day: 15 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 300, day: 8 },
      { name: 'Travel', category: 'Lifestyle', role: 'discretionary', monthly: 600, card: true },
      { name: 'Cars and gas', category: 'Transportation', role: 'essential-living', monthly: 380, card: true },
      { name: 'Church', category: 'Giving', role: 'charitable-giving', monthly: 500, day: 1 },
    ]),
    healthPremium: 520,
    monthlySaving: { brokerage: 1_000 },
    goals: [
      { id: 'trip', kind: 'trip', name: 'Retirement trip', amount: 15_000, date: '+3-05', importance: 'nice' },
      { id: 'car', kind: 'last-vehicles', name: 'Cars', amount: 38_000, date: '+2-03', every: 8, endAge: 82 },
    ],
    inheritance: { from: 'Pat’s mother', age: 86, amount: 250_000 },
    deferredAnnuity: {
      name: 'Variable annuity (Chris)',
      basis: 110_000,
      annuitizeAge: 67,
      singleLife: 880,
      joint100: 770,
      exclusionRatio: 0.55,
    },
  },
  {
    id: 'S7',
    title: 'Margaret, 76: widowed and retired',
    story:
      'Widowed, 76, home paid off, Social Security and a small IRA: single filer, RMDs, aging in place, a care reserve.',
    seed: 707,
    state: 'SC',
    adults: [{ name: 'Margaret', age: 76, sex: 'female', claiming: { monthly: 2_150, age: 66 } }],
    dependents: [],
    balances: { cash: 9_000, savings: 38_000, ira1: 165_000, home: 240_000 },
    loans: [],
    spending: living(420, 120, [
      { name: 'Home insurance', category: 'Housing', role: 'home-insurance', monthly: 120, day: 20 },
      { name: 'Property tax', category: 'Housing', role: 'property-tax', monthly: 70, day: 15 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 210, day: 8 },
      { name: 'Medical', category: 'Health', role: 'medical-out-of-pocket', monthly: 160, day: 18 },
      { name: 'Church', category: 'Giving', role: 'charitable-giving', monthly: 150, day: 1 },
    ]),
    healthPremium: 210,
    iraWithdrawal: 9_000,
    monthlySaving: {},
    goals: [
      {
        id: 'bath',
        kind: 'aging-in-place',
        name: 'Walk-in shower',
        amount: 12_000,
        date: '+1-04',
        homeProject: { loanShare: 0, rate: 0.08, termMonths: 120, valueIncrease: 0 },
      },
      {
        id: 'care',
        kind: 'ltc-reserve',
        name: 'Care reserve',
        amount: 30_000,
        date: '+3-01',
        reserveTarget: true,
        funding: ['savings'],
        contribution: { plan: 'none', period: 'month' },
      },
    ],
  },
  {
    id: 'S8',
    title: 'Walt and June: a teacher’s pension',
    story: 'Married, 70 and 68, retired; June draws a South Carolina teacher’s pension. A travel phase and a legacy.',
    seed: 808,
    state: 'SC',
    adults: [
      { name: 'Walt', age: 70, sex: 'male', claiming: { monthly: 2_700, age: 67 } },
      { name: 'June', age: 68, sex: 'female', claiming: { monthly: 1_100, age: 66 }, pension: 3_100 },
    ],
    dependents: [],
    balances: { cash: 14_000, savings: 50_000, brokerage: 210_000, ira1: 380_000, roth1: 45_000, home: 330_000 },
    loans: [],
    spending: living(780, 400, [
      { name: 'Home insurance', category: 'Housing', role: 'home-insurance', monthly: 150, day: 20 },
      { name: 'Property tax', category: 'Housing', role: 'property-tax', monthly: 130, day: 15 },
      { name: 'Utilities', category: 'Housing', role: 'utilities', monthly: 280, day: 8 },
      { name: 'Cars and gas', category: 'Transportation', role: 'essential-living', monthly: 300, card: true },
      { name: 'Church', category: 'Giving', role: 'charitable-giving', monthly: 400, day: 1 },
    ]),
    healthPremium: 480,
    iraWithdrawal: 18_000,
    monthlySaving: {},
    goals: [
      {
        id: 'travel',
        kind: 'travel-phase',
        name: 'Travel while we can',
        amount: 12_000,
        date: '+1-01',
        endAge: 80,
        importance: 'nice',
        travel: { stepDownAge: 76, stepDownTo: 0.5 },
      },
      {
        id: 'legacy',
        kind: 'legacy',
        name: 'Leave to the grandchildren',
        amount: 200_000,
        importance: 'nice',
        legacy: { hardFloor: false },
      },
    ],
  },
]

export const sampleById = (id: SampleId): SampleDef => SAMPLES.find((s) => s.id === id)!
