// Year-by-year table model [FR-OUT-4, D: OQ-UI-16]: column definitions shared by the grid and CSV export, for the
// working years (Building Years › Results) or retirement (Retiring Years › Results).
import { householdOutputs, netWorthOf } from '@/engine/building/outputs.ts'
import type { ExplainLine, Explanation } from '@/engine/explain/explain.ts'
import type { EngineAccount } from '@/engine/model/prepare.ts'
import type { PathSummary, YearRow } from '@/engine/sim/path.ts'

/** The part of the timeline a Results page shows. */
export type ResultsPhase = 'working' | 'retirement'

/** The adults' ages, with the hand-off year (partly worked, partly retired) marked. */
const agesColumn = (handOff: number | null): YearColumn => ({
  id: 'ages',
  header: 'Ages',
  group: '',
  money: false,
  value: (r) =>
    r.ages.map((a, i) => (r.alive[i] ? String(a) : '—')).join('/') + (r.year === handOff ? ' · retires' : ''),
})

/** Columns that mean nothing while working [D: OQ-UI-16]: Medicare's IRMAA, RMDs, withdrawals and the shortfall. */
const retirementOnly = (id: string) => id === 'irmaa' || id === 'rmd' || id === 'short' || /^w\d+$/.test(id)

export type YearColumn = {
  id: string
  header: string
  group: string
  money: boolean
  /** A share (0.12 for 12%), not dollars; '' when there is none. */
  percent?: boolean
  /** The column heading's tooltip. */
  tip?: string
  value: (r: YearRow) => number | string
  /** A breakdown of the value from the row itself, for columns that add up other values [FR-UI-14]. */
  explain?: (r: YearRow) => Explanation | null
}

/** The Building Years table's groups, in order [D: OQ-UI-16]; Retiring Years keeps ssmodel's order. */
export const WORKING_GROUPS = [
  '',
  'Income',
  'Spending',
  'Saving',
  'Where the surplus went',
  'Debt',
  'Goals',
  'Withdrawals',
  'Tax',
  'Year-end balances',
] as const

/** A breakdown whose lines add up to the value. */
function sumOf(title: string, lines: ExplainLine[], total = 'Total'): Explanation {
  const kept = lines.filter((l) => Math.abs(l.value) > 0.005)
  const value = kept.reduce((t, l) => t + l.value, 0)
  return { title, value, sections: [{ title, lines: kept, total: { label: total, value }, additive: true }] }
}

/** Tooltips for the Building Years columns: each says what it holds. */
const WORKING_TIPS: Record<string, string> = {
  wagesP: 'This adult’s wages for the year, before anything is taken out.',
  wagesS: 'This adult’s wages for the year, before anything is taken out.',
  seProfit: 'Net profit from the household’s businesses: what self-employment tax and income tax are figured on.',
  own: 'What you put into retirement accounts, the HSA and goals: saving from pay plus what the surplus added to them.',
  employer: 'The employer’s match and other contributions, including the match on what the surplus added.',
  saved:
    'Everything saved: your contributions, the employer’s, and what went to the emergency fund and taxable investing.',
  rate: 'Total saved as a share of wages and self-employment profit.',
  drawn: 'Savings used to cover a shortfall while working. Above zero means spending outran pay that year.',
  alEmergency: 'Surplus put into the emergency fund: first one month of expenses, then the rest of its target.',
  alDebt: 'Surplus paid toward debts above the rate threshold, beyond their scheduled payments.',
  alHsa: 'Surplus put into the HSA, up to its limit.',
  alRetirement:
    'Surplus put into retirement accounts: enough for the full employer match, then up to the target rate. Includes the match.',
  alGoals: 'Surplus set aside for giving pledges and dated goals, must-haves first.',
  alMortgage: 'Surplus paid toward the mortgage principal, beyond the scheduled payment.',
  alTaxable: 'Surplus left after every other step, invested in a taxable account.',
  debtPay: 'Scheduled payments on loans and cards, not counting the mortgage. Included in Expenses.',
  debtOwed: 'What’s owed on loans and cards at the year’s end.',
  mortgageOwed: 'What’s owed on the mortgage at the year’s end.',
  interest: 'Interest paid on the mortgage, loans and cards this year: the cost of carrying debt.',
  goalPaid: 'What goals cost this year: a car, tuition, a trip, paid from their reserves or from spending.',
  goalReserve: 'Money set aside toward goals at the year’s end.',
  seTax: 'Social Security and Medicare tax on self-employment profit. Also counted in Payroll tax.',
  taxSaved: 'How much lower the year’s federal and state tax was because of traditional (pre-tax) saving.',
  children: 'Children’s own accounts, such as 529 plans: in net worth, not in liquid savings.',
  readiness: 'Liquid savings as a share of what retirement needs when it starts. 100% means savings would cover it.',
  netWorth: 'Liquid savings, home and real estate equity and children’s accounts, less what’s owed on loans and cards.',
}

