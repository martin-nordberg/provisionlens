import { z } from 'zod'
import { type CsvRow, parseCsv } from '@/ledger/import/csv/parseCsv.ts'
import type { ImportRow } from '@/ledger/import/importRows.ts'

// A column mapping for one institution's CSV export [FR-IMP-1, D: OQ-IMP-4]: which columns hold the date, the
// description and the amount, and how dates and signs are written. Other apps' exports (YNAB, Monarch,
// spreadsheets) come in the same way. Applying a mapping is all or nothing: any bad line fails the whole file with
// every bad line named [FR-IMP-5].

export const dateFormats = ['ymd', 'mdy', 'dmy'] as const
export type DateFormat = (typeof dateFormats)[number]

export const csvMappingSchema = z.strictObject({
  /** The institution, e.g. "First Bank checking". */
  name: z.string().trim().min(1).max(100),
  delimiter: z.enum([',', ';', '\t']),
  /** Rows before the data (a header row, or more). */
  headerRows: z.int().min(0).max(20),
  /** The bank's date (it clears on this date) [FR-IMP-4]. */
  date: z.int().min(0),
  /** A separate transaction date, if the file has one: it becomes the posted date [FR-IMP-4]. */
  transactionDate: z.int().min(0).optional(),
  description: z.int().min(0),
  /** Extra text appended to the description. */
  memo: z.int().min(0).optional(),
  checkNumber: z.int().min(0).optional(),
  amount: z.discriminatedUnion('kind', [
    /** One signed column. `deposits` says whether money in is positive (most banks) or negative (some card exports). */
    z.strictObject({ kind: z.literal('single'), column: z.int().min(0), deposits: z.enum(['positive', 'negative']) }),
    /** Two columns: money out and money in, each a positive number or blank. */
    z.strictObject({ kind: z.literal('split'), moneyOut: z.int().min(0), moneyIn: z.int().min(0) }),
  ]),
  dateFormat: z.enum(dateFormats),
})

export type CsvMapping = z.infer<typeof csvMappingSchema>

/** Parses a date in the mapping's format to ISO; null if it isn't one. Two-digit years are 20xx. */
export function parseBankDate(text: string, format: DateFormat): string | null {
  const t = text.trim()
  let y: number
  let m: number
  let d: number
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t)
  if (iso) {
    ;[y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
  } else {
    const parts = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})/.exec(t)
    if (!parts) return null
    const [a, b, c] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
    if (format === 'ymd') [y, m, d] = [a, b, c]
    else if (format === 'mdy') [m, d, y] = [a, b, c]
    else [d, m, y] = [a, b, c]
    if (y < 100) y += 2000
  }
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  return date.toISOString().slice(0, 10)
}

/** Parses "1,234.56", "$1,234.56", "-12.00", "(12.00)" or "12.00-" to cents; null if blank, NaN if not a number. */
export function parseBankAmount(text: string): number | null {
  let t = text.trim().replace(/[$\s]/g, '').replace(/,/g, '')
  if (t === '') return null
  let negative = false
  if (/^\(.*\)$/.test(t)) {
    negative = true
    t = t.slice(1, -1)
  }
  if (t.endsWith('-')) {
    negative = !negative
    t = t.slice(0, -1)
  }
  if (t.startsWith('-')) {
    negative = !negative
    t = t.slice(1)
  } else if (t.startsWith('+')) {
    t = t.slice(1)
  }
  if (!/^\d+(\.\d{1,2})?$|^\.\d{1,2}$/.test(t)) return Number.NaN
  const [whole = '0', frac = ''] = t.split('.')
  const cents = Number(whole || '0') * 100 + Number(frac.padEnd(2, '0'))
  return negative ? -cents : cents
}

export interface LineError {
  line: number
  message: string
}

/** The file's rows as import rows, or every line's errors (nothing imports unless every line is good). */
export function applyMapping(
  text: string,
  mapping: CsvMapping,
): { ok: true; rows: ImportRow[] } | { ok: false; errors: LineError[] } {
  let csv: CsvRow[]
  try {
    csv = parseCsv(text, mapping.delimiter)
  } catch (err) {
    const e = err as { line?: number; message: string }
    return { ok: false, errors: [{ line: e.line ?? 1, message: e.message.replace(/^Line \d+: /, '') }] }
  }
  const rows: ImportRow[] = []
  const errors: LineError[] = []
  for (const row of csv.slice(mapping.headerRows)) {
    const cell = (i: number | undefined) => (i === undefined ? '' : (row.fields[i] ?? '').trim())
    const problems: string[] = []
    const cleared = parseBankDate(cell(mapping.date), mapping.dateFormat)
    if (!cleared) problems.push(`“${cell(mapping.date)}” isn’t a date in the chosen format`)
    let posted = cleared
    if (mapping.transactionDate !== undefined && cell(mapping.transactionDate) !== '') {
      posted = parseBankDate(cell(mapping.transactionDate), mapping.dateFormat)
      if (!posted) problems.push(`“${cell(mapping.transactionDate)}” isn’t a date in the chosen format`)
    }
    let amount: number | null = null
    if (mapping.amount.kind === 'single') {
      const a = parseBankAmount(cell(mapping.amount.column))
      if (a === null || Number.isNaN(a)) problems.push(`“${cell(mapping.amount.column)}” isn’t an amount`)
      else amount = mapping.amount.deposits === 'positive' ? a : -a
    } else {
      const out = parseBankAmount(cell(mapping.amount.moneyOut))
      const into = parseBankAmount(cell(mapping.amount.moneyIn))
      if (Number.isNaN(out) || Number.isNaN(into)) problems.push('the money in or money out column isn’t an amount')
      else if (out === null && into === null) problems.push('both money in and money out are blank')
      else amount = (into ?? 0) - Math.abs(out ?? 0)
    }
    const description = [cell(mapping.description), cell(mapping.memo)].filter(Boolean).join(' ').replace(/\s+/g, ' ')
    if (!description) problems.push('the description is blank')
    if (problems.length > 0) {
      errors.push({ line: row.line, message: problems.join('; ') })
      continue
    }
    rows.push({
      line: row.line,
      clearedDate: cleared!,
      // A transaction is posted on or before it clears (ISO dates sort as text).
      postDate: [posted!, cleared!].sort()[0]!,
      description: description.slice(0, 200),
      code: cell(mapping.checkNumber).slice(0, 20),
      amount: amount!,
    })
  }
  if (errors.length > 0) return { ok: false, errors }
  if (rows.length === 0) return { ok: false, errors: [{ line: 1, message: 'the file has no transactions.' }] }
  return { ok: true, rows }
}

/** The file's first rows, for choosing columns. */
export function previewCsv(text: string, delimiter: CsvMapping['delimiter'], rows = 6): string[][] {
  try {
    return parseCsv(text, delimiter)
      .slice(0, rows)
      .map((r) => r.fields)
  } catch {
    return []
  }
}
