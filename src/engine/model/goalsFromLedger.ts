// Goals and the budget [P15.8, U6 in docs/unification.md, FR-BUD-24, FR-BUD-20, FR-GOAL-1]: what the ledger says about
// each goal, and the goals as the engine sees them.
// - A goal's funding accounts are its stored accounts' ledger accounts (or ledger accounts it names directly).
// - The year-1 budget's lines into those accounts are its saving "from the budget" (contribution plan 'budget'), as a
//   yearly amount; an account that funds several such goals splits its lines evenly among them [D: OQ-BUD-17].
// - An earmark (sinking fund) linked to a goal is that goal's: its year-1 line is the goal's saving too, not spending,
//   and its balance today is the goal's starting point, held in the goal's funding account.
// - This year's actual saving: the funding accounts' balance change since January 1, plus the earmark's set-aside.
// Amounts are cents until `assembleGoals` turns them into dollars (NFR-ARCH-12).
import type { GoalT, PlanScenarioT } from '../../schema/model.ts'
import { centsToDollars } from '../money/index.ts'
import type { LedgerFacts } from './ledgerFacts.ts'

/** A budget line feeding a goal, with its year-1 total (cents) before any split. */
export interface GoalBudgetLine {
  lineId: string
  acctId: string
  description: string
  cents: number
  /** The goals (saving from the budget) that split this line; 1 when it's this goal's alone. */
  sharedBy: number
  earmark: boolean
}

export interface GoalLedgerView {
  goalId: string
  /** The ledger accounts behind the goal's funding accounts. */
  fundingAccts: string[]
  /** The year-1 budget's year, or null without a budget. */
  budgetYear: number | null
  /** The budget's lines into the funding accounts and the earmark's line. */
  lines: GoalBudgetLine[]
  /** This goal's share of those lines for year 1, in cents (what 'budget' saves); null without a budget. */
  budgetYearly: number | null
  /** The linked earmark's account and balance at `asOf` (cents); the balance is null without this year's facts. */
  earmark: { acctId: string; balance: number | null } | null
  /** Saved this year through `asOf` (cents): the funding accounts' balance change and the earmark's set-aside. */
  savedThisYear: number | null
  thisYear: { from: string; to: string } | null
}

type Scenario = Pick<PlanScenarioT, 'accounts' | 'goals'>

/** The ledger accounts a goal's funding refers to: stored accounts' links, or ledger accounts by id. */
export function fundingLedgerIds(g: Pick<GoalT, 'funding'>, s: Pick<PlanScenarioT, 'accounts'>, facts: LedgerFacts) {
  const ledger = new Set(facts.accounts.map((a) => a.id as string))
  const out: string[] = []
  for (const ref of g.funding) {
    const entry = s.accounts.find((a) => a.id === ref || a.label === ref)
    const id = entry ? entry.ledgerAcctId : ledger.has(ref) ? ref : undefined
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

const savesFromBudget = (g: GoalT) => g.included && g.contribution.plan === 'budget'

/** What the ledger says about each goal, by goal id. */
export function goalLedgerViews(s: Scenario, facts: LedgerFacts): Map<string, GoalLedgerView> {
  const funding = new Map(s.goals.map((g) => [g.id, fundingLedgerIds(g, s, facts)]))
  // How many goals saving from the budget share each account's lines, and each earmark.
  const sharing = new Map<string, number>()
  for (const g of s.goals.filter(savesFromBudget)) {
    for (const a of funding.get(g.id) ?? []) sharing.set(`a:${a}`, (sharing.get(`a:${a}`) ?? 0) + 1)
    if (g.earmark) sharing.set(`e:${g.earmark}`, (sharing.get(`e:${g.earmark}`) ?? 0) + 1)
  }
  const b = facts.budget?.year1 ?? null
  const types = facts.budget?.types
  const out = new Map<string, GoalLedgerView>()
  for (const g of s.goals) {
    const accts = funding.get(g.id) ?? []
    const lines: GoalBudgetLine[] = []
    if (b) {
      const totals = new Map<string, { acctId: string; cents: number; earmark: boolean }>()
      for (const o of b.occurrences) {
        if (!o.acctId || o.part === 'interest') continue
        const line = b.lines.find((l) => l.id === o.lineId)
        const intoFunding = accts.includes(o.acctId) && types?.get(o.acctId) === 'ASSET'
        const isEarmark = g.earmark !== undefined && o.acctId === g.earmark && line?.earmark === true
        if (!intoFunding && !isEarmark) continue
        const t = totals.get(o.lineId) ?? { acctId: o.acctId, cents: 0, earmark: isEarmark }
        t.cents += o.amount
        totals.set(o.lineId, t)
      }
      for (const [lineId, t] of totals) {
        const line = b.lines.find((l) => l.id === lineId)
        const key = t.earmark ? `e:${t.acctId}` : `a:${t.acctId}`
        lines.push({
          lineId,
          acctId: t.acctId,
          description: line?.description ?? '',
          cents: t.cents,
          sharedBy: savesFromBudget(g) ? (sharing.get(key) ?? 1) : (sharing.get(key) ?? 0) + 1,
          earmark: t.earmark,
        })
      }
    }
    const budgetYearly = b ? Math.round(lines.reduce((sum, l) => sum + l.cents / Math.max(1, l.sharedBy), 0)) : null
    const earmarkBalance = g.earmark ? (facts.earmarks ? (facts.earmarks.get(g.earmark) ?? 0) : null) : null
    const ytd = facts.yearToDate
    const savedThisYear = ytd
      ? accts.reduce((sum, a) => sum + (ytd.totals.get(a) ?? 0), 0) + Math.max(0, earmarkBalance ?? 0)
      : null
    out.set(g.id, {
      goalId: g.id,
      fundingAccts: accts,
      budgetYear: b?.year ?? null,
      lines,
      budgetYearly,
      earmark: g.earmark ? { acctId: g.earmark, balance: earmarkBalance } : null,
      savedThisYear,
      thisYear: ytd ? { from: ytd.from, to: ytd.to } : null,
    })
  }
  return out
}

/**
 * The goals the engine runs: saving from the budget becomes a fixed yearly amount (today's dollars), and a goal with
 * an earmark starts with the earmark's balance at most.
 */
export function assembleGoals(s: Scenario, facts: LedgerFacts): GoalT[] {
  const needsViews = s.goals.some((g) => g.contribution.plan === 'budget' || g.earmark)
  const views = needsViews ? goalLedgerViews(s, facts) : null
  return s.goals.map((g) => {
    const v = views?.get(g.id)
    if (!v) return g
    let out: GoalT = g
    if (g.contribution.plan === 'budget')
      out = {
        ...out,
        contribution: {
          plan: 'fixed',
          amount: centsToDollars(Math.max(0, v.budgetYearly ?? 0)),
          period: 'year',
        },
      }
    if (g.earmark) out = { ...out, setAside: centsToDollars(Math.max(0, v.earmark?.balance ?? 0)) }
    return out
  })
}

/** The scenario's included goals and the earmarks they own, for leaving their budget lines out of spending. */
export function goalLinks(s: Pick<PlanScenarioT, 'goals'>): { goalIds: Set<string>; earmarks: Set<string> } {
  const inc = s.goals.filter((g) => g.included)
  return {
    goalIds: new Set(inc.map((g) => g.id)),
    earmarks: new Set(inc.flatMap((g) => (g.earmark ? [g.earmark] : []))),
  }
}
