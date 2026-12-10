// Default Console levers [FR-UI-7]. Each maps a scenario value to a lever and back to what-if override entries.
import { parseCurrency, parseNumber, parsePercent } from '@/app/components/grid/parse.ts'
import { TIPS } from '@/app/tips.ts'
import type { ScenarioT, WorkT } from '@/schema/model.ts'

/**
 * What levers read: the fields the stored and the assembled scenario share. Pay is optional, since a stored adult's
 * salary may come from paycheck templates (P15.7); `show` gets the assembled scenario, which has it.
 */
export type LeverScenario = Pick<
  ScenarioT,
  'assumptions' | 'goals' | 'inheritances' | 'objective' | 'saving' | 'strategy' | 'trustFund'
> & {
  /** The levers read only the survivor fraction and the bequest target, kept alike in the stored plan and the engine's. */
  expenses: Pick<ScenarioT['expenses'], 'survivorFraction' | 'bequestTarget'>
  work: Record<'person1' | 'person2', Omit<WorkT, 'salary' | 'contributions'> & { salary?: number }>
}

export type SliderLever = {
  kind: 'slider'
  id: string
  label: string
  /** Tooltip on the label (5–40 words). */
  tip: string
  min: number
  max: number
  step: number
  get: (s: LeverScenario) => number
  /** Override entries (scenario-relative dotted path -> value) for a new lever value. */
  set: (v: number, s: LeverScenario) => [string, unknown][]
  format: (v: number) => string
  parse: (t: string) => number | null
  show?: (s: LeverScenario) => boolean
}

export type SegmentLever = {
  kind: 'segment'
  id: string
  label: string
  /** Tooltip on the label (5–40 words). */
  tip: string
  options: { value: string; label: string }[]
  get: (s: LeverScenario) => string
  set: (v: string, s: LeverScenario) => [string, unknown][]
  show?: (s: LeverScenario) => boolean
}

export type LeverDef = SliderLever | SegmentLever

/** Drops trailing zeros after a decimal point only ("90" stays "90"; "2.50" becomes "2.5"). */
export const trimZeros = (s: string) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s)
const pct =
  (digits = 2) =>
  (v: number) =>
    `${trimZeros((v * 100).toFixed(digits))}%`
const num =
  (digits = 2) =>
  (v: number) =>
    trimZeros(v.toFixed(digits))
/** Rate change in percentage points: 0.03 -> "+3 pts". */
const points = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${trimZeros(Math.abs(v * 100).toFixed(1))} pts`
const money = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`
const ok = <T>(r: { ok: true; value: T } | { ok: false }) => (r.ok ? r.value : null)
const parsePct = (t: string) => ok(parsePercent(t))
const parseNum = (t: string) => ok(parseNumber(t))
const parseMoney = (t: string) => ok(parseCurrency(t))

/** Current trust-fund cut as (payable %, start year). */
function trustFund(s: LeverScenario): { pct: number; year: number } {
  const steps = s.trustFund.preset === 'custom' ? s.trustFund.steps : s.trustFund.preset === 'none' ? [] : null
  if (steps === null)
    return s.trustFund.preset === 'trustees_2026_oasdi' ? { pct: 83, year: 2034 } : { pct: 78, year: 2033 }
  const first = steps[0]
  return first ? { pct: first.payablePercent, year: Number(first.effective.slice(0, 4)) } : { pct: 100, year: 2033 }
}
const customTrust = (p: number, y: number): [string, unknown][] => [
  ['trustFund', { preset: 'custom', steps: p >= 100 ? [] : [{ effective: `${y}-01`, payablePercent: p }] }],
]

/**
 * A scenario with working years: an adult with pay or a business in the work model [FR-BLD-6]. Levers read the
 * assembled scenario, whose pay is the paychecks' when it comes from them (P15.7).
 */
const working = (s: LeverScenario) =>
  [s.work.person1, s.work.person2].some((w) => (w.salary ?? 0) > 0 || w.businesses.some((b) => b.netProfit > 0))

/** A retirement-date lever for one adult (the year; the month stays) [FR-BLD-6, D: OQ-BLD-20]. */
const retireLever = (key: 'person1' | 'person2', label: string): SliderLever => ({
  kind: 'slider',
  id: `retire-${key}`,
  label,
  tip: 'The year this adult stops working: wages and saving from pay stop then, and retirement begins.',
  min: 2027,
  max: 2080,
  step: 1,
  get: (s) => Number((s.work[key].retireAt ?? '2060-01').slice(0, 4)),
  set: (v, s) => [[`work.${key}.retireAt`, `${v}-${(s.work[key].retireAt ?? '2060-01').slice(5, 7)}`]],
  format: (v) => String(v),
  parse: (t) => {
    const n = Number(t.trim())
    return Number.isInteger(n) ? n : null
  },
  show: (s) =>
    working(s) && s.work[key].retireAt !== undefined && (s.work[key].salary ?? 0) + s.work[key].businesses.length > 0,
})

