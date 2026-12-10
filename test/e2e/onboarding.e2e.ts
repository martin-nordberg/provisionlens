import { expect, type Page, test } from '@playwright/test'
import { installFsaMock, setPickers } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P10.3 [FR-HLP-3, FR-LED-8, FR-PRD-4]: the onboarding wizard for a single adult (every step) and a family (with
// steps skipped and come back to); P15.11: it ends with retirement, and Home's checklist follows the same order.

async function start(page: Page) {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await page.getByRole('link', { name: 'Set up a new household' }).first().click()
  await setPickers(page, { save: 'Household.plens' })
  await page.getByRole('button', { name: 'Create the file…' }).click()
  await page.getByRole('button', { name: 'Create without encryption…' }).click()
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your household' })).toBeVisible()
}

async function fill(scope: ReturnType<Page['locator']>, label: string, value: string) {
  const input = scope.getByLabel(label, { exact: true })
  await input.fill(value)
  await input.press('Enter')
}

test('a single adult, every step', async ({ page }) => {
  test.setTimeout(120_000)
  await start(page)
  const adult = page.getByRole('group', { name: 'Adult 1' })
  await fill(adult, 'Name', 'Alex')
  await fill(adult, 'Birth year', '1999')
  await fill(adult, 'Yearly pay', '52000')
  await page.getByRole('button', { name: 'Save and continue' }).click()

  // The answers suggest the one-person chart.
  await expect(page.getByRole('heading', { name: 'Your accounts' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Chart of accounts' })).toContainText('(suggested)')
  await page.getByRole('button', { name: 'Create these accounts' }).click()

  await expect(page.getByRole('heading', { name: 'Starting balances' })).toBeVisible()
  await fill(page.locator('main, body'), 'Checking', '2500')
  await page.getByRole('button', { name: 'Save balances' }).click()

  await expect(page.getByRole('heading', { name: 'A first budget' })).toBeVisible()
  await page.getByRole('button', { name: 'Start the budget' }).click()

  await expect(page.getByRole('heading', { name: 'Goals' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Suggested goals' })).toContainText('Emergency fund')
  await page.getByRole('button', { name: 'Add these goals' }).click()

  // Retirement comes last (P15.11, Q1): where its facts go.
  await expect(page.getByRole('heading', { name: 'Retirement' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'For retirement' })).toContainText('Earnings history')
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page).toHaveURL(/#\/$/)

  // Home's checklist walks the order of work: the ledger still wants an import, so it's the current step; the budget
  // and goals are done; retirement waits, its tasks not yet links.
  const checklist = page.getByTestId('checklist')
  await expect(checklist.getByTestId('step-1')).toHaveAttribute('data-current', 'true')
  await expect(checklist.getByTestId('check-import').getByRole('link', { name: 'A first import' })).toBeVisible()
  await expect(checklist.getByTestId('check-budget')).toHaveAttribute('data-done', 'true')
  await expect(checklist.getByTestId('check-goals')).toHaveAttribute('data-done', 'true')
  await expect(checklist.getByTestId('step-4')).toContainText('after the ledger')
  await expect(checklist.getByTestId('check-earnings').getByRole('link')).toHaveCount(0)

  // It all landed in the file.
  await openPage(page, 'Past', 'Balance Sheet')
  await expect(page.getByRole('row', { name: /Checking \$2,500\.00/ })).toBeVisible()
  await openPage(page, 'Goals')
  await expect(page.getByRole('region', { name: 'Goal timeline' })).toContainText('Emergency fund')
  await openPage(page, 'Next Year')
  await expect(page.getByText('Rent').first()).toBeVisible()
})

test('a family, skipping steps and coming back', async ({ page }) => {
  test.setTimeout(120_000)
  await start(page)
  await page.getByLabel('Adults').selectOption('2')
  await fill(page.getByRole('group', { name: 'Adult 1' }), 'Name', 'Jordan')
  await fill(page.getByRole('group', { name: 'Adult 2' }), 'Name', 'Casey')
  await page.getByRole('button', { name: 'Add a dependent' }).click()
  await fill(page.locator('body'), 'Dependent 1', 'Mia')
  await page.getByRole('button', { name: 'Save and continue' }).click()

  // Skip the accounts, balances and budget.
  for (const heading of ['Your accounts', 'Starting balances', 'A first budget']) {
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    await page.getByRole('button', { name: 'Skip' }).click()
  }
  // Come back to the accounts from the step list: the family chart is suggested.
  const steps = page.getByRole('navigation', { name: 'Setup steps' })
  await steps.getByRole('button', { name: /3\. Accounts/ }).click()
  await expect(page.getByRole('radio', { name: 'Family, two earners' })).toBeChecked()
  await steps.getByRole('button', { name: /6\. Goals/ }).click()
  await expect(page.getByRole('list', { name: 'Suggested goals' })).toContainText('Mia’s college')
  await page.getByRole('button', { name: 'Add these goals' }).click()
  await openPage(page, 'Goals')
  await expect(page.getByRole('region', { name: 'Goal timeline' })).toContainText('Mia’s college')
})
