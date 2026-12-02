import { Fragment, type ReactNode } from 'react'
import { Term } from '@/app/components/help/Term.tsx'

// A small Markdown renderer for the help pages [FR-HLP-10]: headings, paragraphs, lists, tables, notes (> …), bold,
// italics, code, links (app routes as #/…, help pages as help:slug) and glossary terms ([[term]] or [[term|shown
// text]]). It builds React elements, never HTML strings, so nothing in a page can run as code.

type Block =
  | { kind: 'heading'; level: number; text: string; id: string }
  | { kind: 'para'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'note'; text: string }
  | { kind: 'code'; text: string }

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export function parseBlocks(md: string): Block[] {
  const lines = md.replace(/\r/g, '').split('\n')
  const out: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    if (line.trim() === '') {
      i++
      continue
    }
    if (line.startsWith('```')) {
      const body: string[] = []
      for (i++; i < lines.length && !lines[i]!.startsWith('```'); i++) body.push(lines[i]!)
      i++
      out.push({ kind: 'code', text: body.join('\n') })
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      out.push({ kind: 'heading', level: h[1]!.length, text: h[2]!, id: slugify(h[2]!) })
      i++
      continue
    }
    if (line.startsWith('|')) {
      const rows: string[][] = []
      for (; i < lines.length && lines[i]!.startsWith('|'); i++) {
        const cells = lines[i]!.split('|')
          .slice(1, -1)
          .map((c) => c.trim())
        if (cells.every((c) => /^:?-+:?$/.test(c))) continue
        rows.push(cells)
      }
      out.push({ kind: 'table', head: rows[0] ?? [], rows: rows.slice(1) })
      continue
    }
    if (line.startsWith('> ')) {
      const body: string[] = []
      for (; i < lines.length && lines[i]!.startsWith('>'); i++) body.push(lines[i]!.replace(/^>\s?/, ''))
      out.push({ kind: 'note', text: body.join(' ') })
      continue
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line)
    if (li) {
      const ordered = /\d/.test(li[2]!)
      const items: string[] = []
      for (; i < lines.length; i++) {
        const m = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(lines[i]!)
        if (m) items.push(m[2]!)
        else if (lines[i]!.startsWith('  ') && items.length && lines[i]!.trim())
          items[items.length - 1] += ` ${lines[i]!.trim()}`
        else break
      }
      out.push({ kind: 'list', ordered, items })
      continue
    }
    const body: string[] = []
    for (; i < lines.length && lines[i]!.trim() !== '' && !/^(#|\||> |```|\s*([-*]|\d+\.)\s)/.test(lines[i]!); i++)
      body.push(lines[i]!.trim())
    out.push({ kind: 'para', text: body.join(' ') })
  }
  return out
}

/** Inline Markdown: **bold**, *italic*, `code`, [text](link), [[term]]. */
export function inline(text: string, keyBase = ''): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\))/g
  let last = 0
  let k = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    const t = m[0]
    const key = `${keyBase}${k++}`
    if (t.startsWith('**')) out.push(<strong key={key}>{inline(t.slice(2, -2), key)}</strong>)
    else if (t.startsWith('[[')) {
      const [term, shown] = t.slice(2, -2).split('|') as [string, string | undefined]
      out.push(
        <Term key={key} id={slugify(term)}>
          {shown ?? term}
        </Term>,
      )
    } else if (t.startsWith('[')) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!
      const href = mm[2]!.startsWith('help:') ? `#/help/${mm[2]!.slice(5)}` : mm[2]!
      const external = /^https?:/.test(href)
      out.push(
        <a
          key={key}
          href={href}
          className="text-brand underline underline-offset-2"
          {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
        >
          {inline(mm[1]!, key)}
        </a>,
      )
    } else if (t.startsWith('`'))
      out.push(
        <code key={key} className="rounded bg-muted px-1 text-[0.9em]">
          {t.slice(1, -1)}
        </code>,
      )
    else out.push(<em key={key}>{inline(t.slice(1, -1), key)}</em>)
    last = m.index! + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ source, skipTitle = false }: { source: string; skipTitle?: boolean }) {
  const blocks = parseBlocks(source).filter((b, i) => !(skipTitle && i === 0 && b.kind === 'heading' && b.level === 1))
  return (
    <div className="grid max-w-3xl gap-3 text-sm leading-relaxed" data-testid="help-content">
      {blocks.map((b, i) => {
        const key = `b${i}`
        switch (b.kind) {
          case 'heading': {
            const cls = [
              '',
              'font-semibold text-lg',
              'mt-2 font-semibold text-base',
              'mt-1 font-medium',
              'font-medium',
            ][b.level]
            if (b.level === 1)
              return (
                <h1 key={key} id={b.id} className={cls}>
                  {inline(b.text)}
                </h1>
              )
            if (b.level === 2)
              return (
                <h2 key={key} id={b.id} className={cls}>
                  {inline(b.text)}
                </h2>
              )
            if (b.level === 3)
              return (
                <h3 key={key} id={b.id} className={cls}>
                  {inline(b.text)}
                </h3>
              )
            return (
              <h4 key={key} id={b.id} className={cls}>
                {inline(b.text)}
              </h4>
            )
          }
          case 'para':
            return <p key={key}>{inline(b.text, key)}</p>
          case 'note':
            return (
              <p key={key} className="rounded border-l-4 border-brand bg-muted/40 px-3 py-2">
                {inline(b.text, key)}
              </p>
            )
          case 'code':
            return (
              <pre key={key} className="overflow-auto rounded bg-muted p-2 text-xs">
                {b.text}
              </pre>
            )
          case 'list': {
            const items = b.items.map((it, j) => <li key={keyOf(key, j)}>{inline(it, `${key}-${j}`)}</li>)
            return b.ordered ? (
              <ol key={key} className="ml-5 list-decimal grid gap-1">
                {items}
              </ol>
            ) : (
              <ul key={key} className="ml-5 list-disc grid gap-1">
                {items}
              </ul>
            )
          }
          case 'table':
            return (
              <table key={key} className="w-max max-w-full text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    {b.head.map((c, j) => (
                      <th key={keyOf(key, 'h', j)} className="border-b px-2 py-1">
                        {inline(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, j) => (
                    <tr key={keyOf(key, 'r', j)} className="border-b">
                      {r.map((c, k) => (
                        <td key={keyOf(key, 'r', j, k)} className="px-2 py-1 align-top">
                          {inline(c)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
        }
        return <Fragment key={key} />
      })}
    </div>
  )
}

/** Keys for the parts of a static page (the content never reorders). */
function keyOf(...parts: (string | number)[]): string {
  return parts.join(':')
}

/** The plain text of a page, for search. */
export const plainText = (md: string) =>
  md
    .replace(/\[\[([^\]|]+)(\|([^\]]+))?\]\]/g, (_, a, __, b) => b ?? a)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*`>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
