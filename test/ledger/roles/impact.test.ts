import { describe, expect, test } from 'bun:test'
import { roleChangeImpact } from '@/ledger/roles/impact.ts'
import type { RoleAccount } from '@/ledger/roles/validate.ts'

// FR-ROLE-9, NFR-TEST-15: a role change lists what depends on the account and flags what it makes incompatible.

const home: RoleAccount = { id: 'h', name: 'House', acctType: 'ASSET', role: 'primary-home', attrs: { costBasis: 1 } }
const rental: RoleAccount = { id: 'r', name: 'Rental', acctType: 'ASSET', role: 'other-real-estate', attrs: {} }
const mortgage: RoleAccount = {
  id: 'm',
  name: 'Mortgage',
  acctType: 'LIABILITY',
  role: 'mortgage',
  attrs: { rate: 0.06, payment: 100, securedBy: 'h' },
}
const propertyTax: RoleAccount = {
  id: 't',
  name: 'County tax',
  acctType: 'EXPENSE',
  role: 'property-tax',
  attrs: { home: 'h' },
}
const accounts = [home, rental, mortgage, propertyTax]

describe('the impact of a role change', () => {
  test('a compatible change keeps links and lists them', () => {
    const impact = roleChangeImpact(home, 'other-real-estate', accounts)
    expect(impact.incompatible).toEqual([])
    expect(impact.dropped).toEqual([])
    expect(impact.linkedFrom.map((l) => [l.name, l.compatible])).toEqual([
      ['Mortgage', true],
      ['County tax', true],
    ])
  })

  test('an incompatible change flags each link that will break, and drops facts the new role lacks', () => {
    const impact = roleChangeImpact(home, 'vehicle', accounts)
    expect(impact.dropped).toEqual([{ key: 'costBasis', label: 'Cost basis' }])
    expect(impact.incompatible).toEqual([
      "Mortgage links to this account as its secured by, which can't be Vehicle.",
      "County tax links to this account as its property, which can't be Vehicle.",
    ])
  })

  test('lists the facts the new role needs', () => {
    const impact = roleChangeImpact(rental, 'mortgage' as never, accounts)
    expect(impact.missing.map((m) => m.key)).toEqual(['rate', 'payment'])
  })

  test('includes other dependents that won’t fit', () => {
    const impact = roleChangeImpact(mortgage, 'credit-card', accounts, [
      { acctId: 'm', label: 'Budget line Mortgage payment', compatible: (r) => r === 'mortgage' },
    ])
    expect(impact.incompatible).toEqual(["Budget line Mortgage payment won't work with Credit card."])
  })
})