/** The surplus by waterfall step [FR-BLD-4, RPT-BLD-3], as the Building Years columns group them. */
const SURPLUS_STEPS: { id: string; header: string; steps: [string, string][] }[] = [
  {
    id: 'alEmergency',
    header: 'Emergency fund',
    steps: [
      ['emergency-month', 'First month of expenses'],
      ['emergency-full', 'The rest of the fund'],
    ],
  },
  { id: 'alDebt', header: 'Extra debt payments', steps: [['high-rate-debt', 'Debt above the rate threshold']] },
  { id: 'alHsa', header: 'HSA', steps: [['hsa', 'HSA']] },
  {
    id: 'alRetirement',
    header: 'Retirement accounts',
    steps: [
      ['match', 'Enough to get the employer match'],
      ['retirement', 'Up to the target saving rate'],
    ],
  },
  {
    id: 'alGoals',
    header: 'Goals and pledges',
    steps: [
      ['pledges', 'Giving pledges due'],
      ['must-have-goals', 'Must-have goals'],
      ['nice-to-have-goals', 'Nice-to-have goals'],
    ],
  },
  { id: 'alMortgage', header: 'Extra mortgage principal', steps: [['extra-mortgage', 'Extra mortgage principal']] },
  { id: 'alTaxable', header: 'Taxable investing', steps: [['taxable', 'Taxable investing']] },
]

/**
 * The working years' own columns [FR-BLD-5, D: OQ-UI-16]: saving, where the surplus went, debt, goals, children's
 * accounts and net worth, all from fields the engine already records in each year row.
 */
