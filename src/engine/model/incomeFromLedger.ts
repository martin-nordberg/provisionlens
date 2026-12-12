// Pensions, annuities and other income from income accounts [P15.6, U4, Q8, FR-RET-7, FR-ROLE-5, FR-ROLE-11]: every
// income account in the `pension` or `annuity` role whose attributes give a monthly payment and first payment date is
// a plan annuity, and every `other-taxable-income` or `other-non-taxable-income` account with a yearly amount is an
// income stream (the role gives its tax). A scenario overrides any fact, leaves an account out, or plans income that
// has no account yet. Once payments start, the ledger's last twelve months show what was received. A pension with a
// pending choice [P15.12, Q23] is a pension choice instead of an annuity: the plan runs its first option (or the
// chosen lump sum) and the Console compares them all.
import type {
  AnnuityOverrideT,
  AnnuityT,
  IncomeStreamT,
  PensionChoiceT,
  PensionOptionT,
  PlanAnnuityT,
  PlanScenarioT,
  PlanStreamT,
  StreamOverrideT,
} from '../../schema/model.ts'
import { parseYM } from '../core/dates.ts'
import { centsToDollars, dollarsToCents } from '../money/index.ts'
import type { FactAccount, LedgerFacts } from './ledgerFacts.ts'

type Facts = Pick<LedgerFacts, 'accounts' | 'lastYear'>
type Attrs = Record<string, unknown>
const attrsOf = (a: FactAccount) => (a.roleAttrs ?? {}) as Attrs
const nameOf = (a: FactAccount) => (a.name as string | undefined) ?? (a.id as string)
const num = (v: unknown) => (typeof v === 'number' ? v : undefined)
const ym = (v: unknown) => (typeof v === 'string' ? v.slice(0, 7) : undefined)

/** What the ledger says about a pension or annuity account. */
export type AnnuityFacts = {
  acctId: string
  name: string
  role: 'pension' | 'annuity'
  owner?: 'person1' | 'person2'
  monthly?: number
  start?: string
  colaPercent?: number
  survivorPercent?: number
  qualified?: boolean
  exclusionRatio?: number
  basis?: number
  /**
   * The account that pays for it [FR-RET-11], with its role, how much of it is used and the quote's premium, in
   * dollars.
   */
  fundedBy?: string
  fundedByRole?: string
  amountUsed?: number
  quotePremium?: number
  /** A pending choice among options [P15.12], in dollars. */
  choice?: { options: PensionOptionT[]; chosen?: number }
  /** Received over the twelve months ending the day before the base date, in dollars. */
  received: number
}

function choiceFacts(v: unknown): AnnuityFacts['choice'] {
  if (!v || typeof v !== 'object') return undefined
  const c = v as { options?: unknown[]; chosen?: unknown }
  if (!Array.isArray(c.options)) return undefined
  const options: PensionOptionT[] = []
  for (const o of c.options as Attrs[]) {
    if (o.kind === 'lump-sum' && num(o.amount) !== undefined && ym(o.date))
      options.push({ kind: 'lump-sum', amount: centsToDollars(num(o.amount)!), date: ym(o.date)! })
    else if (o.kind === 'annuity' && num(o.monthly) !== undefined && ym(o.startDate))
      options.push({
        kind: 'annuity',
        monthly: centsToDollars(num(o.monthly)!),
        start: ym(o.startDate)!,
        survivorPercent: num(o.survivorPercent) ?? 0,
        ...(num(o.quotePremium) !== undefined ? { quotePremium: centsToDollars(num(o.quotePremium)!) } : {}),
      })
    else if (o.kind === 'keep') options.push({ kind: 'keep' })
  }
  if (options.length === 0) return undefined
  const chosen = num(c.chosen)
  return { options, ...(chosen !== undefined && chosen < options.length ? { chosen } : {}) }
}