/** Building Years levers [FR-BLD-6]: the savings rate, retirement dates and wage growth. */
export const BUILDING_LEVERS: LeverDef[] = [
  {
    kind: 'slider',
    id: 'savingsRate',
    label: 'Retirement savings rate',
    tip: 'The share of pay saved for retirement each working year, through payroll and IRAs, as the surplus allows.',
    min: 0,
    max: 0.5,
    step: 0.01,
    get: (s) => s.saving.retirementTarget,
    set: (v) => [['saving.retirementTarget', v]],
    format: pct(0),
    parse: parsePct,
    show: working,
  },
  retireLever('person1', 'Retirement year (Person 1)'),
  retireLever('person2', 'Retirement year (Person 2)'),
  {
    kind: 'slider',
    id: 'wageGrowth',
    label: 'Real wage growth',
    tip: 'How fast pay grows above inflation each year, for adults without their own growth rate.',
    min: -0.02,
    max: 0.04,
    step: 0.0025,
    get: (s) => s.assumptions.realWageGrowth,
    set: (v) => [['assumptions.realWageGrowth', v]],
    format: pct(2),
    parse: parsePct,
    show: working,
  },
]

/**
 * Each goal's levers [FR-BLD-6]: its amount, its year (the month stays), and a fixed contribution's amount. Built for
 * the scenario's goals in order (what-ifs address a goal by its place in the list), the first eight goals only.
 */
export function goalLevers(s: Pick<ScenarioT, 'goals'>): LeverDef[] {
  const out: LeverDef[] = []
  for (const [i, g] of s.goals.entries()) {
    if (i >= 8 || !g.included) continue
    const max = Math.max(1_000, Math.ceil((g.amount * 2) / 1_000) * 1_000)
    out.push({
      kind: 'slider',
      id: `goal-${g.id}-amount`,
      label: `${g.name}: amount`,
      tip: 'What the goal costs each time it falls due, in today’s dollars unless the goal is nominal.',
      min: 0,
      max,
      step: Math.max(50, Math.round(max / 40 / 50) * 50),
      get: (x) => x.goals[i]?.amount ?? 0,
      set: (v) => [[`goals.${i}.amount`, v]],
      format: money,
      parse: parseMoney,
    })
    if (g.date) {
      const month = g.date.slice(5, 7)
      out.push({
        kind: 'slider',
        id: `goal-${g.id}-year`,
        label: `${g.name}: year`,
        tip: 'The year the goal falls due (the first time, for a repeating or yearly goal); the month stays.',
        min: 2027,
        max: 2090,
        step: 1,
        get: (x) => Number((x.goals[i]?.date ?? g.date!).slice(0, 4)),
        set: (v) => [[`goals.${i}.date`, `${v}-${month}`]],
        format: (v) => String(v),
        parse: (t) => {
          const n = Number(t.trim())
          return Number.isInteger(n) ? n : null
        },
      })
    }
    if (g.contribution.plan === 'fixed' && g.funding.length > 0) {
      const per = g.contribution.period === 'month' ? 'month' : 'year'
      const cmax = Math.max(500, Math.ceil(((g.contribution.amount ?? 0) * 2) / 100) * 100)
      out.push({
        kind: 'slider',
        id: `goal-${g.id}-contribution`,
        label: `${g.name}: saving per ${per}`,
        tip: 'What’s set aside for the goal while anyone works, in today’s dollars.',
        min: 0,
        max: cmax,
        step: Math.max(10, Math.round(cmax / 50 / 10) * 10),
        get: (x) => x.goals[i]?.contribution.amount ?? 0,
        set: (v) => [[`goals.${i}.contribution.amount`, v]],
        format: money,
        parse: parseMoney,
      })
    }
  }
  return out
}

