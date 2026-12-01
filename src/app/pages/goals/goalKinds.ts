import type { GoalKindT, GoalT } from '@/schema/model.ts'

// Goal kinds for the Goals page [FR-GOAL-1, FR-GOAL-36]: each kind's label, the phase it usually falls in, and the
// defaults a new goal of that kind starts with. Every kind uses the same goal model; the presets only fill it in.

const PROJECT_DEFAULTS = { loanShare: 0, rate: 0.08, termMonths: 120, valueIncrease: 0 }

const VEHICLE_DEFAULTS = { loanShare: 0, rate: 0.07, termMonths: 60, propertyTax: 0 }

const HOUSE_DEFAULTS = {
  downPct: 0.2,
  closingPct: 0.03,
  rate: 0.065,
  termYears: 30,
  pmiRate: 0.006,
  propertyTaxRate: 0.006,
  maintenanceRate: 0.01,
  insurance: 1_800,
  sellingCostPct: 0.07,
}

export interface KindDef {
  label: string
  usually: 'working' | 'retirement' | 'either'
  defaults?: Partial<GoalT>
}

export const GOAL_KINDS: Record<GoalKindT, KindDef> = {
  'emergency-fund': {
    label: 'Emergency fund',
    usually: 'either',
    defaults: { emergency: { basis: 'months', months: 6 } },
  },
  college: {
    label: 'College',
    usually: 'working',
    defaults: { index: 'college', college: { preset: 'public-in-state', years: 4, share: 1, aid: 0 } },
  },
  k12: { label: 'K–12 tuition', usually: 'working', defaults: { k12: { startGrade: 0, endGrade: 12 } } },
  house: { label: 'House purchase', usually: 'working', defaults: { index: 'home', house: HOUSE_DEFAULTS } },
  'second-home': {
    label: 'Second home',
    usually: 'either',
    defaults: { index: 'home', importance: 'nice', house: HOUSE_DEFAULTS },
  },
  'debt-payoff': {
    label: 'Debt payoff',
    usually: 'working',
    defaults: { debtFree: { debts: [], includeMortgage: false, strategy: 'avalanche' } },
  },
  'debt-free': {
    label: 'Debt-free date',
    usually: 'either',
    defaults: { debtFree: { debts: [], includeMortgage: true, strategy: 'avalanche' } },
  },
  'mortgage-paydown': { label: 'Mortgage paydown', usually: 'either' },
  'retirement-savings': { label: 'Retirement savings', usually: 'working' },
  vehicle: { label: 'Vehicle', usually: 'either', defaults: { every: 8, vehicle: VEHICLE_DEFAULTS } },
  'major-purchase': { label: 'Major purchase or event', usually: 'either' },
  giving: { label: 'Giving goal', usually: 'either', defaults: { deductible: 'charity' } },
  'giving-pledge': {
    label: 'Giving pledge',
    usually: 'either',
    defaults: { deductible: 'charity', pledge: { years: 3 } },
  },
  legacy: { label: 'Legacy', usually: 'retirement', defaults: { importance: 'nice', legacy: { hardFloor: false } } },
  'windfall-giving': {
    label: 'Windfall giving',
    usually: 'either',
    defaults: { deductible: 'charity', amount: 0, windfall: { share: 0.1 } },
  },
  'gift-bunching': {
    label: 'Gift bunching',
    usually: 'either',
    defaults: { deductible: 'charity', bunching: { years: 3 } },
  },
  'new-child': {
    label: 'New child or adoption',
    usually: 'working',
    defaults: {
      newChild: {
        name: 'Baby',
        infant: 15_000,
        preschool: 12_000,
        afterSchool: 5_000,
        childcareEndAge: 13,
        other: 6_000,
      },
    },
  },
  'career-break': {
    label: 'Career break',
    usually: 'working',
    defaults: { careerBreak: { person: 'person1', cut: 1 } },
  },
  'adult-children': { label: 'Helping adult children', usually: 'either', defaults: { importance: 'nice', gifts: [] } },
  'aging-parents': { label: 'Caring for parents', usually: 'either', defaults: { index: 'medical' } },
  'home-project': { label: 'Home project', usually: 'either', defaults: { homeProject: PROJECT_DEFAULTS } },
  'repair-reserve': {
    label: 'Home repair reserve',
    usually: 'either',
    defaults: {
      repairs: [
        { name: 'Roof', cost: 18_000, life: 25, lastReplaced: 2015 },
        { name: 'HVAC', cost: 12_000, life: 15, lastReplaced: 2018 },
        { name: 'Water heater', cost: 2_000, life: 12, lastReplaced: 2020 },
        { name: 'Appliances', cost: 6_000, life: 12, lastReplaced: 2020 },
      ],
    },
  },
  'financial-independence': { label: 'Financial independence', usually: 'working', defaults: { amount: 0 } },
  'phased-retirement': {
    label: 'Phased retirement',
    usually: 'working',
    defaults: { phased: { person: 'person1', share: 0.5 }, amount: 0 },
  },
  'adult-education': {
    label: 'Adult education',
    usually: 'working',
    defaults: { education: { person: 'person1', cut: 0, raiseAfter: 0 } },
  },
  trip: { label: 'Trip or sabbatical', usually: 'either', defaults: { importance: 'nice' } },
  'child-account': {
    label: 'Child’s own account',
    usually: 'working',
    defaults: { importance: 'nice', childAccount: { type: 'custodial', balance: 0, return: 0.06 } },
  },
  'travel-phase': {
    label: 'Retirement travel',
    usually: 'retirement',
    defaults: { importance: 'nice', endAge: 80, travel: { stepDownAge: 75, stepDownTo: 0.5 } },
  },
  'aging-in-place': { label: 'Aging in place', usually: 'retirement', defaults: { homeProject: PROJECT_DEFAULTS } },
  'last-vehicles': {
    label: 'Last vehicle purchases',
    usually: 'retirement',
    defaults: { every: 8, endAge: 85, vehicle: VEHICLE_DEFAULTS },
  },
  'ltc-reserve': { label: 'Long-term care reserve', usually: 'retirement', defaults: { reserveTarget: true } },
  downsizing: {
    label: 'Downsizing or relocating',
    usually: 'retirement',
    defaults: { amount: 0, downsize: { replacementCost: 0, carryingCut: 0.3, rentAfter: 0, useSalePlan: false } },
  },
  'service-years': {
    label: 'Service years',
    usually: 'retirement',
    defaults: { careerBreak: { person: 'person1', cut: 1 } },
  },
  custom: { label: 'Custom', usually: 'either' },
}

