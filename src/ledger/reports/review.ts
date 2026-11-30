import type { AssertionStatus } from '@/ledger/services/reports/IReportQrySvc.ts'

// The review queue's balance checks [RPT-LED-18]: checks the register disagrees with, and accounts whose latest
// check is old (stale), so their registers haven't been compared with a statement lately.

export interface AssertionProblem {
  kind: 'failed' | 'stale'
  acctId: string
  date: string
  stated: number
  balance: number
}

/** Failed checks (every one that disagrees), then accounts whose latest check is more than `staleDays` before today. */
export function assertionProblems(
  statuses: readonly AssertionStatus[],
  today: string,
  staleDays: number,
): AssertionProblem[] {
  const failed: AssertionProblem[] = statuses
    .filter((s) => s.stated !== s.balance)
    .map((s) => ({ kind: 'failed', acctId: s.acctId, date: s.date, stated: s.stated, balance: s.balance }))
  const latest = new Map<string, AssertionStatus>()
  for (const s of statuses) if ((latest.get(s.acctId)?.date ?? '') < s.date) latest.set(s.acctId, s)
  const cutoff = new Date(`${today}T00:00:00Z`)
  cutoff.setUTCDate(cutoff.getUTCDate() - staleDays)
  const before = cutoff.toISOString().slice(0, 10)
  const stale: AssertionProblem[] = [...latest.values()]
    .filter((s) => s.date < before)
    .map((s) => ({ kind: 'stale', acctId: s.acctId, date: s.date, stated: s.stated, balance: s.balance }))
  return [...failed, ...stale]
}
