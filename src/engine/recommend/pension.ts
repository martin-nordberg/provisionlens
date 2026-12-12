// Pension decisions [P15.12, Q9, Q23, FR-RET-7]: a pension with a choice still to make is compared option by option,
// as claiming dates are. Each option is a variant of the household with that option picked: an annuity (single life,
// or joint and survivor at a percentage) or a lump sum rolled into a traditional IRA. The Console runs each variant
// at the recommended claiming date on the same paths and seed, and the same objective picks one: the highest median
// after-tax terminal wealth among options that meet the success floor (and the bequest floor), or else the highest
// success probability.
import type { EngineHousehold, PensionChoiceT, PensionOptionT } from '../../schema/model.ts'
import { parseYM, type YM } from '../core/dates.ts'
import type { CandidateMetrics } from './metrics.ts'
import { type ObjectiveSettings, qualifies } from './recommend.ts'

/** An option's name: "Lump sum", "Single life" or "Joint and 50% survivor". */
export function optionLabel(o: PensionOptionT): string {
  if (o.kind === 'keep') return 'Keep the account'
  if (o.kind === 'lump-sum') return 'Lump sum'
  if (o.survivorPercent === 0) return 'Single life'
  return `Joint and ${Math.round(o.survivorPercent * 100)}% survivor`
}

/** A pension with a choice still to make, by its index in the scenario's `income.choices`. */
export type PendingChoice = { index: number; choice: PensionChoiceT }

export function pendingChoices(file: EngineHousehold, scenarioId: string): PendingChoice[] {
  const s = file.scenarios.find((x) => x.id === scenarioId)
  if (!s) return []
  return s.income.choices.flatMap((choice, index) =>
    !choice.decided && choice.options.length > 1 ? [{ index, choice }] : [],
  )
}

/** The household with option `option` picked for choice `index` of the scenario, everything else the same. */
export function withOption(file: EngineHousehold, scenarioId: string, index: number, option: number): EngineHousehold {
  return {
    ...file,
    scenarios: file.scenarios.map((s) =>
      s.id !== scenarioId
        ? s
        : {
            ...s,
            income: {
              ...s.income,
              choices: s.income.choices.map((c, i) => (i === index ? { ...c, picked: option } : c)),
            },
          },
    ),
  }
}

export type OptionRecommendation = {
  /** The option recommended, by index. */
  best: number
  /** False when no option meets the floors: the one with the highest success probability. */
  floorsMet: boolean
  metrics: CandidateMetrics[]
}

/** Picks an option from each option's metrics (in option order), with the claiming search's objective. */
export function recommendOption(metrics: CandidateMetrics[], o: ObjectiveSettings): OptionRecommendation | null {
  if (metrics.length === 0) return null
  const idx = metrics.map((_, i) => i)
  const q = idx.filter((i) => qualifies(metrics[i]!, o))
  const better = (a: number, b: number, bySuccess: boolean) => {
    const x = metrics[a]!
    const y = metrics[b]!
    if (bySuccess && y.successProb !== x.successProb) return y.successProb > x.successProb ? b : a
    return y.terminal.p50 > x.terminal.p50 ? b : a
  }
  if (q.length === 0) return { best: idx.reduce((a, b) => better(a, b, true)), floorsMet: false, metrics }
  return { best: q.reduce((a, b) => better(a, b, false)), floorsMet: true, metrics }
}

/**
 * The month an annuity option's payments add up to a lump sum (nominal, with the COLA), or null if they never do
 * by `until`. The owner is assumed alive throughout: it's the break-even, not a forecast.
 */
export function breakEvenMonth(
  lump: { amount: number },
  annuity: Extract<PensionOptionT, { kind: 'annuity' }>,
  colaPercent: number,
  until: YM,
): YM | null {
  const start = parseYM(annuity.start)
  let total = 0
  for (let m = start; m <= until; m++) {
    total += annuity.monthly * (1 + colaPercent) ** Math.floor((m - start) / 12)
    if (total >= lump.amount) return m
  }
  return null
}

