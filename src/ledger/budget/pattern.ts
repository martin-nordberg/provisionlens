import { z } from 'zod'
import { isoDateSchema } from '@/ledger/core/IsoDate.ts'

// A budget line's amount pattern [FR-BUD-6 to FR-BUD-10]: when its amounts occur and how large they are. Amounts are
// integer cents in the line's normal direction (income received, an expense paid, money saved into an asset, a loan's
// principal paid) [D: OQ-LED-2]. The budget engine (src/engine/budget) expands a pattern into dated occurrences.

const cents = z.number().int().nonnegative().max(1e13)
const day = z.number().int().min(1).max(31)

/** Weekend shifting [FR-BUD-11, D: OQ-BUD-7]: an occurrence on a Saturday or Sunday moves to Friday or Monday. */
export const weekendShiftSchema = z.enum(['none', 'earlier', 'later'])
export type WeekendShift = z.infer<typeof weekendShiftSchema>

/**
 * Recurring frequencies [FR-BUD-7]. The anchor date gives the weekday (weekly), the day of the month (monthly, unless
 * `day` is set; 31 means the last day) and the month and day (yearly). Quarterly is every 3 months, twice a year
 * every 6; every N years budgets a multi-year item in the year it falls due [D: OQ-BUD-8].
 */
export const frequencySchema = z.discriminatedUnion('unit', [
  z.strictObject({ unit: z.literal('week'), every: z.number().int().min(1).max(52) }),
  z.strictObject({ unit: z.literal('semimonth'), days: z.tuple([day, day]) }),
  z.strictObject({ unit: z.literal('month'), every: z.number().int().min(1).max(60), day: day.optional() }),
  z.strictObject({ unit: z.literal('year'), every: z.number().int().min(1).max(50) }),
])
export type Frequency = z.infer<typeof frequencySchema>

/** A dated amount change [FR-BUD-9]: the amount from that date on. */
export const stepSchema = z.strictObject({ from: isoDateSchema, amount: cents })

const recurring = z.strictObject({
  kind: z.literal('recurring'),
  amount: cents,
  frequency: frequencySchema,
  /** The first occurrence; the series runs from here. */
  anchor: isoDateSchema,
  /** Duration [FR-BUD-8]: open-ended when none of these is set. */
  start: isoDateSchema.optional(),
  end: isoDateSchema.optional(),
  /** Occurrences from the anchor, e.g. 10 remaining car payments. */
  count: z.number().int().min(1).max(10_000).optional(),
  steps: z.array(stepSchema).max(24).optional(),
  shift: weekendShiftSchema.optional(),
})

const seasonal = z.strictObject({
  kind: z.literal('seasonal'),
  /** Twelve monthly amounts, January first, or `annual` spread by a seasonal profile [D: OQ-BUD-6]. */
  monthly: z.array(cents).length(12).optional(),
  annual: cents.optional(),
  /** A built-in profile's or the budget's own profile's name [FR-BUD-10]. */
  profile: z.string().trim().min(1).max(40).optional(),
  /** The day of each month the amount falls on (the 1st by default). */
  day: day.optional(),
  shift: weekendShiftSchema.optional(),
})

const oneTime = z.strictObject({ kind: z.literal('one-time'), date: isoDateSchema, amount: cents })

/** An annual total spread evenly over the months; the line can be tracked against the total [FR-BUD-20]. */
const irregular = z.strictObject({ kind: z.literal('irregular'), annual: cents })

/** A share of the year's gross or net income, budgeted from budgeted income and tracked against actual [D: OQ-BUD-16]. */
const percentage = z.strictObject({
  kind: z.literal('percentage'),
  rate: z.number().min(0).max(1),
  base: z.enum(['gross-income', 'net-income']),
  day: day.optional(),
})

/**
 * A loan payment on a loan's liability account [D: OQ-BUD-11]: each month's payment splits into principal (this line)
 * and interest (the loan's interest account) from the loan's amortization. The payment is the role's monthly payment
 * unless `amount` overrides it; `extra` is regular extra principal.
 */
const loanPayment = z.strictObject({
  kind: z.literal('loan-payment'),
  day,
  amount: cents.optional(),
  extra: cents.optional(),
  shift: weekendShiftSchema.optional(),
})

export const patternSchema = z
  .discriminatedUnion('kind', [recurring, seasonal, oneTime, irregular, percentage, loanPayment])
  .superRefine((p, ctx) => {
    if (p.kind === 'seasonal') {
      const byMonth = p.monthly !== undefined
      const byProfile = p.annual !== undefined && p.profile !== undefined
      if (byMonth === byProfile) {
        ctx.addIssue({
          code: 'custom',
          message: 'A seasonal line has 12 monthly amounts, or an annual total and a profile.',
        })
      }
    }
    if (p.kind === 'recurring') {
      if (p.end !== undefined && p.end < p.anchor) {
        ctx.addIssue({ code: 'custom', message: 'A recurring line ends after its first date.' })
      }
      if (p.start !== undefined && p.end !== undefined && p.end < p.start) {
        ctx.addIssue({ code: 'custom', message: 'A recurring line ends after it starts.' })
      }
    }
  })
export type Pattern = z.infer<typeof patternSchema>
export type PatternKind = Pattern['kind']

/** A named set of 12 monthly weights [FR-BUD-10]. */
export const seasonalProfileSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  weights: z.array(z.number().nonnegative().max(1e6)).length(12),
})
export type SeasonalProfile = z.infer<typeof seasonalProfileSchema>
