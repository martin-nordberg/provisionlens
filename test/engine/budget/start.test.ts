import { describe, expect, test } from 'bun:test'
import { monthlyByAccount, monthRanges } from '@/engine/budget/actuals.ts'
import { expandBudget } from '@/engine/budget/expand.ts'
import { budgetTemplates, fromActuals, fromForecast, fromTemplate, rollForward } from '@/engine/budget/start.ts'
import { type Pattern, patternSchema } from '@/ledger/budget/pattern.ts'

// FR-BUD-12, FR-BUD-1, D: OQ-BUD-13, D: OQ-BUD-19: each way of starting a budget.

const body = (acctId: string, pattern: object) => ({
  acctId: acctId as never,
  description: acctId,
  pattern: patternSchema.parse(pattern) as Pattern,
})
const year = (lines: readonly { acctId?: unknown; pattern: Pattern }[], y: number) =>
  expandBudget(
    lines.map((l, i) => ({ pattern: l.pattern, acctId: l.acctId as never, id: `l${i}` })),
    y,
  )

const pay = { kind: 'recurring', amount: 300_000, frequency: { unit: 'week', every: 2 }, anchor: '2026-01-02' }
const lines2026 = [
  body('salary', { ...pay, steps: [{ from: '2026-04-01', amount: 320_000 }] }),
  body('rent', { kind: 'recurring', amount: 150_000, frequency: { unit: 'month', every: 1 }, anchor: '2026-01-01' }),
  body('roof', { kind: 'one-time', date: '2026-06-10', amount: 1_200_000 }),
  body('car', {
    kind: 'recurring',
    amount: 40_000,
    frequency: { unit: 'month', every: 1 },
    anchor: '2025-09-15',
    count: 12,
  }),
  body('camp', {
    kind: 'recurring',
    amount: 50_000,
    frequency: { unit: 'month', every: 1 },
    anchor: '2026-01-01',
    start: '2026-06-01',
    end: '2026-08-31',
  }),
  body('heat', { kind: 'seasonal', annual: 240_000, profile: 'Heating' }),
  body('giving', { kind: 'percentage', rate: 0.1, base: 'gross-income' }),
  body('mortgage', { kind: 'loan-payment', day: 1 }),
]

