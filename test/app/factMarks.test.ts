import { expect, test } from 'bun:test'
import { itemsReadingRole, marksFromRoles } from '@/app/pages/setup/factMarks.ts'
import { validateRoles } from '@/ledger/roles/validate.ts'

// P15.11 (U9): Setup's red marks follow the facts. A fact the ledger lacks marks the role map and the plan pages
// that read it.

const acct = (id: string, role: string, acctType: 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE', attrs = {}) => ({
  id,
  name: id,
  acctType,
  role,
  attrs,
})

test('a loan without a rate marks the role map and Debts', () => {
  const issues = validateRoles([acct('Car loan', 'auto-loan', 'LIABILITY')], { adults: 1, stateIncomeTax: false })
  const loan = issues.filter((i) => i.acctIds.includes('Car loan'))
  expect(loan.some((i) => i.attr === 'rate')).toBe(true)
  const marks = marksFromRoles(loan)
  expect([...marks].sort()).toEqual(['debts', 'roles'])
})

test('each role marks the plan page that reads its facts', () => {
  expect(itemsReadingRole('wages')).toEqual(['paychecks', 'work'])
  expect(itemsReadingRole('mortgage')).toEqual(['debts'])
  expect(itemsReadingRole('pension')).toEqual(['income'])
  expect(itemsReadingRole('primary-home')).toEqual(['home'])
  expect(itemsReadingRole('rental-income')).toEqual(['home'])
  expect(itemsReadingRole('traditional-ira')).toEqual(['investmentAccounts'])
  expect(itemsReadingRole('essential-living')).toEqual([])
  expect(itemsReadingRole(undefined)).toEqual([])
})
