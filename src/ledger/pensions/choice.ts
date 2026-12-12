import { z } from 'zod'

// A pension's pending choice [P15.12, Q9, Q23, FR-RET-7]: the options the plan offers before payments start, a lump
// sum or a monthly annuity, single life or joint and survivor at a percentage, each with its amounts and start. It is
// a role attribute of the pension's income account, so it travels in the change log like any other fact. The plan
// assumes the first option until one is chosen; the Retiring Years Console compares them and recommends one.
// Choosing an annuity writes its payout to the account's own attributes and drops the choice; choosing the lump sum
// keeps the choice, marked chosen, so the plan still rolls it into a traditional IRA until the money moves. Amounts
// are cents.
//
// An annuity paid for by an account [P17.4, FR-RET-12] uses the same choice: keep the account invested, or annuitize
// it on one of the quotes (each an annuity option, with the premium its payment is for). Choosing keep, like a lump
// sum, keeps the choice marked chosen, without a payout: the account stays invested and the link stays.

const date = z.string().regex(/^(19|20)\d\d-\d\d-\d\d$/, 'Use a date like 2028-07-01.')

export const PensionOption = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('lump-sum'),
    /** Paid once, rolled into a traditional IRA. */
    amount: z.int().min(1),
    date,
  }),
  z.strictObject({
    kind: z.literal('annuity'),
    /** The gross monthly payment at the start. */
    monthly: z.int().min(1),
    startDate: date,
    /** What the spouse keeps after the owner dies: 0 for single life. */
    survivorPercent: z.number().finite().min(0).max(1),
    /** An annuity's quote: the premium the monthly payment is for (FR-RET-12). */
    quotePremium: z.int().min(1).optional(),
  }),
  /** Keep the account that would pay for the annuity invested (a linked annuity only). */
  z.strictObject({ kind: z.literal('keep') }),
])
export type PensionOption = z.infer<typeof PensionOption>

export const pensionChoiceSchema = z
  .strictObject({
    options: z.array(PensionOption).min(2).max(8),
    /** The option chosen, when it's a lump sum still to be paid or keep (an annuity choice replaces the choice). */
    chosen: z.int().min(0).optional(),
    /** When the plan needs the answer, if it says. */
    deadline: date.optional(),
  })
  .refine((c) => c.chosen === undefined || c.chosen < c.options.length, {
    message: 'The chosen option isn’t one of the options.',
    path: ['chosen'],
  })
  .refine((c) => c.options.filter((o) => o.kind === 'keep').length <= 1, {
    message: 'Keep the account is one option.',
    path: ['options'],
  })
export type PensionChoice = z.infer<typeof pensionChoiceSchema>

const usd = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-US')}`

/** An option's name: "Lump sum", "Single life" or "Joint and 50% survivor". */
export function optionName(o: PensionOption): string {
  if (o.kind === 'keep') return 'Keep the account'
  if (o.kind === 'lump-sum') return 'Lump sum'
  if (o.survivorPercent === 0) return 'Single life'
  return `Joint and ${Math.round(o.survivorPercent * 100)}% survivor`
}

const monthYear = (d: string) =>
  new Date(`${d.slice(0, 7)}-15T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** An option's amounts in a few words: "$412,000 in Jul 2028" or "$2,350 a month from Jul 2028". */
export function optionSummary(o: PensionOption): string {
  if (o.kind === 'keep') return 'stays invested'
  return o.kind === 'lump-sum'
    ? `${usd(o.amount)} in ${monthYear(o.date)}`
    : `${usd(o.monthly)} a month from ${monthYear(o.startDate)}`
}

const PAYOUT_KEYS = new Set(['choice', 'monthly', 'startDate', 'survivorPercent'])

/**
 * The account attributes after choosing option `i` [P15.12]: an annuity's payout replaces the choice; a lump sum
 * stays a choice, marked chosen, and the account has no monthly payment.
 */
export function attrsChoosing(attrs: Readonly<Record<string, unknown>>, i: number): Record<string, unknown> {
  const choice = attrs.choice as PensionChoice
  const o = choice.options[i]!
  const rest = Object.fromEntries(Object.entries(attrs).filter(([k]) => !PAYOUT_KEYS.has(k)))
  if (o.kind === 'lump-sum') return { ...rest, choice: { ...choice, chosen: i } }
  // Keep the account [FR-RET-12]: no annuity, so no payout and no quote; the choice stays, marked chosen.
  if (o.kind === 'keep') {
    const { quotePremium: _q, ...kept } = rest
    return { ...kept, choice: { ...choice, chosen: i } }
  }
  return {
    ...rest,
    monthly: o.monthly,
    startDate: o.startDate,
    survivorPercent: o.survivorPercent,
    ...(o.quotePremium !== undefined ? { quotePremium: o.quotePremium } : {}),
  }
}
