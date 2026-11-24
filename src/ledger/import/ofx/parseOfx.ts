import type { LineError } from '@/ledger/import/csv/mapping.ts'
import type { ImportRow } from '@/ledger/import/importRows.ts'

// OFX and QFX bank and card statements [FR-IMP-1, FR-IMP-2]: both OFX 1.x (SGML, where leaf elements have no
// closing tag) and OFX 2.x (XML). Each <STMTTRN> becomes an import row, keyed by its FITID so a re-import finds
// every transaction as a duplicate. OFX amounts are from the account holder's side (a deposit or card payment is
// positive), the same convention as ImportRow. DTPOSTED is the bank's date (the cleared date) and DTUSER, when
// present, the transaction date [FR-IMP-4]. All or nothing: any bad transaction fails the file, naming its line
// [FR-IMP-5].

/** True when the text looks like an OFX or QFX file. */
export function isOfx(text: string): boolean {
  const head = text.slice(0, 2000).toUpperCase()
  return head.includes('OFXHEADER') || head.includes('<OFX>')
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
function decode(text: string): string {
  return text
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e.startsWith('#x') || e.startsWith('#X')) return String.fromCodePoint(Number.parseInt(e.slice(2), 16))
      if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)))
      return entities[e.toLowerCase()] ?? m
    })
    .trim()
}

/** A leaf element's value inside a block (SGML or XML). */
function leaf(block: string, tag: string): string | undefined {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block)
  return m ? decode(m[1]!) : undefined
}

/** OFX date-time (YYYYMMDD[HHMMSS[.XXX]][[+-]TZ[:name]]) to an ISO date; null if it isn't one. */
export function parseOfxDate(text: string | undefined): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(text ?? '')
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null
  return date.toISOString().slice(0, 10)
}

/** OFX amount ("-12.34", "1234.5", "+7", some banks use a comma for the decimal) to cents; null if invalid. */
function parseOfxAmount(text: string | undefined): number | null {
  const t = (text ?? '').trim().replace(',', '.')
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null
  const negative = t.startsWith('-')
  const [whole = '0', frac = ''] = t.replace(/^[+-]/, '').split('.')
  if (frac.length > 2 && /[1-9]/.test(frac.slice(2))) return null
  const cents = Number(whole || '0') * 100 + Number(frac.slice(0, 2).padEnd(2, '0'))
  return negative && cents !== 0 ? -cents : cents
}

export function parseOfx(text: string): { ok: true; rows: ImportRow[] } | { ok: false; errors: LineError[] } {
  const rows: ImportRow[] = []
  const errors: LineError[] = []
  const blocks = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi
  for (let m = blocks.exec(text); m; m = blocks.exec(text)) {
    const block = m[1]!
    const line = text.slice(0, m.index).split(/\r\n|\r|\n/).length
    const problems: string[] = []
    const cleared = parseOfxDate(leaf(block, 'DTPOSTED'))
    if (!cleared) problems.push(`DTPOSTED “${leaf(block, 'DTPOSTED') ?? ''}” isn’t a date`)
    const user = leaf(block, 'DTUSER')
    const posted = user ? parseOfxDate(user) : cleared
    if (user && !posted) problems.push(`DTUSER “${user}” isn’t a date`)
    const amount = parseOfxAmount(leaf(block, 'TRNAMT'))
    if (amount === null) problems.push(`TRNAMT “${leaf(block, 'TRNAMT') ?? ''}” isn’t an amount`)
    const name = leaf(block, 'NAME') ?? leaf(block, 'PAYEE') ?? ''
    const memo = leaf(block, 'MEMO') ?? ''
    const description = (memo && !name.toLowerCase().includes(memo.toLowerCase()) ? `${name} ${memo}` : name || memo)
      .replace(/\s+/g, ' ')
      .trim()
    if (!description) problems.push('it has no NAME or MEMO')
    const fitId = leaf(block, 'FITID')
    if (problems.length > 0) {
      errors.push({ line, message: problems.join('; ') })
      continue
    }
    rows.push({
      line,
      clearedDate: cleared!,
      postDate: [posted!, cleared!].sort()[0]!,
      description: description.slice(0, 200),
      code: (leaf(block, 'CHECKNUM') ?? '').slice(0, 20),
      amount: amount!,
      ...(fitId ? { fitId: fitId.slice(0, 100) } : {}),
    })
  }
  if (errors.length > 0) return { ok: false, errors }
  if (rows.length === 0) return { ok: false, errors: [{ line: 1, message: 'the file has no transactions.' }] }
  return { ok: true, rows }
}
