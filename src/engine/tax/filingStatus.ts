// Filing status for a tax year [FR-HH-5, FR-TAX-8]. Sources: IRS Publication 501 (filing status, head of household
// and qualifying person), https://www.irs.gov/publications/p501.
//   - Married filing jointly while both married adults are alive at the start of the year; a spouse who dies during
//     the year still files jointly for that year (Pub 501, "Spouse died during the year").
//   - Otherwise head of household when there is a qualifying person (a qualifying child or dependent), else single.
// Married filing separately is not supported (D: OQ-HH-5). Qualifying surviving spouse status is not modeled: a
// survivor with a dependent child files as head of household after the year of death.
import type { FilingStatus } from '../rules/tables.ts'

export function filingStatus(i: {
  /** Two married adults, both alive on January 1. */
  bothAlive: boolean
  /** A qualifying person for head of household this year (FR-HH-4). */
  qualifyingPerson: boolean
}): FilingStatus {
  if (i.bothAlive) return 'mfj'
  return i.qualifyingPerson ? 'hoh' : 'single'
}