function workingColumns(
  goals: readonly { name: string }[],
  names: readonly [string, string],
  readiness: ReadonlyMap<number, number> | null,
): YearColumn[] {
  const money = (
    id: string,
    header: string,
    group: string,
    value: (r: YearRow) => number,
    explain?: YearColumn['explain'],
  ): YearColumn => ({ id, header, group, money: true, value, ...(explain ? { explain } : {}) })
  const goalSum = (r: YearRow, f: 'paid' | 'reserve') => (r.goals ?? []).reduce((t, g) => t + g[f], 0)
  const perGoal = (title: string, f: 'paid' | 'reserve') => (r: YearRow) =>
    sumOf(
      title,
      (r.goals ?? []).map((g, i) => ({ label: goals[i]?.name ?? `Goal ${i + 1}`, value: g[f] })),
    )
  // What the household itself puts into retirement accounts, the HSA and goals, from pay and from the surplus; the
  // rest of what's saved is the employer's, and the emergency fund and taxable investing.
  const otherSaving = (r: YearRow) => (r.saved ?? 0) - (r.contributions ?? 0) - (r.employerContributions ?? 0)
  const perPerson = (title: string, v: (r: YearRow) => readonly [number, number] | undefined) => (r: YearRow) =>
    sumOf(title, [
      { label: names[0], value: v(r)?.[0] ?? 0 },
      { label: names[1], value: v(r)?.[1] ?? 0 },
    ])
  const cols: YearColumn[] = [
    money('wagesP', `Wages, ${names[0]}`, 'Income', (r) => r.wages?.[0] ?? 0),
    money('wagesS', `Wages, ${names[1]}`, 'Income', (r) => r.wages?.[1] ?? 0),
    money(
      'seProfit',
      'Self-employment profit',
      'Income',
      (r) => (r.seProfit?.[0] ?? 0) + (r.seProfit?.[1] ?? 0),
      perPerson('Self-employment profit', (r) => r.seProfit),
    ),
    money('own', 'Your contributions', 'Saving', (r) => r.contributions ?? 0),
    money('employer', 'Employer contributions', 'Saving', (r) => r.employerContributions ?? 0),
    money(
      'saved',
      'Total saved',
      'Saving',
      (r) => r.saved ?? 0,
      (r) =>
        sumOf('Total saved', [
          { label: 'Your contributions', value: r.contributions ?? 0 },
          { label: 'Employer contributions', value: r.employerContributions ?? 0 },
          { label: 'Emergency fund and taxable investing', value: otherSaving(r) },
        ]),
    ),
    {
      id: 'rate',
      header: 'Savings rate',
      group: 'Saving',
      money: false,
      percent: true,
      value: (r) => (r.earnings > 0 ? (r.saved ?? 0) / r.earnings : ''),
    },
    money('drawn', 'Drawn from savings', 'Saving', (r) => r.savingsDrawn ?? 0),
    ...SURPLUS_STEPS.map((g) =>
      money(
        g.id,
        g.header,
        'Where the surplus went',
        (r) => g.steps.reduce((t, [step]) => t + (r.allocations?.[step] ?? 0), 0),
        g.steps.length > 1
          ? (r) =>
              sumOf(
                g.header,
                g.steps.map(([step, label]) => ({ label, value: r.allocations?.[step] ?? 0 })),
              )
          : undefined,
      ),
    ),
    money('debtPay', 'Debt payments', 'Debt', (r) => r.debtPayments ?? 0),
    money('debtOwed', 'Debt owed', 'Debt', (r) => r.debtBalance ?? 0),
    money('mortgageOwed', 'Mortgage owed', 'Debt', (r) => r.mortgageBalance ?? 0),
    money(
      'interest',
      'Interest paid',
      'Debt',
      (r) => (r.mortgageInterest ?? 0) + (r.debtInterest ?? 0),
      (r) =>
        sumOf('Interest paid', [
          { label: 'Mortgage interest', value: r.mortgageInterest ?? 0 },
          { label: 'Interest on loans and cards', value: r.debtInterest ?? 0 },
        ]),
    ),
    money('seTax', 'Self-employment tax', 'Tax', (r) => r.seTax ?? 0),
    money(
      'taxSaved',
      'Tax saved by pre-tax saving',
      'Tax',
      (r) => r.taxSavedByPreTax ?? 0,
      (r) => ({
        title: 'Tax saved by pre-tax saving',
        value: r.taxSavedByPreTax ?? 0,
        sections: [
          {
            title: 'Traditional saving lowers taxable income',
            lines: [
              {
                label: 'Saved before tax',
                value: r.preTaxSaving ?? 0,
                note: '401(k) deferrals, deductible contributions, HSA deposits and traditional waterfall steps',
              },
            ],
            total: {
              label: 'Federal and state tax saved',
              value: r.taxSavedByPreTax ?? 0,
              note: 'the year’s tax with that saving added back, less the tax as it is',
            },
            additive: false,
          },
        ],
      }),
    ),
    money('goalPaid', 'Goal spending', 'Goals', (r) => goalSum(r, 'paid'), perGoal('Goal spending', 'paid')),
    money('goalReserve', 'Goal reserves', 'Goals', (r) => goalSum(r, 'reserve'), perGoal('Goal reserves', 'reserve')),
    money('children', "Children's accounts", 'Year-end balances', (r) => r.childAccounts ?? 0),
    {
      id: 'readiness',
      header: 'Retirement readiness',
      group: 'Year-end balances',
      money: false,
      percent: true,
      value: (r) => readiness?.get(r.year) ?? '',
      explain: (r) => {
        const share = readiness?.get(r.year)
        if (share === undefined || share <= 0) return null
        // Shown in today's dollars like the rest of the table: nominal here, divided by the row's price on display.
        const savings = r.liquid
        const need = r.liquid / share
        return {
          title: 'Retirement readiness',
          value: share,
          unit: 'share',
          sections: [
            {
              title: 'Savings against what retirement needs',
              lines: [
                { label: 'Liquid savings at the year’s end', value: savings },
                {
                  label: 'What retirement needs when it starts',
                  value: need,
                  note: 'each retired year’s spending and taxes, less Social Security and other income, discounted at the savings’ expected real return',
                },
              ],
              total: { label: 'Share of the need saved', value: share, unit: 'share' },
              additive: false,
            },
          ],
        }
      },
    },
    money('netWorth', 'Net worth', 'Year-end balances', netWorthOf, (r) =>
      sumOf('Net worth', [
        { label: 'Total liquid', value: r.liquid },
        { label: 'Home + real estate', value: r.homeEquity ?? 0 },
        { label: "Children's accounts", value: r.childAccounts ?? 0 },
        { label: 'Debt owed', value: -(r.debtBalance ?? 0) },
      ]),
    ),
  ]
  return cols.map((c) => ({ ...c, tip: WORKING_TIPS[c.id] }))
}

