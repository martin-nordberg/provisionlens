// Joint claiming search [FR-RET-2, NFR-SIM-4, D: OQ-RET-1]: with two adults' claims searched, every pair of quarterly
// claiming months is run once on the deterministic path, and the best few go to Monte Carlo. Pairs that run out of
// savings rank after those that don't; then by real after-tax terminal wealth. The pair at both full retirement ages
// is always kept, as the reference.
import type { Prepared } from '../model/prepare.ts'
import { runDeterministic } from '../sim/deterministic.ts'
import { type ClaimKey, encodePair } from './claims.ts'

export const JOINT_SHORT_LIST = 20

export function jointPrefilter(prep: Prepared, top = JOINT_SHORT_LIST): ClaimKey[] {
  const scored = prep.pairCandidates.map((key) => {
    const s = runDeterministic(prep, key, false).summary
    return { key, ok: s.depletedYear === null, terminal: s.terminalRealAfterTax }
  })
  scored.sort((a, b) => Number(b.ok) - Number(a.ok) || b.terminal - a.terminal)
  const keep = new Set(scored.slice(0, top).map((x) => x.key))
  const fra = encodePair(prep.people[0].age.fraMonth, prep.people[1].age.fraMonth)
  if (prep.pairCandidates.includes(fra)) keep.add(fra)
  return [...keep].sort((a, b) => a - b)
}
