// Pay and saving from paycheck templates [P15.7, U3, Q6, Q18, Q22, FR-BLD-1, FR-BLD-2, FR-LED-10]: an adult's salary
// is the gross pay on their wages accounts' templates times paychecks a year (the template's frequency, or the
// budget's line for the job); saving from pay is the templates' lines to retirement and HSA accounts, as a share of
// gross (the account's contribution rate when it has one), so it grows with pay; the engine caps it at the year's
// IRS limits. The Roth share comes from the account's role. The employer's lines are only a check on the entered
// match: the formula isn't on the stub. Templates are today's pay; Work's dated changes are the future.
import { PAYCHECKS_PER_YEAR, type Paycheck, type PayFrequency } from '../../ledger/paychecks/paycheck.ts'
import { type RoleId, roleCatalog } from '../../ledger/roles/catalog.ts'
import type { PlanContributionT, PlanScenarioT, PlanWorkContributionT, WorkT } from '../../schema/model.ts'
import { employerMatch, type MatchTierInput } from '../building/contributions.ts'
import { centsToDollars } from '../money/index.ts'
import type { LedgerFacts } from './ledgerFacts.ts'

type Facts = Pick<LedgerFacts, 'accounts' | 'budget'>
type Who = 'person1' | 'person2'

export type JobFacts = {
  acctId: string
  name: string
  /** Gross pay per paycheck, dollars. */
  gross: number
  frequency?: PayFrequency
  /** The frequency came from the budget's line, not the template. */
  frequencyFromBudget: boolean
}

export type ContributionFacts = {
  acctId: string
  name: string
  /** Share of the adult's salary, from the template's lines (or the account's contribution rate). */
  percent: number
  /** 1 for a Roth account's role, else 0. */
  rothShare: number
  /** The employer's lines into this account, a year (dollars); 0 without a frequency. */
  employerYearly: number
}

export type PayFacts = {
  person: Who
  jobs: JobFacts[]
  /** Gross a year over the jobs with templates; undefined when a job's frequency is unknown. */
  salary?: number
  contributions: ContributionFacts[]
}

const FREQ_FROM_PATTERN = (p: unknown): PayFrequency | undefined => {
  const pat = p as { kind?: string; frequency?: { unit?: string; every?: number } } | undefined
  if (pat?.kind !== 'recurring' || !pat.frequency) return undefined
  const f = pat.frequency
  if (f.unit === 'week') return f.every === 1 ? 'weekly' : f.every === 2 ? 'biweekly' : undefined
  if (f.unit === 'semimonth') return 'semimonthly'
  if (f.unit === 'month' && f.every === 1) return 'monthly'
  return undefined
}

const SAVES = new Set(['traditional', 'roth', 'hsa'])

/** Each adult's pay from their paycheck templates; an adult with no template has none (pay is entered, as before). */
export function payFacts(facts: Facts): Record<Who, PayFacts | null> {
  const byId = new Map(facts.accounts.map((a) => [a.id as string, a]))
  const out: Record<Who, PayFacts | null> = { person1: null, person2: null }
  for (const person of ['person1', 'person2'] as const) {
    const wages = facts.accounts.filter((a) => {
      const x = (a.roleAttrs ?? {}) as Record<string, unknown>
      return a.role === 'wages' && x.paycheck && (x.owner ?? 'person1') === person
    })
    if (wages.length === 0) continue
    const jobs: (JobFacts & { template: Paycheck })[] = wages.map((a) => {
      const template = (a.roleAttrs as { paycheck: Paycheck }).paycheck
      const line = facts.budget?.year1.lines.find((l) => l.acctId === a.id)
      const fromBudget = template.frequency ? undefined : FREQ_FROM_PATTERN(line?.pattern)
      const frequency = template.frequency ?? fromBudget
      return {
        acctId: a.id as string,
        name: (a.name as string | undefined) ?? (a.id as string),
        gross: centsToDollars(template.gross),
        ...(frequency ? { frequency } : {}),
        frequencyFromBudget: fromBudget !== undefined,
        template,
      }
    })
    const known = jobs.every((j) => j.frequency)
    const yearly = (j: (typeof jobs)[number]) => j.gross * PAYCHECKS_PER_YEAR[j.frequency!]
    const salary = known ? Math.round(jobs.reduce((t, j) => t + yearly(j), 0) * 100) / 100 : undefined
    // Saving into each account, as a share of the adult's salary.
    const lines = new Map<string, { job: (typeof jobs)[number]; amount: number }[]>()
    for (const j of jobs)
      for (const d of j.template.deductions) {
        const acct = byId.get(d.acctId)
        const role = acct ? roleCatalog[acct.role as RoleId] : undefined
        if (acct?.acctType !== 'ASSET' || !role || !SAVES.has(role.engine.accountType ?? '')) continue
        lines.set(d.acctId, [...(lines.get(d.acctId) ?? []), { job: j, amount: d.amount }])
      }
    const contributions: ContributionFacts[] = []
    for (const [acctId, ls] of lines) {
      const acct = byId.get(acctId)!
      const x = (acct.roleAttrs ?? {}) as Record<string, unknown>
      const rate = typeof x.contributionRate === 'number' ? x.contributionRate : undefined
      // One job: the rate, or the line's share of that paycheck. Several: weighted by each job's yearly pay.
      let percent: number
      if (jobs.length === 1) percent = rate ?? ls.reduce((t, l) => t + l.amount, 0) / ls[0]!.job.template.gross
      else if (known && salary) {
        const saved = ls.reduce((t, l) => t + (rate ?? l.amount / l.job.template.gross) * yearly(l.job), 0)
        percent = saved / salary
      } else continue
      const employerYearly = jobs.reduce(
        (t, j) =>
          t +
          (j.frequency
            ? j.template.employer
                .filter((e) => e.planAcctId === acctId)
                .reduce((s, e) => s + centsToDollars(e.amount) * PAYCHECKS_PER_YEAR[j.frequency!], 0)
            : 0),
        0,
      )
      const role = roleCatalog[acct.role as RoleId]
      contributions.push({
        acctId,
        name: (acct.name as string | undefined) ?? acctId,
        percent,
        rothShare: role.engine.accountType === 'roth' ? 1 : 0,
        employerYearly: Math.round(employerYearly * 100) / 100,
      })
    }
    out[person] = {
      person,
      jobs: jobs.map(({ template: _, ...j }) => j),
      ...(salary !== undefined ? { salary } : {}),
      contributions,
    }
  }
  return out
}

