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
