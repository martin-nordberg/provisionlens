import { employerMatch, fullMatchShare } from './contributions.ts'
import type { Destination, WaterfallStep } from './waterfall.ts'
import type { SavingRoom } from './yearSaving.ts'

// The waterfall's destinations for one working year [FR-BLD-4]: how much each step can take, and where.

export interface DestinationInput {
  room: SavingRoom | null
  wages: readonly [number, number]
  /** The retirement savings target, a share of pay. */
  target: number
  emergency: { account: number; balance: number; monthly: number; months: number } | null
  /** The balance of debts above the rate threshold. */
  highRateDebt: number
  /** The mortgage balance that extra principal can pay down (null when there's none, or it runs on its own schedule). */
  mortgage: number | null
  taxableAccount: number | null
  /** Saving toward goals' reserves, at their steps, in funding order [FR-GOAL-38]. */
  goals?: readonly {
    step: 'pledges' | 'must-have-goals' | 'nice-to-have-goals'
    goal: number
    account: number
    room: number
  }[]
}

export function waterfallDestinations(i: DestinationInput): Partial<Record<WaterfallStep, Destination[]>> {
  const steps: Partial<Record<WaterfallStep, Destination[]>> = {}
  const deferralLeft: [number, number] = i.room ? [i.room.deferral[0], i.room.deferral[1]] : [0, 0]
  const extraOwn: [number, number] = [0, 0]
  const plan = (
    account: number,
    rothAccount: number,
    rothShare: number,
    person: 0 | 1,
    amount: number,
    matchRate = 0,
  ) => {
    const out: Destination[] = []
    if (amount * (1 - rothShare) > 0) {
      out.push({
        target: account,
        room: amount * (1 - rothShare),
        deductibleFor: person,
        matchRate,
        employerTarget: account,
      })
    }
    if (amount * rothShare > 0)
      out.push({ target: rothAccount, room: amount * rothShare, matchRate, employerTarget: account })
    return out
  }
  // 1. The employer match: defer enough to earn all of it.
  steps.match = []
  for (const pr of i.room?.plans ?? []) {
    if (pr.match.length === 0) continue
    const extra = Math.max(0, Math.min(fullMatchShare(pr.match) * pr.pay - pr.deferral, deferralLeft[pr.person]))
    if (extra <= 0) continue
    const matchRate =
      (employerMatch(pr.deferral + extra, pr.pay, pr.match) - employerMatch(pr.deferral, pr.pay, pr.match)) / extra
    deferralLeft[pr.person] -= extra
    extraOwn[pr.person] += extra
    steps.match.push(...plan(pr.account, pr.rothAccount, pr.rothShare, pr.person, extra, matchRate))
  }
  // 3 and 5. The emergency fund: one month, then all of it.
  if (i.emergency) {
    const e = i.emergency
    steps['emergency-month'] = [{ target: e.account, room: Math.max(0, e.monthly - e.balance) }]
    steps['emergency-full'] = [
      { target: e.account, room: Math.max(0, e.monthly * e.months - Math.max(e.balance, e.monthly)) },
    ]
  }
  // 4. Debt above the rate threshold.
  if (i.highRateDebt > 0) steps['high-rate-debt'] = [{ target: 'debts', room: i.highRateDebt }]
  // 6. The HSA.
  steps.hsa = (i.room?.hsas ?? []).map((h) => ({ target: h.account, room: h.room, deductibleFor: h.person }))
  // 7. Retirement savings up to the target share of pay: more deferral, then IRAs.
  steps.retirement = []
  for (const p of [0, 1] as const) {
    let need = Math.max(0, i.target * i.wages[p] - (i.room?.own[p] ?? 0) - extraOwn[p])
    for (const pr of (i.room?.plans ?? []).filter((x) => x.person === p)) {
      const amt = Math.min(need, deferralLeft[p])
      if (amt <= 0) break
      deferralLeft[p] -= amt
      need -= amt
      steps.retirement.push(...plan(pr.account, pr.rothAccount, pr.rothShare, p, amt))
    }
    // One IRA limit across the person's IRAs.
    let iraLeft = Math.max(0, ...(i.room?.iras ?? []).filter((x) => x.person === p).map((x) => x.room))
    for (const ira of (i.room?.iras ?? []).filter((x) => x.person === p)) {
      const amt = Math.min(need, ira.room, iraLeft)
      if (amt <= 0) break
      need -= amt
      iraLeft -= amt
      steps.retirement.push({
        target: ira.account,
        room: amt,
        ...(ira.kind === 'traditional' ? { deductibleFor: p } : {}),
      })
    }
  }
  // 2, 8 and 9. Giving pledges, then must-have and nice-to-have goals, each in funding order.
  for (const g of i.goals ?? []) {
    const list = steps[g.step] ?? []
    list.push({ target: g.account, room: g.room, goal: g.goal })
    steps[g.step] = list
  }
  // 10. Extra mortgage principal.
  if (i.mortgage && i.mortgage > 0) steps['extra-mortgage'] = [{ target: 'mortgage', room: i.mortgage }]
  // 11. Taxable investing takes the rest.
  if (i.taxableAccount !== null) steps.taxable = [{ target: i.taxableAccount, room: Number.POSITIVE_INFINITY }]
  return steps
}
