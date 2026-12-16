import { expect, test } from '@playwright/test'
import { installFsaMock, readDiskBytes, readFolder, setPickers } from './fsaMock.ts'
import { category, createFile, openFile, plensMenu, store } from './plensHelpers.ts'

// NFR-TEST-14 (storage): the recovery key [FR-STO-5] and backup-folder writes [FR-STO-6]. (The wrong password is in
// plens.e2e.ts.)

test('the recovery key opens the file, and then a new password is set', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  const words = await createFile(page, 'correct horse')
  expect(new Set(words).size).toBeGreaterThan(12)
  await store(page, 'command', 'accountCategories', 'createAccountCategory', category)
  await plensMenu(page, 'Close file')
  await expect(page.getByTestId('status-plens')).toHaveCount(0)

  // The password is forgotten.
  await openFile(page)
  await page.getByRole('button', { name: 'Forgot the password? Use the recovery key' }).click()
  await page.getByLabel('Recovery key').fill([...words.slice(0, 23), 'abandon'].join(' '))
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByText("Those words aren't this file's recovery key.")).toBeVisible()
  await page.getByRole('button', { name: 'Forgot the password? Use the recovery key' }).click()
  await page.getByLabel('Recovery key').fill(words.join('\n'))
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('battery staple')
  await page.getByLabel('Confirm new password').fill('battery staple')
  await page.getByRole('button', { name: 'Set password' }).click()
  // Deriving the new password's key takes a moment (scrypt at N = 2^17).
  await expect(page.getByText('Password changed')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved')
  await plensMenu(page, 'Close file')

  // The old password no longer works; the new one and the recovery key both do.
  await openFile(page, 'correct horse')
  await expect(page.getByText('That password is not right. Try again.')).toBeVisible()
  await page.getByLabel('Password').fill('battery staple')
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved')
  expect(await store(page, 'query', 'accountCategories', 'findAccountCategoryById', category.id)).toMatchObject({
    name: 'Bank',
  })
})

test('backups: a dated copy a day in the backup folder, and one per close in the browser', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await setPickers(page, {})
  await plensMenu(page, 'File settings…')
  await page.getByRole('button', { name: 'Choose backup folder…' }).click()
  await expect(page.getByTestId('settings-backup-folder')).toContainText('“Backups”')
  await page.keyboard.press('Escape')

  await store(page, 'command', 'accountCategories', 'createAccountCategory', category)
  await plensMenu(page, 'Close file')
  await expect
    .poll(() => readFolder(page, 'Backups'))
    .toEqual([expect.stringMatching(/^Household \d{4}-\d{2}-\d{2}\.plens$/)])

  // A second close the same day adds a browser backup but no second folder copy.
  await openFile(page)
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted')
  await plensMenu(page, 'Close file')
  await expect(page.getByTestId('status-plens')).toHaveCount(0)
  expect(await readFolder(page, 'Backups')).toHaveLength(1)

  await openFile(page)
  await plensMenu(page, 'File settings…')
  await expect(page.getByTestId('settings-backups').locator('li')).toHaveCount(2)
  // A backup can be saved out as a file of its own.
  await setPickers(page, { save: 'Restored.plens' })
  await page.getByTestId('settings-backups').getByRole('button', { name: 'Save a copy…' }).first().click()
  await expect.poll(async () => (await readDiskBytes(page, 'Restored.plens'))?.length ?? 0).toBeGreaterThan(1000)
})

test('encryption can be turned off with a warning, and on again with a new recovery key', async ({ page, browser }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, 'correct horse')
  await plensMenu(page, 'File settings…')
  await expect(page.getByTestId('settings-encryption')).toHaveText('Encrypted with a password, with a recovery key.')
  await page.getByRole('button', { name: 'Turn off encryption…' }).click()
  await expect(page.getByText('Anyone who gets the file, or a backup of it, will be able to read')).toBeVisible()
  await page.getByRole('button', { name: 'Turn off encryption' }).click()
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved • not encrypted')

  // The saved file now opens without a password.
  const plain = await readDiskBytes(page, 'Household.plens')
  const context = await browser.newContext()
  const page2 = await context.newPage()
  await installFsaMock(page2, { 'Household.plens': plain ?? [] })
  await page2.goto('/?e2e')
  // Another device: the first one still edits it, so it opens read-only [FR-STO-12].
  await plensMenu(page2, 'Open file…')
  await expect(page2.getByTestId('status-plens')).toHaveText(
    'Household.plens • Read-only: open on This device • not encrypted',
  )
  await context.close()

  // The settings dialog comes back after each of its own dialogs.
  await expect(page.getByTestId('settings-encryption')).toHaveText('Not encrypted: anyone with the file can read it.')
  await page.getByRole('button', { name: 'Turn on encryption…' }).click()
  // A short password isn't accepted; a suggested passphrase fills both fields.
  await page.getByLabel('New password', { exact: true }).fill('short')
  await page.getByLabel('Confirm new password').fill('short')
  await expect(page.getByTestId('password-strength')).toContainText('Too short: use at least 10 characters.')
  await expect(page.getByRole('button', { name: 'Set password' })).toBeDisabled()
  await page.getByRole('button', { name: 'Suggest a passphrase' }).click()
  const phrase = (await page.getByTestId('suggested-passphrase').textContent()) ?? ''
  expect(phrase.split('-')).toHaveLength(5)
  await expect(page.getByLabel('Confirm new password')).toHaveValue(phrase)
  await expect(page.getByTestId('password-strength')).toContainText('Strong')
  await page.getByLabel('New password', { exact: true }).fill('battery staple')
  await page.getByLabel('Confirm new password').fill('battery staple')
  await page.getByRole('button', { name: 'Set password' }).click()
  await expect(page.getByTestId('recovery-words').locator('li')).toHaveCount(24)
  await page.getByLabel('I have saved the recovery key').check()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByTestId('settings-encryption')).toHaveText('Encrypted with a password, with a recovery key.')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved')
})

