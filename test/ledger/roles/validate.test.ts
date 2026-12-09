import { describe, expect, test } from 'bun:test'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import { type RoleAccount, validateRoles } from '@/ledger/roles/validate.ts'

// NFR-TEST-15, FR-ROLE-3, FR-ROLE-10: role validation (cardinality, required roles, attributes and links).

let n = 0
function acct(role: RoleId, attrs: Record<string, unknown> = {}, name?: string): RoleAccount {
  n++
  return {
    id: `a${n}`,
    name: name ?? `${roleCatalog[role].label} ${n}`,
    acctType: roleCatalog[role].acctType,
    role,
    attrs,
  }
}

const netWorth = acct('net-worth', {}, 'Net Worth')
/** A complete two-earner household: no issues. */
function household(): RoleAccount[] {
  return [
    netWorth,
    acct('checking'),
    acct('wages', { owner: 'person1', employer: 'Acme' }),
    acct('wages', { owner: 'person2' }),
    acct('social-security-tax', { owner: 'person1' }),
    acct('social-security-tax', { owner: 'person2' }),
    acct('medicare-tax', { owner: 'person1' }),
    acct('medicare-tax', { owner: 'person2' }),
    acct('federal-income-tax'),
    acct('state-income-tax'),
  ]
}
const codes = (accts: RoleAccount[], shape?: Parameters<typeof validateRoles>[1]) =>
  validateRoles(accts, shape).map((i) => i.code)

describe('validating roles', () => {
  test('a complete household has no issues', () => {
    expect(validateRoles(household())).toEqual([])
  })

  test('a second account in a "one" role is a duplicate', () => {
    const issues = validateRoles([...household(), acct('federal-income-tax', {}, 'IRS 2')])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'duplicate', role: 'federal-income-tax', severity: 'error' })
    expect(issues[0]?.acctIds).toHaveLength(2)
  })

  test('per-person roles allow one account per person', () => {
    const issues = validateRoles([...household(), acct('medicare-tax', { owner: 'person1' })])
    expect(issues).toEqual([expect.objectContaining({ code: 'duplicate', role: 'medicare-tax', owner: 'person1' })])
  })

  test('payroll tax accounts can be one shared account instead of one per person [D: OQ-ROLE-5]', () => {
    const perPerson = (a: RoleAccount) => a.role === 'social-security-tax' || a.role === 'medicare-tax'
    const base = household().filter((a) => !perPerson(a))
    // Owner blank or joint: one account covers both earners.
    expect(validateRoles([...base, acct('social-security-tax'), acct('medicare-tax', { owner: 'joint' })])).toEqual([])
    // A second shared account is a duplicate.
    const two = validateRoles([...base, acct('social-security-tax'), acct('social-security-tax'), acct('medicare-tax')])
    expect(two).toEqual([expect.objectContaining({ code: 'duplicate', role: 'social-security-tax' })])
    expect(two[0]?.owner).toBeUndefined()
  })

  test('each wage earner needs Social Security and Medicare tax accounts; earners need income tax accounts', () => {
    const accts = [netWorth, acct('wages', { owner: 'person2' })]
    const issues = validateRoles(accts)
    expect(issues.map((i) => [i.code, i.role, i.owner])).toEqual([
      ['missing-required', 'social-security-tax', 'person2'],
      ['missing-required', 'medicare-tax', 'person2'],
      ['missing-required', 'federal-income-tax', undefined],
      ['missing-required', 'state-income-tax', undefined],
    ])
    expect(issues[0]?.message).toBe(
      'Person 2 needs a Social Security tax account for the tax withheld from their wages.',
    )
  })

  test('a state without income tax needs no state income tax account', () => {
    const accts = household().filter((a) => a.role !== 'state-income-tax')
    expect(codes(accts, { adults: 2, stateIncomeTax: false })).toEqual([])
    expect(codes(accts)).toEqual(['missing-required'])
  })

  test('self-employment needs a self-employment tax account for its owner', () => {
    const accts = [...household(), acct('self-employment-income', { owner: 'person1' })]
    expect(validateRoles(accts).map((i) => [i.code, i.role, i.owner])).toEqual([
      ['missing-required', 'self-employment-tax', 'person1'],
    ])
  })

  test('the household always needs Net Worth; a household with no earners needs no tax accounts', () => {
    expect(validateRoles([acct('checking')]).map((i) => i.role)).toEqual(['net-worth'])
  })

  test('missing required facts are warnings, naming the attribute', () => {
    const loan = acct('mortgage', { payment: 150_000 }, 'Home loan')
    const issues = validateRoles([...household(), loan])
    expect(issues).toEqual([
      expect.objectContaining({ code: 'missing-attribute', severity: 'warning', attr: 'rate', acctIds: [loan.id] }),
    ])
    expect(issues[0]?.message).toBe(
      'Home loan (Mortgage) has no interest rate. The plan leaves the loan out until it’s entered.',
    )
  })

  test('links must point at existing accounts in the right roles', () => {
    const home = acct('primary-home')
    const car = acct('vehicle')
    const good = acct('mortgage', { rate: 0.06, payment: 1, securedBy: home.id })
    const wrong = acct('mortgage', { rate: 0.06, payment: 1, securedBy: car.id }, 'Bad loan')
    const gone = acct('property-tax', { home: 'deleted' })
    const issues = validateRoles([...household(), home, car, good, wrong, gone])
    expect(issues.map((i) => [i.code, i.acctIds[0]])).toEqual([
      ['bad-link', wrong.id],
      ['bad-link', gone.id],
    ])
    expect(issues[0]?.message).toContain("which isn't Primary home or Other real estate")
  })

  test('a role of the wrong account type, or one this version does not know, is an error', () => {
    const wrongType = { ...acct('checking'), acctType: 'EXPENSE' as AcctTypeStr }
    const unknown = { ...acct('checking'), role: 'crypto-wallet' }
    expect(codes([...household(), wrongType, unknown])).toEqual(['wrong-type', 'unknown-role'])
  })

  test('Person 2 can’t own accounts in a one-adult household', () => {
    const accts = [netWorth, acct('roth-ira', { owner: 'person2' })]
    expect(codes(accts, { adults: 1, stateIncomeTax: true })).toEqual(['no-such-person'])
  })

  test('invalid attribute values are errors', () => {
    expect(codes([...household(), acct('traditional-ira', { owner: 'joint' })])).toEqual(['invalid-attribute'])
  })
})
