// CSV as banks export it [FR-IMP-1]: RFC 4180 quoting (quoted fields may hold the delimiter, quotes doubled as
// "", and line breaks), any of CRLF, LF or CR line ends, and an optional byte-order mark. Each row keeps the line
// number it starts on, so errors can name it [FR-IMP-5].

export interface CsvRow {
  /** 1-based line number in the file where the row starts. */
  line: number
  fields: string[]
}

export class CsvError extends Error {
  readonly line: number
  constructor(line: number, message: string) {
    super(`Line ${line}: ${message}`)
    this.line = line
  }
}

export function parseCsv(text: string, delimiter = ','): CsvRow[] {
  const rows: CsvRow[] = []
  let field = ''
  let fields: string[] = []
  let line = 1
  let rowLine = 1
  let quoted = false
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  const endRow = () => {
    fields.push(field)
    // Blank lines are skipped.
    if (!(fields.length === 1 && fields[0]!.trim() === '')) rows.push({ line: rowLine, fields })
    fields = []
    field = ''
  }
  for (; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) line++
        field += c
      }
      continue
    }
    if (c === '"' && field.trim() === '') {
      quoted = true
      field = ''
    } else if (c === delimiter) {
      fields.push(field)
      field = ''
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++
      endRow()
      line++
      rowLine = line
    } else {
      field += c
    }
  }
  if (quoted) throw new CsvError(rowLine, 'a quoted field never ends (a " is missing).')
  if (field !== '' || fields.length > 0) endRow()
  return rows
}
