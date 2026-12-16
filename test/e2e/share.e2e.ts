import { type Browser, expect, type Page, test } from '@playwright/test'
import { category, createFile, openFile, plensMenu, store } from './plensHelpers.ts'
import { SharedDisk } from './sharedDisk.ts'

// P18 [FR-STO-11 to FR-STO-16, NFR-TEST-20]: one .plens file in a synced folder, used from two computers. Each
// computer is a browser context (its own device id and settings) over a SharedDisk; timings are shortened by URL.

const FAST = 'autosaveMs=300&followMs=300&heartbeatMs=1000&staleMs=4000&settleMs=1000&activeMs=60000'

async function device(
  browser: Browser,
  disk: SharedDisk,
  id: string,
  name: string,
  params = FAST,
  clock = false,
): Promise<Page> {
  const context = await browser.newContext()
  const page = await context.newPage()
  if (clock) await page.clock.install()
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

test('when the browser can’t keep the set-aside changes, it says so and asks until they’re saved or discarded', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const disk = new SharedDisk()
  const a = await device(browser, disk, 'A', 'Chris’s laptop', FAST.replace('heartbeatMs=1000', 'heartbeatMs=600000'))
  await createFile(a, undefined)
  const b = await device(browser, disk, 'B', 'Pat’s laptop')
  await openFile(b)
  await expect(banner(b)).toContainText('Chris’s laptop is editing')
  await banner(b).getByRole('button', { name: 'Take over now' }).click()
  await b.getByRole('button', { name: 'Take over', exact: true }).click()
  await expect(b.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted', {
    timeout: 15_000,
  })

  // A's browser storage is full: writing a rolling backup (named by its timestamp) fails.
  await a.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, ...args) {
      if (/^\d{4}-\d{2}-\d{2}T.*\.plens$/.test(this.name)) return Promise.reject(new Error('Quota exceeded'))
      return original.apply(this, args)
    }
  })
  await store(a, 'command', 'accountCategories', 'createAccountCategory', category)
  const dialog = a.getByRole('dialog', { name: 'Pat’s laptop has Household.plens' })
  await expect(dialog).toBeVisible({ timeout: 10_000 })
  await expect(dialog).toContainText('could not be kept in this browser’s backups (Quota exceeded)')
  // Cancelling the save asks again.
  await a.evaluate(() => {
    ;(window as unknown as { __fsa: { nextSave: string | null } }).__fsa.nextSave = null
  })
  await dialog.getByRole('button', { name: 'Save my changes as a copy…' }).click()
  await expect(dialog).toContainText('could not be kept in this browser’s backups')
  await a.evaluate(() => {
    ;(window as unknown as { __fsa: { nextSave: string } }).__fsa.nextSave = 'Household (Chris).plens'
  })
  await dialog.getByRole('button', { name: 'Save my changes as a copy…' }).click()
  await expect.poll(() => disk.names('A')).toContain('Household (Chris).plens')
  await expect(dialog).toHaveCount(0)
  await a.context().close()
  await b.context().close()
})

test('a computer waking after a takeover waits for the sync service before saving, so it doesn’t save over it', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const disk = new SharedDisk()
  // A has a fake clock, to close its lid: a gap of 10 s between its checks counts as waking.
  const a = await device(browser, disk, 'A', 'Chris’s laptop', `${FAST}&wakeMs=10000&wakeHoldMs=60000`, true)
  await createFile(a, undefined)
  const b = await device(browser, disk, 'B', 'Pat’s laptop')
  await openFile(b)
  await expect(banner(b)).toContainText('Chris’s laptop is editing')

  // From here the sync service is slow: each computer sees the other's writes 15 s late.
  disk.delayMs = 15_000
  await banner(b).getByRole('button', { name: 'Take over now' }).click()
  await b.getByRole('button', { name: 'Take over', exact: true }).click()
  await expect(b.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted', {
    timeout: 15_000,
  })

  // A wakes after three minutes, before B's version reaches it, and is used at once.
  const woke = disk.writes.length
  await a.clock.fastForward('03:00')
  await store(a, 'command', 'accountCategories', 'createAccountCategory', category)
  // It holds its saves until B's version arrives, then sees the takeover and sets its change aside.
  await expect(a.getByRole('dialog', { name: 'Pat’s laptop has Household.plens' })).toBeVisible({ timeout: 30_000 })
  expect(disk.writes.slice(woke)).not.toContain('A:Household.plens')
  await a.context().close()
  await b.context().close()
})

