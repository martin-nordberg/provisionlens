// Differential tests for the working years [NFR-TEST-13]: the production engine's wages, contributions, loans and
// waterfall must match the independent reference implementations (test/reference/buildingReference.ts) on random
// inputs.
import { describe, expect, test } from 'bun:test'
import fc from 'fast-check'
import { phasedLimit, planContribution } from '@/engine/building/contributions.ts'
import { scheduleDebts } from '@/engine/building/loans.ts'
import { projectWages } from '@/engine/building/wages.ts'
import { runWaterfall } from '@/engine/building/waterfall.ts'
import { ym } from '@/engine/core/dates.ts'
import { limitRules } from '@/engine/rules/tables.ts'
import { Work } from '@/schema/model.ts'
import { refLoans, refPhase, refPlan, refWages, refWaterfall } from './reference/buildingReference.ts'

const runs = { numRuns: 200, seed: 20270101 }
const ymStr = fc
  .tuple(fc.integer({ min: 2027, max: 2040 }), fc.integer({ min: 1, max: 12 }))
  .map(([y, m]) => `${y}-${String(m).padStart(2, '0')}`)

describe('working years: production vs reference', () => {
  test('wages: growth, changes, gaps, bonuses and retirement', () => {
    fc.assert(
      fc.property(
        fc.record({
          salary: fc.integer({ min: 0, max: 400_000 }),
          growth: fc.double({ min: -0.02, max: 0.08, noNaN: true }),
          changes: fc.array(
            fc.oneof(
              fc.record({ date: ymStr, salary: fc.integer({ min: 0, max: 300_000 }) }),
              fc.record({ date: ymStr, raise: fc.double({ min: -0.5, max: 0.5, noNaN: true }) }),
            ),
            { maxLength: 4 },
          ),
          bonuses: fc.array(
            fc.record({
              amount: fc.integer({ min: 0, max: 50_000 }),
              date: ymStr,
              yearly: fc.boolean(),
              until: fc.option(ymStr, { nil: undefined }),
            }),
            { maxLength: 2 },
          ),
          retireAt: fc.option(ymStr, { nil: undefined }),
        }),
        (w) => {
          const work = Work.parse(w)
          const prod = projectWages(work, ym(2027, 1), 2045, w.growth)
          const ref = refWages(w, '2027-01', 2045, w.growth)
          expect(prod.length).toBe(ref.length)
          for (let i = 0; i < prod.length; i++) expect(prod[i]!.wages).toBeCloseTo(ref[i]!.wages, 4)
        },
      ),
      runs,
    )
  })

  test('employer plans: 402(g), catch-ups, the Roth catch-up rule, the match and 415(c)', () => {
    fc.assert(
      fc.property(
        fc.record({
          year: fc.constantFrom(2025, 2026),
          pay: fc.integer({ min: 1_000, max: 500_000 }),
          elected: fc.integer({ min: 0, max: 60_000 }),
          rothShare: fc.double({ min: 0, max: 1, noNaN: true }),
          tiers: fc.array(
            fc.record({
              rate: fc.double({ min: 0, max: 1.5, noNaN: true }),
              upTo: fc.double({ min: 0, max: 0.1, noNaN: true }),
            }),
            {
              maxLength: 2,
            },
          ),
          nonElective: fc.double({ min: 0, max: 0.25, noNaN: true }),
          age: fc.integer({ min: 20, max: 70 }),
          otherDeferrals: fc.integer({ min: 0, max: 30_000 }),
          priorYearWages: fc.integer({ min: 0, max: 400_000 }),
        }),
        (x) => {
          const prod = planContribution({
            pay: x.pay,
            elected: x.elected,
            rothShare: x.rothShare,
            match: x.tiers,
            nonElective: x.nonElective,
            age: x.age,
            otherDeferrals: x.otherDeferrals,
            priorYearWages: x.priorYearWages,
            rothCatchUpRuleInForce: x.year >= 2026,
            limits: limitRules.params(x.year).value,
          })
          const ref = refPlan({ ...x, match: x.tiers })
          expect(prod.traditional).toBeCloseTo(ref.traditional, 6)
          expect(prod.roth).toBeCloseTo(ref.roth, 6)
          expect(prod.employer).toBeCloseTo(ref.employer, 6)
        },
      ),
      runs,
    )
  })

  test('IRA phase-outs (Pub 590-A)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9_000 }),
        fc.integer({ min: 0, max: 300_000 }),
        fc.integer({ min: 50_000, max: 250_000 }),
        fc.integer({ min: 1_000, max: 30_000 }),
        (limit, magi, lo, width) => {
          expect(phasedLimit(limit, magi, [lo, lo + width])).toBe(refPhase(limit, magi, lo, lo + width))
        },
      ),
      runs,
    )
  })

  test('loans: payoff months and interest for each strategy', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            balance: fc.integer({ min: 0, max: 60_000 }),
            rate: fc.double({ min: 0, max: 0.25, noNaN: true }),
            payment: fc.integer({ min: 50, max: 2_000 }),
          }),
          { minLength: 1, maxLength: 4 },
        ),
        fc.constantFrom('minimum', 'avalanche', 'snowball') as fc.Arbitrary<'minimum' | 'avalanche' | 'snowball'>,
        fc.integer({ min: 0, max: 800 }),
        (raw, kind, extra) => {
          // A payment that covers the first month's interest, so each loan amortizes.
          const loans = raw.map((l, i) => ({
            id: `L${i}`,
            ...l,
            payment: Math.max(l.payment, (l.balance * l.rate) / 12 + 10),
          }))
          const prod = scheduleDebts(
            loans.map((l) => ({ id: l.id, balance: l.balance, asOf: 0, annualRate: l.rate, payment: l.payment })),
            { kind, extraMonthly: extra },
            600,
          ).outcomes
          const ref = refLoans(loans, kind, extra, 600)
          for (const l of loans) {
            expect(prod.get(l.id)!.payoff).toBe(ref.get(l.id)!.payoff)
            expect(prod.get(l.id)!.totalInterest).toBeCloseTo(ref.get(l.id)!.interest, 4)
          }
        },
      ),
      { ...runs, numRuns: 100 },
    )
  })

  test('the waterfall: steps in order, deductible steps at their after-tax cost', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 150_000 }),
        fc.array(fc.record({ room: fc.integer({ min: 0, max: 40_000 }), deductible: fc.boolean() }), {
          minLength: 1,
          maxLength: 8,
        }),
        fc.double({ min: 0, max: 0.4, noNaN: true }),
        (cash, steps, rate) => {
          // A progressive tax saving: the rate on the first $20,000 deducted, twice it above.
          const saved = (d: number) => rate * Math.min(d, 20_000) + 2 * rate * Math.max(0, d - 20_000)
          const order = steps.map(
            (_, i) =>
              (
                [
                  'match',
                  'hsa',
                  'retirement',
                  'taxable',
                  'emergency-month',
                  'emergency-full',
                  'extra-mortgage',
                  'high-rate-debt',
                ] as const
              )[i]!,
          )
          const prod = runWaterfall({
            surplus: cash,
            order,
            steps: Object.fromEntries(
              steps.map((s, i) => [
                order[i],
                [{ target: i, room: s.room, ...(s.deductible ? { deductibleFor: 0 as const } : {}) }],
              ]),
            ),
            taxSaved: (d) => saved(d[0] + d[1]),
          })
          const ref = refWaterfall(cash, steps, saved)
          for (let i = 0; i < steps.length; i++) {
            const got = prod.allocations.find((a) => a.target === i)?.amount ?? 0
            expect(Math.abs(got - ref[i]!)).toBeLessThan(0.01)
          }
        },
      ),
      runs,
    )
  })
})