export const kindOptions = (Object.keys(GOAL_KINDS) as GoalKindT[])
  .map((k) => ({ value: k, label: GOAL_KINDS[k].label }))
  .sort((a, b) => (a.value === 'custom' ? 1 : b.value === 'custom' ? -1 : a.label.localeCompare(b.label)))

export const indexOptions: { value: 'inflation' | 'college' | 'home' | 'medical' | 'none'; label: string }[] = [
  { value: 'inflation', label: 'Inflation' },
  { value: 'college', label: 'College costs' },
  { value: 'home', label: 'Home prices' },
  { value: 'medical', label: 'Medical costs' },
  { value: 'none', label: 'None' },
]

/** When a goal falls, in words: "2031-06", "2035-09 to 2039-05", "every 8 years from 2028-03". */
export function whenText(g: GoalT): string {
  const start = g.date ?? g.flexible?.earliest ?? (g.atAge ? `age ${g.atAge.age}` : '—')
  if (g.flexible) return `${g.flexible.earliest} to ${g.flexible.latest} (flexible)`
  if (g.every) return `every ${g.every} years from ${start}${g.end ? ` to ${g.end}` : ''}`
  if (g.end) return `${start} to ${g.end}`
  return start
}

/** A short id for a new goal. */
export const newGoalId = () => `g-${crypto.randomUUID().slice(0, 8)}`