export function yearColumns(
  accounts: EngineAccount[],
  {
    phase = 'retirement',
    handOff = null,
    goals = [],
    names = ['Person 1', 'Person 2'],
    readiness = null,
  }: {
    phase?: ResultsPhase
    handOff?: number | null
    goals?: readonly { name: string }[]
    names?: readonly [string, string]
    readiness?: ReadonlyMap<number, number> | null
  } = {},
): YearColumn[] {
  const money = (id: string, header: string, group: string, value: (r: YearRow) => number): YearColumn => ({
    id,
    header,
    group,
    money: true,
    value,
  })
  const cols: YearColumn[] = [
    { id: 'year', header: 'Year', group: '', money: false, value: (r) => r.year },
    agesColumn(handOff),
    money('ssP', `SS ${names[0]}`, 'Income', (r) => r.ss[0]),
    money('ssS', `SS ${names[1]}`, 'Income', (r) => r.ss[1]),
    money('earnings', 'Earnings', 'Income', (r) => r.earnings),
    money('other', 'Other income', 'Income', (r) => r.otherIncome),
    money('invest', 'Dividends + interest', 'Income', (r) => r.investmentIncome),
    money('inherited', 'Inheritances', 'Income', (r) => r.inheritances ?? 0),
    money('expenses', 'Spending', 'Spending', (r) => r.expenses),
    money('housing', 'of which housing', 'Spending', (r) => r.housing ?? 0),
    money('health', 'Healthcare', 'Spending', (r) => r.healthcare),
    money('irmaa', 'of which IRMAA', 'Spending', (r) => r.irmaa),
    money('rmd', 'RMDs', 'Withdrawals', (r) => r.rmd),
    money('inhDist', 'Inherited IRA dist.', 'Withdrawals', (r) => r.inheritedDistributions),
    ...accounts.map((a, i) =>
      money(
        `w${i}`,
        `From ${a.label}`,
        'Withdrawals',
        (r) => (r.withdrawals[i] ?? 0) + (a.kind === 'hsa' ? (r.required[i] ?? 0) : 0),
      ),
    ),
    money('conv', 'Roth conversions', 'Withdrawals', (r) => r.conversions ?? 0),
    money('agi', 'AGI', 'Tax', (r) => r.agi),
    money('deduction', 'Deduction', 'Tax', (r) => r.deduction),
    { id: 'itemized', header: 'Itemized', group: 'Tax', money: false, value: (r) => (r.itemizing ? 'Yes' : 'No') },
    money('ti', 'Taxable income', 'Tax', (r) => r.taxableIncome),
    money('fed', 'Federal tax', 'Tax', (r) => r.federalTax),
    money('state', 'State tax', 'Tax', (r) => r.stateTax),
    money('payroll', 'Payroll tax', 'Tax', (r) => r.payrollTax),
    ...accounts.map((a, i) => money(`b${i}`, a.label, 'Year-end balances', (r) => r.endBalances[i] ?? 0)),
    money('liquid', 'Total liquid', 'Year-end balances', (r) => r.liquid),
    money('home', 'Home + real estate', 'Year-end balances', (r) => r.homeEquity ?? 0),
    money('short', 'Shortfall', 'Year-end balances', (r) => r.shortfall),
  ]
  if (phase !== 'working') return cols
  // Building Years: the working years' columns, grouped in WORKING_GROUPS order (stable within a group).
  const order = (c: YearColumn) => (WORKING_GROUPS as readonly string[]).indexOf(c.group)
  // Earnings show as each adult's wages and self-employment profit instead.
  return [
    ...cols.filter((c) => !retirementOnly(c.id) && c.id !== 'earnings'),
    ...workingColumns(goals, names, readiness),
  ]
    .map((c, i) => ({ c, i }))
    .sort((a, b) => order(a.c) - order(b.c) || a.i - b.i)
    .map(({ c }) => c)
}