/** An annuity's funding account and amounts [FR-RET-11]; the account must exist. */
function fundingFacts(x: Attrs, facts: Facts): Partial<AnnuityFacts> {
  const funder = typeof x.fundedBy === 'string' ? facts.accounts.find((a) => a.id === x.fundedBy) : undefined
  if (!funder) return {}
  return {
    fundedBy: funder.id as string,
    fundedByRole: funder.role as string,
    ...(num(x.amountUsed) !== undefined ? { amountUsed: centsToDollars(num(x.amountUsed)!) } : {}),
    ...(num(x.quotePremium) !== undefined ? { quotePremium: centsToDollars(num(x.quotePremium)!) } : {}),
  }
}

/**
 * Whether an annuity paid for by an account of `role` is qualified [FR-RET-11]: a deferred annuity's isn't (its basis
 * carries over), a traditional account's is.
 */
export function fundedQualified(role: string | undefined): boolean | undefined {
  if (role === undefined) return undefined
  return role !== 'deferred-annuity'
}

export function annuityFacts(a: FactAccount, facts: Facts): AnnuityFacts | null {
  if (a.acctType !== 'INCOME' || (a.role !== 'pension' && a.role !== 'annuity')) return null
  const x = attrsOf(a)
  const owner = x.owner === 'person1' || x.owner === 'person2' ? x.owner : undefined
  return {
    acctId: a.id as string,
    name: nameOf(a),
    role: a.role,
    ...(owner ? { owner } : {}),
    ...(num(x.monthly) !== undefined ? { monthly: centsToDollars(num(x.monthly)!) } : {}),
    ...(ym(x.startDate) ? { start: ym(x.startDate)! } : {}),
    ...(num(x.cola) !== undefined ? { colaPercent: num(x.cola)! } : {}),
    ...(num(x.survivorPercent) !== undefined ? { survivorPercent: num(x.survivorPercent)! } : {}),
    ...(typeof x.nonQualified === 'boolean' ? { qualified: !x.nonQualified } : {}),
    ...(num(x.exclusionRatio) !== undefined ? { exclusionRatio: num(x.exclusionRatio)! } : {}),
    ...(num(x.basis) !== undefined ? { basis: centsToDollars(num(x.basis)!) } : {}),
    ...(a.role === 'annuity' ? fundingFacts(x, facts) : {}),
    ...(choiceFacts(x.choice) ? { choice: choiceFacts(x.choice)! } : {}),
    received: centsToDollars(facts.lastYear.totals.get(a.id as string) ?? 0),
  }
}

/** What the ledger says about an other-income account. */
export type StreamFacts = {
  acctId: string
  name: string
  tax: 'ordinary' | 'tax_free'
  owner?: 'person1' | 'person2' | 'joint'
  annual?: number
  start?: string
  end?: string
  indexing?: IncomeStreamT['indexing']
  received: number
}

export function streamFacts(a: FactAccount, facts: Facts): StreamFacts | null {
  if (a.acctType !== 'INCOME' || (a.role !== 'other-taxable-income' && a.role !== 'other-non-taxable-income'))
    return null
  const x = attrsOf(a)
  const owner = x.owner === 'person1' || x.owner === 'person2' || x.owner === 'joint' ? x.owner : undefined
  return {
    acctId: a.id as string,
    name: nameOf(a),
    tax: a.role === 'other-taxable-income' ? 'ordinary' : 'tax_free',
    ...(owner ? { owner } : {}),
    ...(num(x.annual) !== undefined ? { annual: centsToDollars(num(x.annual)!) } : {}),
    ...(ym(x.startDate) ? { start: ym(x.startDate)! } : {}),
    ...(ym(x.endDate) ? { end: ym(x.endDate)! } : {}),
    ...(x.indexing !== undefined ? { indexing: x.indexing as IncomeStreamT['indexing'] } : {}),
    received: centsToDollars(facts.lastYear.totals.get(a.id as string) ?? 0),
  }
}

export type PlanAnnuityRow = {
  /** The annuity as the engine sees it; null when left out or missing facts. */
  annuity: AnnuityT | null
  storedIndex: number | null
  ledger?: AnnuityFacts
  overridden: (keyof AnnuityOverrideT)[]
  /** Facts neither the account nor the scenario gives: it's left out until they're entered. */
  missing: ('monthly' | 'start')[]
  included: boolean
  entry?: PlanAnnuityT
  /** A pension with a pending choice [P15.12]: in the plan as a choice, not an annuity; null when left out. */
  choice?: PensionChoiceT | null
  /** A linked annuity whose choice is to keep the account [FR-RET-12]: no annuity, and nothing missing. */
  kept?: boolean
}