export const DEFAULT_LEVERS: LeverDef[] = [
  ...BUILDING_LEVERS,
  {
    kind: 'slider',
    id: 'inflation',
    label: 'Inflation (mean)',
    tip: TIPS['assumptions.inflation.mean'],
    min: 0.01,
    max: 0.06,
    step: 0.0025,
    get: (s) => s.assumptions.inflation.mean,
    set: (v) => [['assumptions.inflation.mean', v]],
    format: pct(2),
    parse: parsePct,
  },
  {
    kind: 'slider',
    id: 'returnShift',
    label: 'Return shift (all accounts)',
    tip: TIPS['assumptions.returns.realReturnShift'],
    min: -0.03,
    max: 0.03,
    step: 0.0025,
    get: (s) => s.assumptions.returns.realReturnShift,
    set: (v) => [['assumptions.returns.realReturnShift', v]],
    format: (v) => `${v >= 0 ? '+' : ''}${pct(2)(v)}`,
    parse: (t) => {
      const v = parsePct(t.replace('+', ''))
      return v
    },
  },
  {
    kind: 'slider',
    id: 'vol',
    label: 'Volatility multiplier',
    tip: TIPS['assumptions.returns.volatilityMultiplier'],
    min: 0.5,
    max: 1.5,
    step: 0.05,
    get: (s) => s.assumptions.returns.volatilityMultiplier,
    set: (v) => [['assumptions.returns.volatilityMultiplier', v]],
    format: (v) => `${num(2)(v)}×`,
    parse: (t) => parseNum(t.replace('×', '').replace('x', '')),
  },
  {
    kind: 'segment',
    id: 'mortality',
    label: 'Mortality',
    tip: TIPS['assumptions.mortality.mode'],
    options: [
      { value: 'stochastic', label: 'Life table' },
      { value: 'fixed', label: 'Fixed ages' },
    ],
    get: (s) => s.assumptions.mortality.mode,
    set: (v) => [['assumptions.mortality.mode', v]],
  },
  {
    kind: 'slider',
    id: 'deathP',
    label: 'Death age — Person 1',
    tip: TIPS['assumptions.mortality.deathAge'],
    min: 70,
    max: 105,
    step: 1,
    get: (s) => s.assumptions.mortality.deathAge.person1,
    set: (v) => [['assumptions.mortality.deathAge.person1', v]],
    format: num(0),
    parse: parseNum,
    show: (s) => s.assumptions.mortality.mode === 'fixed',
  },
  {
    kind: 'slider',
    id: 'deathS',
    label: 'Death age — Person 2',
    tip: TIPS['assumptions.mortality.deathAge'],
    min: 70,
    max: 105,
    step: 1,
    get: (s) => s.assumptions.mortality.deathAge.person2,
    set: (v) => [['assumptions.mortality.deathAge.person2', v]],
    format: num(0),
    parse: parseNum,
    show: (s) => s.assumptions.mortality.mode === 'fixed',
  },
  {
    kind: 'slider',
    id: 'tfPct',
    label: 'Trust fund: payable %',
    tip: TIPS['lever.trustFundPercent'],
    min: 60,
    max: 100,
    step: 1,
    get: (s) => trustFund(s).pct,
    set: (v, s) => customTrust(v, trustFund(s).year),
    format: (v) => `${num(0)(v)}%`,
    parse: (t) => parseNum(t.replace('%', '')),
  },
  {
    kind: 'slider',
    id: 'tfYear',
    label: 'Trust fund: cut starts',
    tip: TIPS['lever.trustFundYear'],
    min: 2030,
    max: 2040,
    step: 1,
    get: (s) => trustFund(s).year,
    set: (v, s) => customTrust(trustFund(s).pct, v),
    format: num(0),
    parse: parseNum,
  },
  {
    kind: 'slider',
    id: 'taxRate',
    label: 'Future federal tax rates',
    tip: TIPS['assumptions.futureTax.rateIncrease'],
    min: -0.05,
    max: 0.1,
    step: 0.005,
    get: (s) => s.assumptions.futureTax.rateIncrease,
    set: (v) => [['assumptions.futureTax.rateIncrease', v]],
    format: points,
    parse: (t) => {
      const v = parseNum(t.replace(/pts?|%|\+/g, '').trim())
      return v === null ? null : v / 100
    },
  },
  {
    kind: 'slider',
    id: 'taxYear',
    label: 'Tax increase starts',
    tip: TIPS['assumptions.futureTax.fromYear'],
    min: 2027,
    max: 2045,
    step: 1,
    get: (s) => s.assumptions.futureTax.fromYear,
    set: (v) => [['assumptions.futureTax.fromYear', v]],
    format: num(0),
    parse: parseNum,
    show: (s) => s.assumptions.futureTax.rateIncrease !== 0,
  },
  {
    kind: 'slider',
    id: 'taxIndexGap',
    label: 'Bracket indexing gap',
    tip: TIPS['assumptions.futureTax.indexingGap'],
    min: 0,
    max: 0.015,
    step: 0.0005,
    get: (s) => s.assumptions.futureTax.indexingGap,
    set: (v) => [['assumptions.futureTax.indexingGap', v]],
    format: pct(2),
    parse: parsePct,
  },
  {
    kind: 'slider',
    id: 'survivor',
    label: 'Survivor spending',
    tip: TIPS['expenses.survivorFraction'],
    min: 0.5,
    max: 1,
    step: 0.05,
    get: (s) => s.expenses.survivorFraction,
    set: (v) => [['expenses.survivorFraction', v]],
    format: pct(0),
    parse: parsePct,
  },
  {
    kind: 'slider',
    id: 'expenseScale',
    label: 'Spending on needs',
    tip: TIPS['assumptions.expenseScale'],
    min: 0.7,
    max: 1.3,
    step: 0.05,
    get: (s) => s.assumptions.expenseScale,
    set: (v) => [['assumptions.expenseScale', v]],
    format: pct(0),
    parse: parsePct,
  },
  {
    kind: 'slider',
    id: 'discretionaryScale',
    label: 'Spending on wants',
    tip: TIPS['assumptions.discretionaryScale'],
    min: 0,
    max: 1.5,
    step: 0.05,
    get: (s) => s.assumptions.discretionaryScale,
    set: (v) => [['assumptions.discretionaryScale', v]],
    format: pct(0),
    parse: parsePct,
  },
  {
    kind: 'segment',
    id: 'roth',
    label: 'Roth conversions',
    tip: TIPS['lever.roth'],
    options: [
      { value: 'off', label: 'Off' },
      { value: '0.12', label: '12%' },
      { value: '0.22', label: '22%' },
      { value: '0.24', label: '24%' },
    ],
    get: (s) => (s.strategy.rothConversions.enabled ? String(s.strategy.rothConversions.upToBracket) : 'off'),
    set: (v, s) => [
      [
        'strategy.rothConversions',
        v === 'off'
          ? { ...s.strategy.rothConversions, enabled: false }
          : { ...s.strategy.rothConversions, enabled: true, upToBracket: Number(v) },
      ],
    ],
  },
  {
    kind: 'segment',
    id: 'withdrawal',
    label: 'Withdrawal strategy',
    tip: TIPS['strategy.withdrawal'],
    options: [
      { value: 'conventional', label: 'Conventional' },
      { value: 'bracket_fill', label: 'Bracket-fill' },
      { value: 'proportional', label: 'Proportional' },
    ],
    get: (s) => s.strategy.withdrawal,
    set: (v) => [['strategy.withdrawal', v]],
  },
  {
    kind: 'segment',
    id: 'inheritOn',
    label: 'Inheritances',
    tip: TIPS['lever.inheritancesEnabled'],
    options: [
      { value: 'on', label: 'Included' },
      { value: 'off', label: 'Excluded' },
    ],
    get: (s) => (s.assumptions.inheritancesEnabled ? 'on' : 'off'),
    set: (v) => [['assumptions.inheritancesEnabled', v === 'on']],
    show: (s) => s.inheritances.length > 0,
  },
  {
    kind: 'slider',
    id: 'inheritScale',
    label: 'Inheritance amount',
    tip: TIPS['lever.inheritanceScale'],
    min: 0,
    max: 1.5,
    step: 0.05,
    get: (s) => s.assumptions.inheritanceScale,
    set: (v) => [['assumptions.inheritanceScale', v]],
    format: pct(0),
    parse: parsePct,
    show: (s) => s.inheritances.length > 0 && s.assumptions.inheritancesEnabled,
  },
  {
    kind: 'slider',
    id: 'bequest',
    label: 'Bequest target',
    tip: TIPS['expenses.bequestTarget'],
    min: 0,
    max: 1_000_000,
    step: 25_000,
    get: (s) => s.expenses.bequestTarget,
    set: (v) => [['expenses.bequestTarget', v]],
    format: money,
    parse: parseMoney,
  },
  {
    kind: 'slider',
    id: 'successFloor',
    label: 'Success floor',
    tip: TIPS['objective.successFloor'],
    min: 0.7,
    max: 0.99,
    step: 0.01,
    get: (s) => s.objective.successFloor,
    set: (v) => [['objective.successFloor', v]],
    format: pct(0),
    parse: parsePct,
  },
]

/** Generic formatting for a promoted lever, guessed from its range. */
export function promotedFormat(
  min: number,
  max: number,
): { format: (v: number) => string; parse: (t: string) => number | null } {
  if (max <= 1 && min >= -1) return { format: pct(2), parse: parsePct }
  if (max >= 1000) return { format: money, parse: parseMoney }
  return { format: num(3), parse: parseNum }
}

/** "healthcare.medicalInflationSpread" -> "Medical inflation spread". */
export function humanizePath(path: string): string {
  const last = path.split('.').at(-1) ?? path
  const words = last.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