/** The Building Years tiles [FR-BLD-5, D: OQ-UI-16]: the Console's working-years outputs, plus saving and goals. */
export interface WorkingSummary {
  savingsRate: number | null
  averageSavingsRate: number | null
  /** Everything saved over the working years, and the employer's part of it (today's dollars). */
  totalSavedReal: number
  employerReal: number
  debtFreeYear: number | null
  hadDebt: boolean
  netWorthAtRetirement: number | null
  /** Working years that drew on savings to cover a shortfall. */
  drawYears: number[]
  /** Goals paid in full on this path, of all goals (null without goals). */
  goalsPaid: number | null
  goals: number
}

/** The working-years summary of one path, from all its rows (the debt-free year can come after retirement). */
export function workingSummary(rows: readonly YearRow[], summary: PathSummary): WorkingSummary {
  const o = householdOutputs(rows)
  const working = rows.filter((r) => r.saved !== undefined)
  const paid = summary.goals?.paidInFull
  return {
    savingsRate: o.savingsRate,
    averageSavingsRate: o.averageSavingsRate,
    totalSavedReal: working.reduce((t, r) => t + (r.saved ?? 0) / r.price, 0),
    employerReal: working.reduce((t, r) => t + (r.employerContributions ?? 0) / r.price, 0),
    debtFreeYear: o.debtFreeYear,
    hadDebt: o.hadDebt,
    netWorthAtRetirement: o.netWorthAtRetirement,
    drawYears: o.shortfallYears,
    goalsPaid: paid && paid.length > 0 ? paid.reduce((t, x) => t + x, 0) : null,
    goals: paid?.length ?? 0,
  }
}

const LIMIT_KIND: Record<string, string> = { deferral: '401(k) deferrals', ira: 'IRA', hsa: 'HSA' }

/**
 * The Limits used tab [RPT-BLD-8, D: OQ-UI-16]: for each adult and limit that appears in the rows, what was put in and
 * the share of the limit it used, year by year. Years without wages have no limits to use.
 */