export type PlanStreamRow = {
  stream: IncomeStreamT | null
  storedIndex: number | null
  ledger?: StreamFacts
  overridden: (keyof StreamOverrideT)[]
  missing: ('annual' | 'start')[]
  included: boolean
  entry?: PlanStreamT
}

const keysOf = <T extends object>(o: T | undefined) =>
  (Object.keys(o ?? {}) as (keyof T)[]).filter((k) => o?.[k] !== undefined)

function annuityRow(entry: PlanAnnuityT | undefined, i: number | null, l: AnnuityFacts): PlanAnnuityRow {
  const o = entry?.override ?? {}
  // A choice still to make, or a chosen lump sum still to be paid: the options, with the scenario's owner and COLA.
  const c = l.choice
  // Keep the account chosen [FR-RET-12]: no annuity; the account stays invested.
  if (c && c.chosen !== undefined && c.options[c.chosen]!.kind === 'keep')
    return {
      annuity: null,
      kept: true,
      storedIndex: i,
      ledger: l,
      overridden: keysOf(entry?.override),
      missing: [],
      included: entry?.included !== false,
      ...(entry ? { entry } : {}),
    }
  if (c && (c.chosen === undefined || c.options[c.chosen]!.kind === 'lump-sum')) {
    const included = entry?.included !== false
    return {
      annuity: null,
      choice: included
        ? {
            label: entry?.label ?? l.name,
            owner: o.owner ?? l.owner ?? 'person1',
            colaPercent: o.colaPercent ?? l.colaPercent ?? 0,
            options: c.options,
            picked: c.chosen ?? 0,
            decided: c.chosen !== undefined,
            ledgerAcctId: l.acctId,
            // An annuity's choice annuitizes its funding account [FR-RET-12].
            ...((o.fundedBy ?? l.fundedBy) !== undefined ? { fundedBy: (o.fundedBy ?? l.fundedBy)! } : {}),
            ...((o.amountUsed ?? l.amountUsed) !== undefined ? { amountUsed: (o.amountUsed ?? l.amountUsed)! } : {}),
            ...((o.exclusionRatio ?? l.exclusionRatio) !== undefined
              ? { exclusionRatio: (o.exclusionRatio ?? l.exclusionRatio)! }
              : {}),
          }
        : null,
      storedIndex: i,
      ledger: l,
      overridden: keysOf(entry?.override),
      missing: [],
      included,
      ...(entry ? { entry } : {}),
    }
  }
  const monthly = o.monthly ?? l.monthly
  const start = o.start ?? l.start
  // A linked annuity's tax follows its funding account; the basis is carried over from it when payments start.
  const fundedBy = o.fundedBy ?? l.fundedBy
  const funderRole = o.fundedBy === undefined ? l.fundedByRole : undefined
  const linkQualified = fundedBy === undefined ? undefined : (fundedQualified(funderRole) ?? o.qualified)
  const amountUsed = o.amountUsed ?? l.amountUsed
  const quotePremium = o.quotePremium ?? l.quotePremium
  const basis = fundedBy === undefined ? (o.basis ?? l.basis) : undefined
  const missing = [monthly === undefined ? 'monthly' : null, start === undefined ? 'start' : null].filter(
    Boolean,
  ) as PlanAnnuityRow['missing']
  const included = entry?.included !== false
  return {
    annuity:
      included && missing.length === 0
        ? {
            label: entry?.label ?? l.name,
            owner: o.owner ?? l.owner ?? 'person1',
            monthly: monthly!,
            start: start!,
            colaPercent: o.colaPercent ?? l.colaPercent ?? 0,
            survivorPercent: o.survivorPercent ?? l.survivorPercent ?? 0,
            qualified: linkQualified ?? o.qualified ?? l.qualified ?? true,
            exclusionRatio: o.exclusionRatio ?? l.exclusionRatio ?? 0,
            ...(basis !== undefined ? { basis } : {}),
            ...(fundedBy !== undefined ? { fundedBy } : {}),
            ...(fundedBy !== undefined && amountUsed !== undefined ? { amountUsed } : {}),
            ...(fundedBy !== undefined && quotePremium !== undefined ? { quotePremium } : {}),
            included: true,
          }
        : null,
    storedIndex: i,
    ledger: l,
    overridden: keysOf(entry?.override),
    missing,
    included,
    ...(entry ? { entry } : {}),
  }
}