test('a conflict copy in the folder is reported, can be ignored until it changes, and opened read-only', async ({
  browser,
}) => {
  const disk = new SharedDisk()
  const a = await device(browser, disk, 'A', 'Chris’s laptop')
  await createFile(a, undefined)
  await plensMenu(a, 'File settings…')
  await a.getByRole('button', { name: 'Allow the folder…' }).click()
  await expect(a.getByTestId('settings-share-folder')).toContainText('The file’s folder is allowed')
  await a.keyboard.press('Escape')

  // OneDrive kept both versions of an edit made on two computers at once: "<name>-<computer>.plens".
  disk.put('B', 'Household-PATS-LAPTOP.plens', disk.bytes('A', 'Household.plens')!)
  // A copy of another file, by name only, isn't reported.
  disk.put('B', 'Household (1).plens', 'not a ledger')
  const warning = a.getByTestId('conflict-banner')
  await expect(warning).toContainText('Household-PATS-LAPTOP.plens', { timeout: 10_000 })
  await expect(warning).not.toContainText('Household (1).plens')
  await warning.getByRole('button', { name: 'Ignore' }).click()
  await expect(warning).toHaveCount(0)
  // Changed again: reported again.
  disk.put('B', 'Household-PATS-LAPTOP.plens', disk.bytes('A', 'Household.plens')!)
  await expect(warning).toContainText('Household-PATS-LAPTOP.plens', { timeout: 10_000 })
  await warning.getByRole('button', { name: 'Open read-only' }).click()
  await expect(a.getByTestId('status-plens')).toHaveText(
    'Household-PATS-LAPTOP.plens • Read-only: a conflict copy • not encrypted',
  )
  await a.context().close()
})

test('a conflict copy can be moved to the backup folder, but not into its own folder', async ({ browser }) => {
  const disk = new SharedDisk()
  const a = await device(browser, disk, 'A', 'Chris’s laptop')
  await createFile(a, undefined)
  await plensMenu(a, 'File settings…')
  await a.getByRole('button', { name: 'Allow the folder…' }).click()
  await expect(a.getByTestId('settings-share-folder')).toContainText('The file’s folder is allowed')
  await a.keyboard.press('Escape')

  disk.put('B', 'Household-PATS-LAPTOP.plens', disk.bytes('A', 'Household.plens')!)
  const warning = a.getByTestId('conflict-banner')
  await expect(warning).toContainText('Household-PATS-LAPTOP.plens', { timeout: 10_000 })
  // With no backup folder yet, it asks for one; the file's own folder is refused, and the copy stays.
  await warning.getByRole('button', { name: 'Move to the backup folder' }).click()
  await expect(a.getByText('The backup folder is the file’s own folder')).toBeVisible()
  expect(disk.names('A')).toContain('Household-PATS-LAPTOP.plens')

  await a.evaluate(() => {
    ;(window as unknown as { __fsa: { nextFolder: string } }).__fsa.nextFolder = 'Backups'
  })
  await plensMenu(a, 'File settings…')
  await a.getByRole('button', { name: 'Choose backup folder…' }).click()
  await expect(a.getByTestId('settings-backup-folder')).toContainText('“Backups”')
  await a.keyboard.press('Escape')
  await warning.getByRole('button', { name: 'Move to the backup folder' }).click()
  await expect(a.getByText('Moved Household-PATS-LAPTOP.plens to Backups.')).toBeVisible()
  await expect(warning).toHaveCount(0)
  expect(disk.names('A')).not.toContain('Household-PATS-LAPTOP.plens')
  const moved = await a.evaluate(
    () => (window as unknown as { __fsa: { backups: Record<string, Uint8Array> } }).__fsa.backups,
  )
  expect(Object.keys(moved)).toContain('Household-PATS-LAPTOP.plens')
  await a.context().close()
})

test('closing a file another computer took, when its changes can’t be backed up, asks before discarding them', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const disk = new SharedDisk()
  // A saves only when it closes.
  const slow = FAST.replace('heartbeatMs=1000', 'heartbeatMs=600000').replace('autosaveMs=300', 'autosaveMs=600000')
  const a = await device(browser, disk, 'A', 'Chris’s laptop', slow)
  await a.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await createFile(a, undefined)
  const b = await device(browser, disk, 'B', 'Pat’s laptop')
  await openFile(b)
  await expect(banner(b)).toContainText('Chris’s laptop is editing')
  await banner(b).getByRole('button', { name: 'Take over now' }).click()
  await b.getByRole('button', { name: 'Take over', exact: true }).click()
  await expect(b.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted', {
    timeout: 15_000,
  })

  // A's browser storage is full, so its rolling backups fail.
  await a.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, ...args) {
      if (/^\d{4}-\d{2}-\d{2}T.*\.plens$/.test(this.name)) return Promise.reject(new Error('Quota exceeded'))
      return original.apply(this, args)
    }
  })
  await store(a, 'command', 'accountCategories', 'createAccountCategory', category)
  await plensMenu(a, 'Close file')
  const dialog = a.getByRole('dialog', { name: 'Pat’s laptop has Household.plens' })
  await expect(dialog).toBeVisible({ timeout: 10_000 })
  await expect(dialog).toContainText('could not be kept in this browser’s backups (Quota exceeded)')
  await dialog.getByRole('button', { name: 'Discard my changes' }).click()
  await expect(a.getByText('Your unsaved changes to Household.plens were discarded.')).toBeVisible()
  await expect(a.getByTestId('status-plens')).toHaveCount(0)
  expect(disk.names('A')).toEqual(['Household.plens'])

  // The failed backup is in the diagnostics.
  await a.evaluate(() => {
    location.hash = '#/help/about'
  })
  await a.getByRole('button', { name: 'Copy diagnostics' }).click()
  expect(await a.evaluate(() => navigator.clipboard.readText())).toContain('Backing up on close: Quota exceeded')
  await a.context().close()
  await b.context().close()
})
