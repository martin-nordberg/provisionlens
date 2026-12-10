import { create } from 'zustand'
import type { ChartId } from '@/ledger/charts/charts.ts'
import { CURRENT_SCHEMA_VERSION, type GoalT, PlanDocument } from '@/schema/model.ts'

// Onboarding answers and what they suggest [FR-HLP-3, FR-LED-8, FR-PRD-4]: the life-stage questions pick a chart of
// accounts, a budget template and goals for the stage, and become the plan's household. Pure functions besides the
// small store that keeps the answers while the wizard is open.

export interface AdultAnswer {
  name: string
  birthYear: number
  sex: 'male' | 'female'
  working: boolean
  /** Yearly pay, when working. */
  salary: number
  retireAge: number
  selfEmployed: boolean
  /** Social Security per month, when retired and claiming (0: not yet). */
  socialSecurity: number
}

export interface Answers {
  adults: AdultAnswer[]
  dependents: { id: string; name: string; birthYear: number }[]
  state: string
  homeowner: boolean
}

/** The wizard's steps, in the order of work: the ledger, the budget, goals, then retirement (Q1, P15.11). */
export const STEPS = ['File', 'Household', 'Accounts', 'Balances', 'Budget', 'Goals', 'Retirement'] as const
export type Step = (typeof STEPS)[number]

const thisYear = () => new Date().getFullYear()

export const defaultAdult = (name: string, age: number): AdultAnswer => ({
  name,
  birthYear: thisYear() - age,
  sex: 'female',
  working: true,
  salary: 60_000,
  retireAge: 65,
  selfEmployed: false,
  socialSecurity: 0,
})

export const defaultAnswers = (): Answers => ({
  adults: [defaultAdult('Person 1', 35)],
  dependents: [],
  state: 'SC',
  homeowner: false,
})

type OnboardingState = {
  step: number
  answers: Answers
  /** Steps finished (or skipped), by index. */
  done: Set<number>
  set(patch: Partial<Omit<OnboardingState, 'set'>>): void
}

export const useOnboarding = create<OnboardingState>()((set) => ({
  step: 0,
  answers: defaultAnswers(),
  done: new Set(),
  set: (patch) => set(patch),
}))

const age = (a: AdultAnswer) => thisYear() - a.birthYear

/** The chart of accounts for the answers [FR-LED-8]: self-employed, retired, a family, or one person. */
export function suggestedChart(a: Answers): ChartId {
  if (a.adults.some((x) => x.working && x.selfEmployed)) return 'self-employed'
  if (a.adults.every((x) => !x.working)) return 'retired'
  if (a.adults.length === 2 || a.dependents.length > 0) return 'family'
  return 'single'
}

/** The budget template for the answers [FR-BUD-12]. */
export function suggestedTemplate(a: Answers): 'renting' | 'family-homeowner' | 'retired' {
  if (a.adults.every((x) => !x.working)) return 'retired'
  return a.homeowner || a.dependents.length > 0 ? 'family-homeowner' : 'renting'
}

let goalN = 0
const gid = (kind: string) => `g-${kind}-${(++goalN).toString(36)}`