function plannedAnnuity(e: PlanAnnuityT): AnnuityT {
  return {
    label: e.label!,
    owner: e.owner!,
    monthly: e.monthly!,
    start: e.start!,
    colaPercent: e.colaPercent ?? 0,
    survivorPercent: e.survivorPercent ?? 0,
    qualified: e.qualified ?? true,
    exclusionRatio: e.exclusionRatio ?? 0,
    ...(e.basis !== undefined ? { basis: e.basis } : {}),
    ...(e.fundedBy !== undefined ? { fundedBy: e.fundedBy } : {}),
    ...(e.amountUsed !== undefined ? { amountUsed: e.amountUsed } : {}),
    ...(e.quotePremium !== undefined ? { quotePremium: e.quotePremium } : {}),
    included: e.included !== false,
  }
}

/**
 * The scenario's annuities with their sources: its entries (linked ones dropped when the account is gone), then
 * pension and annuity accounts it doesn't mention, unless it takes only the accounts it links.
 */
export function planAnnuityRows(s: Pick<PlanScenarioT, 'income' | 'ledgerAccounts'>, facts: Facts): PlanAnnuityRow[] {
  const ledger = new Map<string, AnnuityFacts>()
  for (const a of facts.accounts) {
    const f = annuityFacts(a, facts)
    if (f) ledger.set(f.acctId, f)
  }
  const out: PlanAnnuityRow[] = []
  const linked = new Set<string>()
  s.income.annuities.forEach((e, i) => {
    if (!e.ledgerAcctId) {
      const annuity = plannedAnnuity(e)
      out.push({
        annuity: annuity.included ? annuity : null,
        storedIndex: i,
        overridden: [],
        missing: [],
        included: annuity.included,
        entry: e,
      })
      return
    }
    const l = ledger.get(e.ledgerAcctId)
    if (!l) return
    linked.add(l.acctId)
    out.push(annuityRow(e, i, l))
  })
  if (s.ledgerAccounts !== 'linked')
    for (const l of ledger.values()) if (!linked.has(l.acctId)) out.push(annuityRow(undefined, null, l))
  return out
}

function streamRow(entry: PlanStreamT | undefined, i: number | null, l: StreamFacts): PlanStreamRow {
  const o = entry?.override ?? {}
  const annual = o.annual ?? l.annual
  const start = o.start ?? l.start
  const missing = [annual === undefined ? 'annual' : null, start === undefined ? 'start' : null].filter(
    Boolean,
  ) as PlanStreamRow['missing']
  const included = entry?.included !== false
  const end = o.end ?? l.end
  return {
    stream:
      included && missing.length === 0
        ? {
            label: entry?.label ?? l.name,
            owner: o.owner ?? l.owner ?? 'joint',
            annual: annual!,
            start: start!,
            ...(end ? { end } : {}),
            indexing: o.indexing ?? l.indexing ?? 'inflation',
            tax: l.tax,
            included: true,
          }
        : null,
    storedIndex: i,
    ledger: l,
    overridden: keysOf(entry?.override),
    missing,
    included,
    ...(entry ? { entry } : {}),
  }
}

/**
 * The scenario's income streams with their sources: its entries, then other-income accounts with a yearly amount
 * that it doesn't mention (one-off income, without an amount, isn't a stream).
 */
