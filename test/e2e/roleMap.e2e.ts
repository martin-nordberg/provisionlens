import { expect, test } from '@playwright/test'
import { installFsaMock } from './fsaMock.ts'
import { ids, seed } from './ledgerSeed.ts'
import { openPage } from './nav.ts'
import { createFile, store } from './plensHelpers.ts'
import { untippedLabels } from './tipsCheck.ts'

// FR-ROLE-10, FR-MIG-1: the role map suggests roles from names, and fixes a missing required role.

test('accept a suggested role, then fix the missing required roles it brings', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('./?e2e')
  await createFile(page, undefined)
  await seed(page)
  await openPage(page, 'Setup', 'Role map')

  // Names suggest roles; the user accepts them one at a time.
  const suggestions = page.getByRole('list', { name: 'Suggested roles' })
  await expect(suggestions.getByRole('listitem')).toHaveText([
    /Checking.*Checking/,
    /Groceries.*Essential living/,
    /Salary.*Wages and salary/,
  ])
  await suggestions.getByRole('listitem', { name: 'Salary' }).getByRole('button', { name: 'Accept' }).click()
  await expect(suggestions.getByRole('listitem', { name: 'Salary' })).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'Wages and salary' })).toContainText('Salary')
  // Wages need an owner.
  await expect(page.getByText('Salary (Wages and salary) has no owner.')).toBeVisible()

  // With an owner, Person 1's payroll taxes and the household's income taxes are required.
  await store(page, 'command', 'accounts', 'patchAccount', { id: ids.salary, roleAttrs: { owner: 'person1' } })
  const problems = page.getByRole('region', { name: 'Problems' })
  await expect(problems.getByRole('listitem')).toHaveCount(4)
  // Setup's list marks the role map while it has problems [D8 of docs/setup-consolidation.md].
  await expect(
    page.getByRole('navigation', { name: 'Setup sections' }).getByRole('link', { name: 'Role map (incomplete)' }),
  ).toHaveAttribute('aria-current', 'page')
  const federal = problems.getByRole('listitem').filter({ hasText: 'The household needs a Federal income tax account' })
  await federal.getByLabel('Use').selectOption({ label: 'Federal' })
  await federal.getByRole('button', { name: 'Make it Federal income tax' }).click()
  await expect(problems.getByRole('listitem')).toHaveCount(3)
  await expect(page.getByRole('row').filter({ hasText: 'Federal income tax' })).toContainText('Federal')
  expect(await untippedLabels(page)).toEqual([])

  // Accept all takes the rest.
  await page.getByRole('button', { name: 'Accept all' }).click()
  await expect(suggestions).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'Essential living' })).toContainText('Groceries')
})
