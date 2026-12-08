import { expect, test } from 'bun:test'
import { diagnosticsReport, scrub } from '@/app/diagnostics.ts'

// P10.6 [FR-HLP-12, FR-PRD-6]: "copy diagnostics" contains the version, rule table years, browser and recent errors,
// and no household data.

const household = {
  names: ['Jordan', 'Casey', 'Mia', 'Our family.plens', 'Checking at First Bank'],
  amounts: ['$12,345.67', '$400', '84,000', '1250.50'],
  dates: ['2026-11-15', '2031-06'],
  email: 'someone@example.com',
}

test('the report has the version, rule tables, browser and errors', () => {
  const r = diagnosticsReport({
    version: '26.12.08.08.09',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0',
    errors: [{ at: '2026-11-15T10:00:00', message: 'TypeError: x is undefined' }],
  })
  expect(r).toContain('ProvisionLens 26.12.08.08.09')
  expect(r).toMatch(/Rule tables: IRS tax \d{4}, IRS limits \d{4}, SSA COLA \d{4}, Medicare \d{4}, SC \d{4}/)
  expect(r).toContain('Browser: Mozilla/5.0')
  expect(r).toContain('TypeError: x is undefined')
})

test('errors that mention household data are scrubbed of it', () => {
  const messages = [
    `Could not open ${household.names[3]}: the file is locked`,
    `The plan wasn't saved: “${household.names[0]} and ${household.names[1]}” already exists`,
    `Goal "${household.names[2]}’s college" needs ${household.amounts[0]} by ${household.dates[1]}`,
    `Balance check on 'Checking at First Bank' differs by ${household.amounts[1]} on ${household.dates[0]}`,
    `Import of 84,000 rows from ${household.email} failed after 1250.50 ms`,
  ]
  const r = diagnosticsReport({
    version: '26.12.08.08.09',
    userAgent: 'Test',
    errors: messages.map((m) => ({ at: 'T', message: m })),
  })
  for (const leak of [...household.names, ...household.amounts, ...household.dates, household.email])
    expect([leak, r.includes(leak)]).toEqual([leak, false])
  // What's left still says what kind of error it was.
  expect(r).toContain('Could not open ‹file›: the file is locked')
  expect(scrub('Balance check differs by $400')).toBe('Balance check differs by ‹amount›')
})