/** What the entered match and employer contribution give on a salary, for the check against the paycheck. */
export function matchYearly(salary: number, percent: number, match: readonly MatchTierInput[], nonElective: number) {
  return Math.round((employerMatch(percent * salary, salary, match) + nonElective * salary) * 100) / 100
}

export type PlanContributionRow = {
  /** The contribution as the engine sees it; null when left out or when the paychecks no longer show it. */
  contribution: PlanContributionT | null
  storedIndex: number | null
  ledger?: ContributionFacts
  /** The account the line goes to, for a linked entry whose template line is gone. */
  ledgerAcctId?: string
  overridden: ('percent' | 'amount' | 'rothShare')[]
  included: boolean
  entry?: PlanWorkContributionT
}

export type PlanWorkView = {
  person: Who
  pay: PayFacts | null
  /** The salary the plan uses. */
  salary: number
  /** The scenario's salary replaces the paychecks'. */
  salaryOverridden: boolean
  contributions: PlanContributionRow[]
}

const OVERRIDES = ['percent', 'amount', 'rothShare'] as const

function linkedRow(
  entry: PlanWorkContributionT | undefined,
  i: number | null,
  acctId: string,
  l: ContributionFacts | undefined,
): PlanContributionRow {
  const included = entry?.included !== false
  const overridden = OVERRIDES.filter((k) => entry?.[k] !== undefined)
  // As in the engine, a share of pay wins over a yearly amount; an amount override replaces the paycheck's share.
  const percent = entry?.percent ?? (entry?.amount !== undefined ? undefined : l?.percent)
  const amount = percent === undefined ? entry?.amount : undefined
  const live = included && (amount !== undefined || percent !== undefined)
  return {
    contribution: live
      ? {
          account: acctId,
          ...(percent !== undefined ? { percent } : {}),
          ...(amount !== undefined ? { amount } : {}),
          rothShare: entry?.rothShare ?? l?.rothShare ?? 0,
          match: entry?.match ?? [],
          nonElective: entry?.nonElective ?? 0,
        }
      : null,
    storedIndex: i,
    ...(l ? { ledger: l } : {}),
    ledgerAcctId: acctId,
    overridden,
    included,
    ...(entry ? { entry } : {}),
  }
}

/**
 * An adult's work with its sources: the salary (the paychecks' unless the scenario sets one), then saving from pay:
 * the scenario's entries (linked ones from their template lines), then template lines it doesn't mention, unless it
 * takes only the accounts it links.
 */
export function planWorkView(
  s: Pick<PlanScenarioT, 'work' | 'ledgerAccounts'>,
  pays: Record<Who, PayFacts | null>,
  person: Who,
): PlanWorkView {
  const w = s.work[person]
  const pay = pays[person]
  const lines = new Map((pay?.contributions ?? []).map((c) => [c.acctId, c]))
  const rows: PlanContributionRow[] = []
  const linked = new Set<string>()
  w.contributions.forEach((e, i) => {
    if (!e.ledgerAcctId) {
      const included = e.included !== false
      rows.push({
        contribution: included
          ? {
              account: e.account!,
              ...(e.percent !== undefined ? { percent: e.percent } : {}),
              ...(e.amount !== undefined ? { amount: e.amount } : {}),
              rothShare: e.rothShare ?? 0,
              match: e.match,
              nonElective: e.nonElective,
            }
          : null,
        storedIndex: i,
        overridden: [],
        included,
        entry: e,
      })
      return
    }
    linked.add(e.ledgerAcctId)
    rows.push(linkedRow(e, i, e.ledgerAcctId, lines.get(e.ledgerAcctId)))
  })
  if (s.ledgerAccounts !== 'linked')
    for (const l of lines.values()) if (!linked.has(l.acctId)) rows.push(linkedRow(undefined, null, l.acctId, l))
  return {
    person,
    pay,
    salary: w.salary ?? pay?.salary ?? 0,
    salaryOverridden: w.salary !== undefined && pay?.salary !== undefined,
    contributions: rows,
  }
}

/** The scenario's work as the engine sees it: today's shape, with salary and saving resolved. */
export function assembleWork(s: Pick<PlanScenarioT, 'work' | 'ledgerAccounts'>, facts: Facts): Record<Who, WorkT> {
  const pays = payFacts(facts)
  const one = (person: Who): WorkT => {
    const { contributions: _, salary: __, ...rest } = s.work[person]
    const view = planWorkView(s, pays, person)
    return {
      ...rest,
      salary: view.salary,
      contributions: view.contributions.flatMap((r) => (r.contribution ? [r.contribution] : [])),
    }
  }
  return { person1: one('person1'), person2: one('person2') }
}
