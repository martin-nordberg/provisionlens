import { describe, expect, test } from 'bun:test'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { genericRole } from '@/ledger/roles/catalog.ts'
import { type SuggestInput, suggestRoles } from '@/ledger/roles/suggest.ts'

// FR-ROLE-10: generic-role accounts whose names suggest a specific role.

const acct = (name: string, acctType: AcctTypeStr, categoryPath: string[] = [], role?: string): SuggestInput => ({
  id: name,
  name,
  acctType,
  role: role ?? genericRole[acctType],
  categoryPath,
})
const suggested = (accts: SuggestInput[]) => Object.fromEntries(suggestRoles(accts).map((s) => [s.acctId, s.role]))

describe('role suggestions', () => {
  test('names suggest roles of the account’s own type', () => {
    expect(
      suggested([
        acct('Fidelity 401k', 'ASSET'),
        acct('Roth IRA', 'ASSET'),
        acct('Rollover IRA', 'ASSET'),
        acct('Home mortgage', 'LIABILITY'),
        acct('Mortgage interest', 'EXPENSE'),
        acct('Visa', 'LIABILITY'),
        acct('Salary', 'INCOME'),
        acct('Groceries', 'EXPENSE'),
        acct('Utilities', 'EXPENSE'),
      ]),
    ).toEqual({
      'Fidelity 401k': 'traditional-employer-plan',
      'Roth IRA': 'roth-ira',
      'Rollover IRA': 'traditional-ira',
      'Home mortgage': 'mortgage',
      'Mortgage interest': 'mortgage-interest',
      Visa: 'credit-card',
      Salary: 'wages',
      Groceries: 'essential-living',
      Utilities: 'utilities',
    })
  })

  test('the longer hint wins, and a word must start the match', () => {
    expect(suggested([acct('Gasoline', 'EXPENSE'), acct('Mirage fund', 'ASSET')])).toEqual({
      Gasoline: 'essential-living',
    })
  })

  test('categories suggest roles when the name doesn’t', () => {
    expect(suggested([acct('Wells Fargo', 'ASSET', ['Bank', 'Checking'])])).toEqual({ 'Wells Fargo': 'checking' })
    // A match in the name beats one in a category.
    expect(suggested([acct('Savings', 'ASSET', ['Checking'])])).toEqual({ Savings: 'savings' })
  })

  test('accounts that already have a specific role, or match nothing, get no suggestion', () => {
    expect(suggestRoles([acct('Roth IRA', 'ASSET', [], 'traditional-ira'), acct('Misc', 'ASSET')])).toEqual([])
  })
})
