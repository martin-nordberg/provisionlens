// Claim keys [FR-RET-2, FR-RET-3]. The engine searches one number per candidate. With one adult's claim searched it is
// that adult's claiming month (a YM), so single-claimant results are what they always were. With two adults' claims
// searched, it encodes both months: Person 1's × 100,000 + Person 2's.
import { formatAge, formatYM, type YM } from '../core/dates.ts'
import type { Prepared } from '../model/prepare.ts'

export type ClaimKey = number

const PAIR = 100_000

export function encodePair(person1: YM, person2: YM): ClaimKey {
  return person1 * PAIR + person2
}

export function isPair(key: ClaimKey): boolean {
  return key >= PAIR * 1000
}

/** Each person's claiming month for a candidate: searched, claimed already, or planned (FRA unless set). */
export function claimsOf(prep: Prepared, key: ClaimKey): [YM, YM] {
  const searched: Partial<Record<0 | 1, YM>> = {}
  if (isPair(key)) {
    searched[0] = Math.floor(key / PAIR)
    searched[1] = key % PAIR
  } else if (prep.claimants.length > 0) searched[prep.claimants[0]!] = key
  return [0, 1].map((i) => {
    const ss = prep.people[i as 0 | 1].ss
    if (ss.kind === 'claiming') return ss.claimed
    return searched[i as 0 | 1] ?? ss.plannedClaim
  }) as [YM, YM]
}

/** The month the first searched person claims (for curves and Roth conversions "until the claim"). */
export function leadClaim(prep: Prepared, key: ClaimKey): YM {
  return claimsOf(prep, key)[prep.claimants[0] ?? 0]
}

/** "67y0m (2028-05)", or for a pair "Pat 67y0m (2028-05), Sam 66y6m (2030-02)". */
export function describeClaim(prep: Prepared, key: ClaimKey): string {
  const claims = claimsOf(prep, key)
  const one = (i: 0 | 1) => `${formatAge(prep.people[i].age.ageAt(claims[i]))} (${formatYM(claims[i])})`
  if (prep.claimants.length === 2) return `${prep.people[0].name} ${one(0)}, ${prep.people[1].name} ${one(1)}`
  return one((prep.claimants[0] ?? 0) as 0 | 1)
}

/** The candidate where every searched person claims at full retirement age (the reference). */
export function fraKey(prep: Prepared): ClaimKey {
  if (prep.claimants.length === 2) return encodePair(prep.people[0].age.fraMonth, prep.people[1].age.fraMonth)
  return prep.people[prep.claimants[0] ?? 0].age.fraMonth
}

/** The searched person's age, when exactly one person's claim is searched (else null). */
export function leadAge(prep: Prepared) {
  return prep.claimants.length === 1 ? prep.people[prep.claimants[0]!].age : null
}