describe('starting a budget', () => {
  test('last year’s budget rolled forward: dates move, steps fold in, amounts inflate, finished lines drop', () => {
    const rolled = rollForward(lines2026, 2026, 2027, 0.03)
    expect(rolled.map((l) => l.acctId as string)).toEqual(['salary', 'rent', 'camp', 'heat', 'giving', 'mortgage'])
    const salary = rolled[0]!.pattern as Extract<Pattern, { kind: 'recurring' }>
    // The April raise is now the base, raised 3%; the anchor stays, so the paychecks keep their Fridays.
    expect(salary.amount).toBe(Math.round(320_000 * 1.03))
    expect(salary.steps).toBeUndefined()
    expect(salary.anchor).toBe('2026-01-02' as never)
    const camp = rolled[2]!.pattern as Extract<Pattern, { kind: 'recurring' }>
    expect([camp.start, camp.end]).toEqual(['2027-06-01', '2027-08-31'] as never)
    expect(rolled[3]!.pattern).toEqual({ kind: 'seasonal', annual: Math.round(240_000 * 1.03), profile: 'Heating' })
    expect(rolled[4]!.pattern).toEqual(lines2026[6]!.pattern)
    expect(rolled[5]!.pattern).toEqual(lines2026[7]!.pattern)
    const y = year(rolled, 2027)
    expect(y.byLine.get('l2')!.filter((v) => v > 0)).toHaveLength(3)
    // Two years forward compounds the inflation.
    expect((rollForward(lines2026, 2026, 2028, 0.03)[1]!.pattern as { amount: number }).amount).toBe(
      Math.round(150_000 * 1.03 ** 2),
    )
  })

  test('the year after’s draft from next year’s: a roll-forward with no inflation keeps the amounts', () => {
    const next = rollForward(lines2026, 2026, 2027)
    const after = rollForward(next, 2027, 2028)
    expect((after[1]!.pattern as { amount: number }).amount).toBe(150_000)
  })

  test('next year from this year’s forecast: each line scaled to its forecast', () => {
    const withIds = lines2026.map((l, i) => ({ ...l, id: `l${i}` }))
    const budgeted = new Map([
      ['l1', 1_800_000],
      ['l5', 240_000],
    ])
    const forecast = new Map([
      ['l1', 1_800_000],
      ['l5', 264_000],
    ])
    const next = fromForecast(withIds, budgeted, forecast, 2026)
    const heat = next.find((l) => l.acctId === 'heat')!.pattern as { annual: number }
    expect(heat.annual).toBe(264_000) // running 10% over
    expect((next.find((l) => l.acctId === 'rent')!.pattern as { amount: number }).amount).toBe(150_000)
    expect(next.some((l) => l.acctId === 'roof')).toBe(false)
  })

  test('from last year’s actuals: monthly averages or the same months, income and expense accounts only', () => {
    const ranges = monthRanges(2026)
    expect(ranges[1]).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    const typeOf = new Map([
      ['groceries', 'EXPENSE'],
      ['salary', 'INCOME'],
      ['checking', 'ASSET'],
      ['idle', 'EXPENSE'],
    ] as const)
    const totals = [
      { col: 0, acctId: 'groceries', debit: 50_000, credit: 0 },
      { col: 0, acctId: 'groceries', debit: 0, credit: 2_000 }, // a refund
      { col: 11, acctId: 'groceries', debit: 80_000, credit: 0 },
      { col: 0, acctId: 'salary', debit: 0, credit: 500_000 },
      { col: 0, acctId: 'checking', debit: 500_000, credit: 0 },
    ]
    const actuals = monthlyByAccount(totals, typeOf)
    expect(actuals.get('groceries')![0]).toBe(48_000)
    const accounts = [...typeOf].map(([id, acctType]) => ({ id, acctType })) as never
    const avg = fromActuals(actuals, accounts, 'average', 2027)
    expect(avg.map((l) => l.acctId as string)).toEqual(['groceries', 'salary'])
    expect((avg[0]!.pattern as { amount: number }).amount).toBe(Math.round(128_000 / 12))
    const same = fromActuals(actuals, accounts, 'same-month', 2027)
    expect(same[0]!.pattern).toEqual({ kind: 'seasonal', monthly: [48_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 80_000] })
    for (const l of [...avg, ...same]) expect(patternSchema.safeParse(l.pattern).success).toBe(true)
  })

  test('from a template: lines on the first account with each role; roles no account has are listed', () => {
    const accounts = [
      { id: 'job', role: 'wages' },
      { id: 'apt', role: 'rent' },
      { id: 'food', role: 'essential-living' },
    ] as never
    const { lines, missing } = fromTemplate(budgetTemplates[0]!, accounts, 2027)
    expect(lines.map((l) => l.acctId as string)).toEqual(['job', 'apt', 'food'])
    expect(missing).toEqual(['utilities', 'discretionary', 'gifts-to-people'])
    for (const t of budgetTemplates) {
      for (const l of t.lines) expect(patternSchema.safeParse(l.pattern(2027)).success).toBe(true)
    }
  })
})

describe('a goal’s line (P15.8, Q12)', () => {
  test('doesn’t roll forward or carry into next year’s forecast, whatever its pattern', () => {
    const goalLine = {
      ...body('travel', {
        kind: 'recurring',
        amount: 50_000,
        frequency: { unit: 'month', every: 1 },
        anchor: '2026-01-01',
      }),
      goalId: 'trip',
    }
    const rent = lines2026[1]!
    expect(rollForward([rent, goalLine], 2026, 2027).map((l) => String(l.acctId))).toEqual(['rent'])
    const ids = [
      { ...rent, id: 'a' },
      { ...goalLine, id: 'b' },
    ]
    expect(fromForecast(ids, new Map(), new Map(), 2026).map((l) => String(l.acctId))).toEqual(['rent'])
  })
})
