import { describe, expect, test } from 'bun:test'
import { acctTypeCodes } from '@/ledger/accounts/AcctType.ts'
import { attrProblems, attrsForRole } from '@/ledger/roles/attributes.ts'
import { genericRole, roleCatalog, roleIds, roles, rolesForType } from '@/ledger/roles/catalog.ts'

// FR-ROLE-1, FR-ROLE-2, FR-ROLE-4, FR-LED-7: the catalog is complete and consistent.

describe('the role catalog', () => {
  test('defines every role id once, in catalog order', () => {
    expect(roles.map((r) => r.id)).toEqual([...roleIds])
    for (const id of roleIds) expect(roleCatalog[id].id).toBe(id)
  })

  test('each account type has exactly one generic role, its default', () => {
    for (const type of acctTypeCodes) {
      const generic = rolesForType(type).filter((r) => r.generic || r.fixed)
      expect(generic.map((r) => r.id)).toEqual([genericRole[type]])
    }
  })

  test('Net Worth has the only fixed role, one per household', () => {
    expect(roles.filter((r) => r.fixed).map((r) => r.id)).toEqual(['net-worth'])
    expect(roleCatalog['net-worth']).toMatchObject({ acctType: 'EQUITY', cardinality: 'one' })
  })

  test('income and expense roles have a planning group and indexing; others have neither', () => {
    for (const role of roles) {
      const flow = role.acctType === 'INCOME' || role.acctType === 'EXPENSE'
      expect([role.id, role.planningGroup !== undefined, role.indexing !== undefined]).toEqual([role.id, flow, flow])
      if (flow && !role.generic) expect(role.attrs.some((a) => a.kind === 'indexing')).toBe(true)
    }
  })

  test('links point at roles that exist, and attribute keys are unique per role', () => {
    for (const role of roles) {
      const keys = role.attrs.map((a) => a.key)
      expect([role.id, new Set(keys).size]).toEqual([role.id, keys.length])
      for (const attr of role.attrs) {
        if (attr.kind === 'link') for (const target of attr.roles) expect(roleCatalog[target]).toBeDefined()
      }
    }
  })

  test('the loan-payment pattern is offered for loan roles only', () => {
    const loans = roles.filter((r) => r.budget.loanPayment).map((r) => r.id)
    expect(loans).toEqual([
      'mortgage',
      'home-equity-loan',
      'federal-student-loan',
      'private-student-loan',
      'auto-loan',
      'personal-loan',
    ])
    for (const id of loans) expect(roleCatalog[id].acctType).toBe('LIABILITY')
  })

  // FR-ROLE-7's examples.
  test('gross income is every wage, bonus and employer contribution account', () => {
    expect(roles.filter((r) => r.budget.countsToward.includes('gross-income')).map((r) => r.id)).toEqual([
      'wages',
      'bonus',
      'employer-contributions',
    ])
  })

  test('the itemized deduction adds giving, mortgage interest, property tax and medical costs', () => {
    const itemized = roles.filter((r) => r.tax === 'itemized-deduction').map((r) => r.id)
    for (const id of ['charitable-giving', 'mortgage-interest', 'property-tax', 'medical-out-of-pocket'] as const) {
      expect(itemized).toContain(id)
    }
    expect(itemized).not.toContain('gifts-to-people')
  })

  test('investment roles reuse the retirement engine’s account types; generic assets neither grow nor fund spending', () => {
    expect(roleCatalog['traditional-employer-plan'].engine).toMatchObject({ accountType: 'traditional', rmd: 'owner' })
    expect(roleCatalog['inherited-roth-ira'].engine).toMatchObject({ accountType: 'inherited_roth', rmd: 'inherited' })
    expect(roleCatalog.checking.engine.accountType).toBe('cash')
    expect(roleCatalog['other-asset'].engine).toEqual({ grows: false, withdrawable: false, rmd: 'none' })
  })
})

// FR-LED-9: "Revalue…" is for things whose market value is recorded by hand, by role; never for an account with no
// role (the type's generic role), cash, investments, retirement accounts or money owed.
test('only homes, other real estate and vehicles are revaluable', () => {
  expect(roles.filter((r) => r.revaluable).map((r) => r.id)).toEqual(['primary-home', 'other-real-estate', 'vehicle'])
  for (const type of acctTypeCodes) expect(roleCatalog[genericRole[type]].revaluable).toBe(false)
  for (const id of ['checking', 'taxable-brokerage', 'traditional-employer-plan', 'money-owed'] as const)
    expect(roleCatalog[id].revaluable).toBe(false)
})

describe('role attributes', () => {
  test('accept the role’s own facts, typed', () => {
    expect(attrProblems('mortgage', { rate: 0.065, payment: 185_000, termMonths: 360, kind: 'fixed' })).toEqual([])
    expect(attrProblems('inherited-traditional-ira', { decedentBirthDate: '1941-03-09' })).toEqual([])
  })

  test('refuse unknown keys, wrong types and joint owners of one-person roles', () => {
    expect(attrProblems('checking', { rate: 0.01 })[0]?.message).toContain('Checking has no rate')
    expect(attrProblems('mortgage', { rate: 6.5 })[0]?.attr).toBe('rate')
    expect(attrProblems('mortgage', { payment: 12.5 })[0]?.attr).toBe('payment')
    expect(attrProblems('traditional-ira', { owner: 'joint' })[0]?.message).toContain('one person')
    expect(attrProblems('checking', { owner: 'joint' })).toEqual([])
    expect(attrProblems('primary-home', { purchaseDate: '1998-02-30' })[0]?.message).toContain('calendar date')
  })

  test('keep only the new role’s attributes on a role change', () => {
    expect(attrsForRole('roth-ira', { owner: 'person1', costBasis: 100 })).toEqual({ owner: 'person1' })
  })
})