export function limitColumns(rows: readonly YearRow[], names: readonly string[], handOff: number | null): YearColumn[] {
  const seen: { person: 0 | 1; kind: 'deferral' | 'ira' | 'hsa' }[] = []
  for (const r of rows)
    for (const l of r.limits ?? [])
      if (!seen.some((x) => x.person === l.person && x.kind === l.kind)) seen.push({ person: l.person, kind: l.kind })
  const order = ['deferral', 'ira', 'hsa']
  seen.sort((a, b) => a.person - b.person || order.indexOf(a.kind) - order.indexOf(b.kind))
  const use = (r: YearRow, x: (typeof seen)[number]) =>
    r.limits?.find((l) => l.person === x.person && l.kind === x.kind)
  return [
    { id: 'year', header: 'Year', group: '', money: false, value: (r) => r.year },
    agesColumn(handOff),
    ...seen.flatMap((x): YearColumn[] => {
      const label = `${names[x.person] ?? `Person ${x.person + 1}`}: ${LIMIT_KIND[x.kind]}`
      const id = `${x.kind}${x.person}`
      return [
        {
          id: `${id}Used`,
          header: label,
          group: 'Limits',
          money: true,
          tip: 'What went in this year, from pay and from the surplus, counted against this limit.',
          value: (r) => use(r, x)?.used ?? 0,
        },
        {
          id: `${id}Limit`,
          header: `${label} limit`,
          group: 'Limits',
          money: true,
          tip: 'The year’s limit for this adult, with the catch-up for their age.',
          value: (r) => use(r, x)?.limit ?? 0,
        },
        {
          id: `${id}Share`,
          header: `${label}, share of limit`,
          group: 'Limits',
          tip: 'How much of the limit was used. Under 100% leaves room to save more before tax.',
          money: false,
          percent: true,
          value: (r) => {
            const u = use(r, x)
            return u && u.limit > 0 ? u.used / u.limit : ''
          },
        },
      ]
    }),
  ]
}

/** Whether a column has something to show in these rows: text always, numbers when some row isn't zero. */
export function hasValues(c: YearColumn, rows: readonly YearRow[]): boolean {
  if (!c.money && !c.percent) return true
  return rows.some((r) => {
    const v = c.value(r)
    return typeof v === 'number' && Math.abs(v) > (c.percent ? 0.0005 : 0.5)
  })
}

/**
 * The path's summary for retirement alone: taxes, the lowest liquid balance and depletion over the given rows (the
 * retirement years). Terminal wealth and lifetime Social Security are the same either way.
 */
export function retirementSummary(s: PathSummary, rows: readonly YearRow[]): PathSummary {
  if (rows.length === 0) return s
  return {
    ...s,
    lifetimeTaxReal: rows.reduce((t, r) => t + (r.totalTax + r.irmaa) / r.price, 0),
    minLiquidReal: Math.min(...rows.map((r) => r.liquid / r.price)),
    depletedYear: rows.find((r) => r.shortfall > 1)?.year ?? null,
  }
}

export function toCsv(rows: YearRow[], cols: YearColumn[], real: boolean): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const lines = [cols.map((c) => esc(c.header)).join(',')]
  for (const r of rows) {
    lines.push(
      cols
        .map((c) => {
          const v = c.value(r)
          if (typeof v === 'number' && c.money) return String(Math.round(real ? v / r.price : v))
          if (typeof v === 'number' && c.percent) return `${Math.round(v * 1000) / 10}%`
          return esc(String(v))
        })
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

/** Withdrawal schedule [FR-WD-5, FR-OUT-5]: per account, required plus discretionary withdrawals, and conversions. */
export function scheduleColumns(accounts: EngineAccount[], handOff: number | null = null): YearColumn[] {
  const money = (id: string, header: string, value: (r: YearRow) => number): YearColumn => ({
    id,
    header,
    group: 'Schedule',
    money: true,
    value,
  })
  return [
    { id: 'year', header: 'Year', group: '', money: false, value: (r) => r.year },
    agesColumn(handOff),
    ...accounts.map((a, i) => money(`s${i}`, a.label, (r) => (r.required[i] ?? 0) + (r.withdrawals[i] ?? 0))),
    money('conv', 'Roth conversions', (r) => r.conversions ?? 0),
    money(
      'total',
      'Total withdrawn',
      (r) => r.required.reduce((x, y) => x + y, 0) + r.withdrawals.reduce((x, y) => x + y, 0),
    ),
  ]
}