export function planStreamRows(s: Pick<PlanScenarioT, 'income' | 'ledgerAccounts'>, facts: Facts): PlanStreamRow[] {
  const ledger = new Map<string, StreamFacts>()
  for (const a of facts.accounts) {
    const f = streamFacts(a, facts)
    if (f) ledger.set(f.acctId, f)
  }
  const out: PlanStreamRow[] = []
  const linked = new Set<string>()
  s.income.streams.forEach((e, i) => {
    if (!e.ledgerAcctId) {
      const included = e.included !== false
      out.push({
        stream: included
          ? {
              label: e.label!,
              owner: e.owner ?? 'joint',
              annual: e.annual!,
              start: e.start!,
              ...(e.end ? { end: e.end } : {}),
              indexing: e.indexing ?? 'inflation',
              tax: e.tax ?? 'ordinary',
              included: true,
            }
          : null,
        storedIndex: i,
        overridden: [],
        missing: [],
        included,
        entry: e,
      })
      return
    }
    const l = ledger.get(e.ledgerAcctId)
    if (!l) return
    linked.add(l.acctId)
    out.push(streamRow(e, i, l))
  })
  if (s.ledgerAccounts !== 'linked')
    for (const l of ledger.values())
      if (!linked.has(l.acctId) && l.annual !== undefined) out.push(streamRow(undefined, null, l))
  return out
}

/** The scenario's income as the engine sees it. */
export function assembleIncome(
  s: Pick<PlanScenarioT, 'income' | 'ledgerAccounts'>,
  facts: Facts,
): { annuities: AnnuityT[]; streams: IncomeStreamT[]; choices: PensionChoiceT[] } {
  const rows = planAnnuityRows(s, facts)
  return {
    annuities: rows.flatMap((r) => (r.annuity ? [r.annuity] : [])),
    streams: planStreamRows(s, facts).flatMap((r) => (r.stream ? [r.stream] : [])),
    choices: rows.flatMap((r) => (r.choice ? [r.choice] : [])),
  }
}

/**
 * What the plan expects an annuity to pay over the twelve months from `from` (YYYY-MM-DD or YYYY-MM), the period of
 * `LedgerFacts.lastYear`, for "received $X; the plan expects $Y". Nobody dies within it.
 */
export function annuityExpected(a: Pick<AnnuityT, 'monthly' | 'start' | 'colaPercent'>, from: string): number {
  const start = parseYM(a.start)
  const first = parseYM(from.slice(0, 7))
  let total = 0
  for (let m = first; m < first + 12; m++)
    if (m >= start) total += a.monthly * (1 + a.colaPercent) ** Math.floor((m - start) / 12)
  return Math.round(total * 100) / 100
}

/**
 * The account attributes for a linked annuity's overrides (see the pension and annuity roles), for Save to the account.
 */
export function annuityAttrs(o: AnnuityOverrideT): Record<string, unknown> {
  return {
    ...(o.owner !== undefined ? { owner: o.owner } : {}),
    ...(o.monthly !== undefined ? { monthly: dollarsToCents(o.monthly) } : {}),
    ...(o.start !== undefined ? { startDate: `${o.start}-01` } : {}),
    ...(o.colaPercent !== undefined ? { cola: o.colaPercent } : {}),
    ...(o.survivorPercent !== undefined ? { survivorPercent: o.survivorPercent } : {}),
    ...(o.qualified !== undefined ? { nonQualified: !o.qualified } : {}),
    ...(o.exclusionRatio !== undefined ? { exclusionRatio: o.exclusionRatio } : {}),
    ...(o.basis !== undefined ? { basis: dollarsToCents(o.basis) } : {}),
    ...(o.fundedBy !== undefined ? { fundedBy: o.fundedBy } : {}),
    ...(o.amountUsed !== undefined ? { amountUsed: dollarsToCents(o.amountUsed) } : {}),
    ...(o.quotePremium !== undefined ? { quotePremium: dollarsToCents(o.quotePremium) } : {}),
  }
}

/** The account attributes for a linked stream's overrides (see the other-income roles). */
export function streamAttrs(o: StreamOverrideT): Record<string, unknown> {
  return {
    ...(o.owner !== undefined ? { owner: o.owner } : {}),
    ...(o.annual !== undefined ? { annual: dollarsToCents(o.annual) } : {}),
    ...(o.start !== undefined ? { startDate: `${o.start}-01` } : {}),
    ...(o.end !== undefined ? { endDate: `${o.end}-01` } : {}),
    ...(o.indexing !== undefined ? { indexing: o.indexing } : {}),
  }
}
