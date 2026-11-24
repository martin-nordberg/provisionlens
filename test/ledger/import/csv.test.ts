import { describe, expect, test } from 'bun:test'
import { applyMapping, type CsvMapping, parseBankAmount, parseBankDate } from '@/ledger/import/csv/mapping.ts'
import { CsvError, parseCsv } from '@/ledger/import/csv/parseCsv.ts'

// FR-IMP-1, FR-IMP-4, FR-IMP-5, D: OQ-IMP-4: bank CSV files through a saved column mapping.

describe('parsing CSV', () => {
  test('quotes, doubled quotes, delimiters and line breaks inside quotes, CRLF and a BOM', () => {
    const text = '﻿Date,Description,Amount\r\n01/02/2025,"Smith, J ""Jr""",-12.50\r\n01/03/2025,"Two\nlines",5\r\n'
    expect(parseCsv(text)).toEqual([
      { line: 1, fields: ['Date', 'Description', 'Amount'] },
      { line: 2, fields: ['01/02/2025', 'Smith, J "Jr"', '-12.50'] },
      { line: 3, fields: ['01/03/2025', 'Two\nlines', '5'] },
    ])
  })

  test('blank lines are skipped but still counted, and other delimiters work', () => {
    expect(parseCsv('a;b\n\nc;d', ';')).toEqual([
      { line: 1, fields: ['a', 'b'] },
      { line: 3, fields: ['c', 'd'] },
    ])
  })

  test('an unterminated quote names the line it starts on', () => {
    expect(() => parseCsv('a,b\n"open,c\nd')).toThrow(new CsvError(2, 'a quoted field never ends (a " is missing).'))
  })
})

describe('bank dates and amounts', () => {
  test('dates in each format; two-digit years are 20xx; impossible dates are refused', () => {
    expect(parseBankDate('03/04/2025', 'mdy')).toBe('2025-03-04')
    expect(parseBankDate('03/04/2025', 'dmy')).toBe('2025-04-03')
    expect(parseBankDate('2025-3-4', 'mdy')).toBe('2025-03-04')
    expect(parseBankDate('3/4/25', 'mdy')).toBe('2025-03-04')
    expect(parseBankDate('02/30/2025', 'mdy')).toBeNull()
    expect(parseBankDate('soon', 'mdy')).toBeNull()
  })

  test('amounts with dollar signs, thousands, minus signs, parentheses and trailing minus', () => {
    expect(parseBankAmount('$1,234.56')).toBe(123_456)
    expect(parseBankAmount('-12.5')).toBe(-1_250)
    expect(parseBankAmount('(12.00)')).toBe(-1_200)
    expect(parseBankAmount('12.00-')).toBe(-1_200)
    expect(parseBankAmount('+7')).toBe(700)
    expect(parseBankAmount('.99')).toBe(99)
    expect(parseBankAmount('')).toBeNull()
    expect(parseBankAmount('12.345')).toBeNaN()
    expect(parseBankAmount('abc')).toBeNaN()
  })
})

const bank: CsvMapping = {
  name: 'First Bank',
  delimiter: ',',
  headerRows: 1,
  date: 0,
  description: 1,
  amount: { kind: 'single', column: 2, deposits: 'positive' },
  dateFormat: 'mdy',
}

describe('applying a mapping', () => {
  test('rows become import rows; the bank date is both posted and cleared date', () => {
    const r = applyMapping('Date,Desc,Amt\n01/05/2025,Corner Grocer,-50.00\n01/15/2025,ACME PAYROLL,2587.50\n', bank)
    expect(r).toEqual({
      ok: true,
      rows: [
        {
          line: 2,
          clearedDate: '2025-01-05',
          postDate: '2025-01-05',
          description: 'Corner Grocer',
          code: '',
          amount: -5_000,
        },
        {
          line: 3,
          clearedDate: '2025-01-15',
          postDate: '2025-01-15',
          description: 'ACME PAYROLL',
          code: '',
          amount: 258_750,
        },
      ],
    })
  })

  test('a transaction date column becomes the posted date [FR-IMP-4]; memo and check number come along', () => {
    const mapping: CsvMapping = { ...bank, transactionDate: 3, memo: 4, checkNumber: 5 }
    const r = applyMapping('h\n01/05/2025,Check,-80,01/02/2025,rent,1043\n', mapping)
    expect(r).toMatchObject({
      ok: true,
      rows: [{ postDate: '2025-01-02', clearedDate: '2025-01-05', description: 'Check rent', code: '1043' }],
    })
  })

  test('money in and money out columns, and card files that show charges as positive', () => {
    const split: CsvMapping = { ...bank, amount: { kind: 'split', moneyOut: 2, moneyIn: 3 } }
    expect(applyMapping('h\n01/05/2025,Coffee,4.50,\n01/06/2025,Refund,,10\n', split)).toMatchObject({
      ok: true,
      rows: [{ amount: -450 }, { amount: 1_000 }],
    })
    const card: CsvMapping = { ...bank, amount: { kind: 'single', column: 2, deposits: 'negative' } }
    expect(applyMapping('h\n01/05/2025,Coffee,4.50\n01/06/2025,Payment,-100\n', card)).toMatchObject({
      ok: true,
      rows: [{ amount: -450 }, { amount: 10_000 }],
    })
  })

  test('all or nothing: every bad line is named, and nothing comes through [FR-IMP-5]', () => {
    const r = applyMapping('h\n01/05/2025,Good,-1\n13/45/2025,Bad date,-2\n01/07/2025,,abc\n', bank)
    expect(r).toEqual({
      ok: false,
      errors: [
        { line: 3, message: '“13/45/2025” isn’t a date in the chosen format' },
        { line: 4, message: '“abc” isn’t an amount; the description is blank' },
      ],
    })
  })

  test('an empty file is an error', () => {
    expect(applyMapping('Date,Desc,Amt\n', bank)).toEqual({
      ok: false,
      errors: [{ line: 1, message: 'the file has no transactions.' }],
    })
  })
})
