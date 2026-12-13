import { type Browser, expect, type Page, test } from '@playwright/test'
import { category, createFile, openFile, store } from './plensHelpers.ts'
import { SharedDisk } from './sharedDisk.ts'

// P18 [FR-STO-11 to FR-STO-16, NFR-TEST-20]: one .plens file in a synced folder, used from two computers. Each
// computer is a browser context (its own device id and settings) over a SharedDisk; timings are shortened by URL.

const FAST = 'autosaveMs=300&followMs=300&heartbeatMs=1000&staleMs=4000&settleMs=1000&activeMs=60000'

async function device(browser: Browser, disk: SharedDisk, id: string, name: string, params = FAST): Promise<Page> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await disk.install(page, id, name)
  await page.goto(`/?e2e&${params}`)
  return page
}

const banner = (page: Page) => page.getByTestId('share-banner')

test('the other computer opens the file read-only and follows the editor’s changes', async ({ browser }) => {
  const disk = new SharedDisk()
  const a = await device(browser, disk, 'A', 'Chris’s laptop')
  await createFile(a, undefined)

  const b = await device(browser, disk, 'B', 'Pat’s laptop')
  await openFile(b)
  await expect(banner(b)).toContainText('Read-only: Chris’s laptop is editing, active just now.')
  await expect(b.getByTestId('status-plens')).toContainText('Read-only: open on Chris’s laptop')

  // An edit on A reaches B through the file on disk.
  await store(a, 'command', 'accountCategories', 'createAccountCategory', category)
  await expect
    .poll(() => store(b, 'query', 'accountCategories', 'findAccountCategoryById', category.id), { timeout: 10_000 })
    .toMatchObject({ name: 'Bank' })
  // B can't edit.
  await expect(
    store(b, 'command', 'accountCategories', 'createAccountCategory', {
      ...category,
      id: 'actge2ecategory0000000000002',
    }),
  ).rejects.toThrow()
  await a.context().close()
  await b.context().close()
})

test('an idle editor hands the file over, the other computer takes it, and a request to edit hands it back', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const disk = new SharedDisk()
  const a = await device(browser, disk, 'A', 'Chris’s laptop', `${FAST}&idleMs=4000`)
  await createFile(a, undefined)
  const b = await device(browser, disk, 'B', 'Pat’s laptop')
  await openFile(b)
  await expect(banner(b)).toContainText('Chris’s laptop is editing')
  // B allows the folder, so requests to edit can be read and written beside the file.
  await banner(b).getByRole('button', { name: 'Allow the folder…' }).click()
  await expect(banner(b).getByRole('button', { name: 'Ask to edit' })).toBeVisible()

  // A goes idle: it saves and hands the file over; B, in use, takes it after the settle wait. (A's "you handed the
  // file over" can be too brief to see when B is quick.)
  await b.keyboard.press('Shift')
  await expect(b.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted', {
    timeout: 15_000,
  })
  await expect(banner(a)).toContainText('Pat’s laptop is editing', { timeout: 10_000 })
  await store(b, 'command', 'accountCategories', 'createAccountCategory', category)
  await expect
    .poll(() => store(a, 'query', 'accountCategories', 'findAccountCategoryById', category.id), { timeout: 10_000 })
    .toMatchObject({ name: 'Bank' })

  // A asks to edit; B, in use, is asked and hands over; A takes the file.
  await banner(a).getByRole('button', { name: 'Allow the folder…' }).click()
  await banner(a).getByRole('button', { name: 'Ask to edit' }).click()
  await expect(banner(a)).toContainText('asked Pat’s laptop to hand the file over')
  const dialog = b.getByRole('dialog', { name: 'Chris’s laptop asks to edit Household.plens' })
  await expect(dialog).toBeVisible({ timeout: 10_000 })
  await dialog.getByRole('button', { name: 'Hand over' }).click()
  await expect
    .poll(
      async () => {
        await a.keyboard.press('Shift')
        return a.getByTestId('status-plens').textContent()
      },
      { timeout: 15_000 },
    )
    .toBe('Household.plens • Saved • not encrypted')
  await expect(banner(b)).toContainText('Chris’s laptop is editing', { timeout: 10_000 })
  await a.context().close()
  await b.context().close()
})

test('a computer that lost the file can’t save over it: its changes are set aside and saved as a copy', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const disk = new SharedDisk()
  // A's heartbeat is slow, so only its own edit makes it save.
  const a = await device(browser, disk, 'A', 'Chris’s laptop', FAST.replace('heartbeatMs=1000', 'heartbeatMs=600000'))
  await createFile(a, undefined)
  const b = await device(browser, disk, 'B', 'Pat’s laptop')
  await openFile(b)
  await expect(banner(b)).toContainText('Chris’s laptop is editing')

  // B takes over while A still has it open (A is away, say, or asleep).
  await banner(b).getByRole('button', { name: 'Take over now' }).click()
  await b.getByRole('button', { name: 'Take over', exact: true }).click()
  await expect(b.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted', {
    timeout: 15_000,
  })

  // A, back, makes a change: its save is refused, it turns read-only, and offers its change as a copy.
  await store(a, 'command', 'accountCategories', 'createAccountCategory', category)
  const dialog = a.getByRole('dialog', { name: 'Pat’s laptop has Household.plens' })
  await expect(dialog).toBeVisible({ timeout: 10_000 })
  await expect(dialog).toContainText('took the file over while this computer was away')
  await a.evaluate(() => {
    ;(window as unknown as { __fsa: { nextSave: string } }).__fsa.nextSave = 'Household (Chris).plens'
  })
  await dialog.getByRole('button', { name: 'Save my changes as a copy…' }).click()
  await expect.poll(() => disk.names('A')).toContain('Household (Chris).plens')
  await expect(banner(a)).toContainText('Pat’s laptop is editing')
  // The shared file has B's version, without A's change.
  expect(await store(b, 'query', 'accountCategories', 'findAccountCategoryById', category.id)).toBeFalsy()
  await a.context().close()
  await b.context().close()
})