test('closing the app without File › Close backs the file up too, once per change', async ({ page }) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await setPickers(page, {})
  await plensMenu(page, 'File settings…')
  await page.getByRole('button', { name: 'Choose backup folder…' }).click()
  await expect(page.getByTestId('settings-backup-folder')).toContainText('“Backups”')
  await page.keyboard.press('Escape')
  // Closing the window or the browser hides the app first: that's when the backups are written.
  const hide = () =>
    page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    })
  const browserBackups = async () => {
    await plensMenu(page, 'File settings…')
    const n = await page.getByTestId('settings-backups').locator('li').count()
    await page.keyboard.press('Escape')
    return n
  }

  // Hidden without a change since the file was opened: nothing to back up.
  await hide()
  await page.waitForTimeout(500)
  expect(await readFolder(page, 'Backups')).toEqual([])

  await store(page, 'command', 'accountCategories', 'createAccountCategory', category)
  await hide()
  await expect
    .poll(() => readFolder(page, 'Backups'))
    .toEqual([expect.stringMatching(/^Household \d{4}-\d{2}-\d{2}\.plens$/)])
  await expect.poll(browserBackups).toBe(1)
  // Hidden again with no change since: no second backup.
  await hide()
  await page.waitForTimeout(500)
  expect(await browserBackups()).toBe(1)
})

test('turning encryption on offers to delete the unencrypted backups, and the saved file holds no plaintext', async ({
  page,
}) => {
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  const marker = 'PLAINTEXT-MARKER-E2E'
  await store(page, 'command', 'accountCategories', 'createAccountCategory', { ...category, name: marker })
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
  await plensMenu(page, 'File settings…')
  await expect(page.getByTestId('settings-backups').locator('li')).toHaveCount(1)
  await page.getByRole('button', { name: 'Turn on encryption…' }).click()
  await page.getByLabel('New password', { exact: true }).fill('battery staple')
  await page.getByLabel('Confirm new password').fill('battery staple')
  await page.getByRole('button', { name: 'Set password' }).click()
  await page.getByLabel('I have saved the recovery key').check()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('This browser keeps 1 backup of this file from before encryption')).toBeVisible()
  await page.getByRole('button', { name: 'Delete them' }).click()
  await expect(page.getByTestId('settings-backups')).toHaveText('None yet.')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved')
  const bytes = new Uint8Array((await readDiskBytes(page, 'Household.plens')) ?? [])
  expect(new TextDecoder('latin1').decode(bytes)).not.toContain(marker)
})

test('File settings: a new password and a new recovery key replace the old ones', async ({ page }) => {
  test.setTimeout(90_000)
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  const oldWords = await createFile(page, 'correct horse')
  await plensMenu(page, 'File settings…')
  await page.getByRole('button', { name: 'Change password…' }).click()
  await expect(page.getByText('The recovery key keeps working with the new password.')).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('battery staple')
  await page.getByLabel('Confirm new password').fill('battery staple')
  await page.getByRole('button', { name: 'Set password' }).click()
  await expect(page.getByText('Password changed')).toBeVisible({ timeout: 20_000 })

  await page.getByRole('button', { name: 'New recovery key…' }).click()
  await page.getByRole('button', { name: 'Create new key' }).click()
  const list = page.getByTestId('recovery-words')
  await expect(list.locator('li')).toHaveCount(24, { timeout: 20_000 })
  const newWords = (await list.locator('li').allTextContents()).map((t) => t.replace(/^\d+\.\s*/, '').trim())
  expect(newWords).not.toEqual(oldWords)
  await page.getByLabel('I have saved the recovery key').check()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('status-plens')).toHaveText('Household.plens • Saved')
  await plensMenu(page, 'Close file')

  // The old password and the old key no longer open it; the new password does.
  await openFile(page, 'correct horse')
  await expect(page.getByText('That password is not right. Try again.')).toBeVisible()
  await page.getByRole('button', { name: 'Forgot the password? Use the recovery key' }).click()
  await page.getByLabel('Recovery key').fill(oldWords.join(' '))
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByText("Those words aren't this file's recovery key.")).toBeVisible()
  await page.getByRole('button', { name: 'Forgot the password? Use the recovery key' }).click()
  await page.getByLabel('Recovery key').fill(newWords.join(' '))
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible({ timeout: 20_000 })
})

test('a failed write to the backup folder is reported, and kept for Copy diagnostics', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await installFsaMock(page)
  await page.goto('/?e2e&autosaveMs=300')
  await createFile(page, undefined)
  await setPickers(page, {})
  await plensMenu(page, 'File settings…')
  await page.getByRole('button', { name: 'Choose backup folder…' }).click()
  await expect(page.getByTestId('settings-backup-folder')).toContainText('“Backups”')
  await page.keyboard.press('Escape')

  // The drive the folder is on is full.
  await page.evaluate(() => {
    ;(window as unknown as { __fsa: { failFolder: boolean } }).__fsa.failFolder = true
  })
  await store(page, 'command', 'accountCategories', 'createAccountCategory', category)
  await plensMenu(page, 'Close file')
  await expect(page.getByText('The backup of Household.plens failed: The drive is full.')).toBeVisible()
  // No empty copy is left to stand for today's.
  expect(await readFolder(page, 'Backups')).toEqual([])

  // In-app navigation keeps the error log (a reload would clear it).
  await page.evaluate(() => {
    location.hash = '#/help/about'
  })
  await page.getByRole('button', { name: 'Copy diagnostics' }).click()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toContain('Backing up: The drive is full.')
})
