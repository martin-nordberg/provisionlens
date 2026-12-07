import { expect, test } from '@playwright/test'
import { installFsaMock, readDiskBytes, setPickers } from './fsaMock.ts'
import { openPage } from './nav.ts'

// P10.2 [FR-HLP-2]: a sample opens with no password, can be edited, and "Save a copy…" makes it a real file.
// P10.1 [FR-HLP-1, NFR-TEST-12]: each sample's main pages open with its data.

async function trySample(page: import('@playwright/test').Page, title: string) {
  await page.goto('./?e2e&autosaveMs=300')
  const tryIt = page.getByRole('region', { name: 'Try a sample' })
  await tryIt.getByLabel('Sample household').selectOption({ label: title })
  await tryIt.getByRole('button', { name: 'Try this sample' }).click()
  await expect(page.getByTestId('sample-banner')).toBeVisible({ timeout: 30_000 })
}

test('try a sample, edit it, and save a copy as a real file', async ({ page }) => {
  test.setTimeout(120_000)
  await installFsaMock(page)
  await trySample(page, 'Jordan and Casey: a young family')
  // No password was asked for; the status says the sample isn't saved.
  await expect(page.getByTestId('status-plens')).toContainText('Sample: changes aren’t saved')

  // Edit it: add a goal.
  await openPage(page, 'Goals')
  const add = page.getByRole('region', { name: 'Add a goal' })
  await add.getByLabel('Kind').selectOption({ label: 'Trip or sabbatical' })
  const name = add.getByLabel('Name')
  await name.fill('Beach week')
  await name.press('Enter')
  await add.getByRole('button', { name: 'Add goal' }).click()
  const timeline = page.getByRole('region', { name: 'Goal timeline' })
  await expect(timeline.getByRole('link', { name: 'Beach week', exact: true })).toBeVisible()

  // Save a copy: it becomes the open file, saved as it changes.
  await setPickers(page, { save: 'Our family.plens' })
  await page.getByTestId('sample-banner').getByRole('button', { name: 'Save a copy…' }).click()
  await expect(page.getByTestId('status-plens')).toHaveText(
    /^Our family\.plens • (Saved|Saving…|Unsaved changes) • not encrypted$/,
  )
  await expect(page.getByTestId('sample-banner')).toBeHidden()
  const bytes = await readDiskBytes(page, 'Our family.plens')
  expect(bytes?.slice(0, 15)).toEqual([...'SQLite format 3'].map((c) => c.charCodeAt(0)))
  // The edit came with it.
  await openPage(page, 'Goals')
  await expect(timeline.getByRole('link', { name: 'Beach week', exact: true })).toBeVisible()
})

const titles = [
  'Alex, 24: first job',
  'Jordan and Casey: a young family',
  'Dana, 38: single parent',
  'Morgan and Taylor: teenagers and a business',
  'Sam and Riley: peak earning',
  'Chris and Pat: near retirement',
  'Margaret, 76: widowed and retired',
  'Walt and June: a teacher’s pension',
]

for (const title of titles) {
  test(`sample “${title}”: its main pages`, async ({ page }) => {
    test.setTimeout(120_000)
    await installFsaMock(page)
    await trySample(page, title)
    await openPage(page, 'Past', 'Balance Sheet')
    await expect(page.getByRole('rowheader', { name: 'Checking' }).first()).toBeVisible()
    await openPage(page, 'This Year')
    await expect(page.getByRole('rowheader', { name: /Groceries/ }).first()).toBeVisible()
    await openPage(page, 'Next Year')
    await expect(page.getByText(/Groceries/).first()).toBeVisible()
    await openPage(page, 'Goals')
    await expect(page.getByTestId('timeline-row').first()).toBeVisible()
    await openPage(page, 'Setup', 'Family')
    await expect(page.getByRole('heading', { name: 'Family', level: 2 })).toBeVisible()
    await expect(page.getByTestId('completeness')).toHaveCount(0)
  })
}