export type PensionText = {
  name: (o: PensionOptionT) => string
  money: (x: number) => string
  /** "Mar 2041 (age 79)" for a month, with the owner's age. */
  when: (m: YM) => string
  /** The last month worth checking a break-even against (the owner's 100th birthday). */
  until: YM
  /** The owner's name. */
  owner: string
  /**
   * A linked annuity's choice [FR-RET-12]: what annuitizing would take from the account (the amount used, else its
   * balance today), for the break-even age.
   */
  amountUsed?: number
}

/** Explain: why the recommended option, how the others compare, and what the survivor keeps. */
export function explainOption(rec: OptionRecommendation, c: PensionChoiceT, t: PensionText): string[] {
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const b = rec.metrics[rec.best]!
  const opt = c.options[rec.best]!
  const lines: string[] = []
  if (!rec.floorsMet)
    lines.push(
      `No option meets the success floor. ${t.name(opt)} gives the highest probability of never running out of savings: ${pct(b.successProb)}.`,
    )
  else
    lines.push(
      `${t.name(opt)} gives the highest median after-tax terminal wealth among the options that meet the success floor: ${t.money(b.terminal.p50)}, in today's dollars, with a ${pct(b.successProb)} success probability.`,
    )
  for (const [i, m] of rec.metrics.entries()) {
    if (i === rec.best) continue
    const d = m.terminal.p50 - b.terminal.p50
    lines.push(
      `${t.name(c.options[i]!)}: ${t.money(m.terminal.p50)} (${d >= 0 ? '+' : '−'}${t.money(Math.abs(d))}), success ${pct(m.successProb)}.`,
    )
  }
  // The survivor: joint and survivor keeps a share for the spouse; single life stops at the owner’s death; a lump
  // sum is the IRA's, inherited by the spouse.
  if (opt.kind === 'annuity' && opt.survivorPercent > 0)
    lines.push(`After ${t.owner}’s death the spouse keeps ${pct(opt.survivorPercent)} of the payment, for life.`)
  else if (opt.kind === 'annuity' && c.options.some((o) => o.kind === 'annuity' && o.survivorPercent > 0))
    lines.push(`Single life pays more each month, but nothing after ${t.owner}’s death.`)
  else if (opt.kind === 'keep')
    lines.push(
      'Keeping the account leaves it invested, drawn as needed and taxed gains first; what’s left goes to the spouse, then to heirs, who pay tax on its gain.',
    )
  else if (opt.kind === 'lump-sum')
    lines.push(
      `The lump sum goes into a traditional IRA: taxed as it’s withdrawn, and the spouse’s after ${t.owner}’s death.`,
    )
  if (opt.kind === 'lump-sum' && rec.floorsMet)
    lines.push(
      'What’s left of the IRA is part of the estate, where an annuity’s payments stop; terminal wealth counts that.',
    )
  // A linked annuity's options: the age the payments received pass the amount used [FR-RET-12].
  if (c.fundedBy !== undefined && t.amountUsed !== undefined && t.amountUsed > 0)
    for (const o of c.options) {
      if (o.kind !== 'annuity') continue
      const m = breakEvenMonth({ amount: t.amountUsed }, o, c.colaPercent, t.until)
      lines.push(
        m === null
          ? `${t.name(o)} never pays back the ${t.money(t.amountUsed)} it uses, before inflation, by age 100.`
          : `${t.name(o)} pays back the ${t.money(t.amountUsed)} it uses, before inflation, by ${t.when(m)}.`,
      )
    }
  const lump = c.options.find((o) => o.kind === 'lump-sum')
  if (lump?.kind === 'lump-sum')
    for (const o of c.options) {
      if (o.kind !== 'annuity') continue
      const m = breakEvenMonth(lump, o, c.colaPercent, t.until)
      lines.push(
        m === null
          ? `${t.name(o)} never pays as much as the lump sum, before inflation, by age 100.`
          : `${t.name(o)} pays as much as the lump sum, before inflation, by ${t.when(m)}.`,
      )
    }
  return lines
}