/** Goals that usually fit the life stage [FR-HLP-3]: each one ready to add, with a reason. */
export function suggestedGoals(a: Answers, savingsAccount: string | null): { goal: GoalT; why: string }[] {
  const y = thisYear()
  const base = {
    dollars: 'today' as const,
    index: 'inflation' as const,
    priority: 5,
    importance: 'must' as const,
    funding: [] as string[],
    contribution: { plan: 'required' as const, period: 'month' as const },
    perPerson: false,
    included: true,
  }
  const working = a.adults.some((x) => x.working)
  const out: { goal: GoalT; why: string }[] = []
  if (working)
    out.push({
      why: 'Months of essential spending kept in cash, for a job loss or a big repair.',
      goal: {
        ...base,
        id: gid('ef'),
        kind: 'emergency-fund',
        name: 'Emergency fund',
        amount: 0,
        funding: savingsAccount ? [savingsAccount] : [],
        emergency: { basis: 'months', months: 6 },
      },
    })
  for (const d of a.dependents.filter((x) => y - x.birthYear < 15))
    out.push({
      why: `College for ${d.name}, from the year they turn 18.`,
      goal: {
        ...base,
        id: gid('college'),
        kind: 'college',
        name: `${d.name}’s college`,
        amount: 0,
        index: 'college',
        child: d.name,
        college: { preset: 'public-in-state', years: 4, share: 0.5, aid: 0 },
      },
    })
  if (working && !a.homeowner && a.adults.some((x) => age(x) < 45))
    out.push({
      why: 'A down payment on a home in a few years.',
      goal: {
        ...base,
        id: gid('house'),
        kind: 'house',
        name: 'Buy a home',
        amount: 350_000,
        index: 'home',
        date: `${y + 4}-06`,
        funding: savingsAccount ? [savingsAccount] : [],
        house: {
          downPct: 0.1,
          closingPct: 0.03,
          rate: 0.065,
          termYears: 30,
          pmiRate: 0.006,
          propertyTaxRate: 0.006,
          maintenanceRate: 0.01,
          insurance: 1_800,
          sellingCostPct: 0.07,
        },
      },
    })
  if (working && a.adults.some((x) => age(x) >= 35 && age(x) < 60))
    out.push({
      why: 'When your savings could support you without pay.',
      goal: {
        ...base,
        id: gid('fi'),
        kind: 'financial-independence',
        name: 'Financial independence',
        amount: 0,
        date: `${y + 15}-01`,
      },
    })
  out.push({
    why: 'Replacing a car every eight years or so.',
    goal: { ...base, id: gid('car'), kind: 'vehicle', name: 'Next car', amount: 30_000, date: `${y + 3}-06`, every: 8 },
  })
  if (a.adults.every((x) => !x.working)) {
    out.push({
      why: 'Extra spending in the first, most active years of retirement.',
      goal: {
        ...base,
        id: gid('travel'),
        kind: 'travel-phase',
        name: 'Travel',
        amount: 10_000,
        importance: 'nice',
        date: `${y + 1}-01`,
        endAge: Math.max(80, Math.min(...a.adults.map(age)) + 8),
        travel: { stepDownTo: 0.5 },
      },
    })
    out.push({
      why: 'Something to leave to heirs or a charity.',
      goal: {
        ...base,
        id: gid('legacy'),
        kind: 'legacy',
        name: 'Legacy',
        amount: 100_000,
        importance: 'nice',
        legacy: { hardFloor: false },
      },
    })
  }
  if (a.adults.some((x) => age(x) >= 65))
    out.push({
      why: 'Money set aside, and held, for possible care costs.',
      goal: {
        ...base,
        id: gid('care'),
        kind: 'ltc-reserve',
        name: 'Care reserve',
        amount: 50_000,
        date: `${y + 2}-01`,
        reserveTarget: true,
        funding: savingsAccount ? [savingsAccount] : [],
        contribution: { plan: 'none', period: 'month' },
      },
    })
  return out
}

/** The plan's household and base scenario from the answers: spending from the budget, pay in the work model. */
export function planFromAnswers(a: Answers, existing: PlanDocument | null): PlanDocument {
  const y = thisYear()
  const person = (x: AdultAnswer, i: number) => ({
    name: x.name,
    birthDate: `${x.birthYear}-07-01`,
    sex: x.sex,
    ss:
      !x.working && x.socialSecurity > 0
        ? {
            status: 'claiming' as const,
            currentMonthly: x.socialSecurity,
            claimedDate: `${Math.min(y, x.birthYear + 67)}-0${i + 1}`,
          }
        : { status: 'not_claiming' as const },
  })
  const work = (x: AdultAnswer | undefined) =>
    x?.working
      ? x.selfEmployed
        ? {
            businesses: [{ label: `${x.name}’s business`, netProfit: x.salary }],
            retireAt: `${x.birthYear + x.retireAge}-07`,
          }
        : { salary: x.salary, retireAt: `${x.birthYear + x.retireAge}-07` }
      : {}
  const household = {
    baseDate: `${Math.max(2027, y + 1)}-01`,
    state: a.state,
    people: { person1: person(a.adults[0]!, 0), ...(a.adults[1] ? { person2: person(a.adults[1], 1) } : {}) },
    dependents: a.dependents.map((d) => ({ name: d.name, birthDate: `${d.birthYear}-06-01` })),
  }
  const prior = existing?.scenarios[0]
  return PlanDocument.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    household,
    scenarios: [
      {
        ...(prior ?? { id: 'base', name: 'Base plan' }),
        work: { person1: work(a.adults[0]), person2: work(a.adults[1]) },
      },
      ...(existing?.scenarios.slice(1) ?? []),
    ],
  })
}
