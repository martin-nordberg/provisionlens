import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { sections } from '@/app/sections.ts'
import { GLOSSARY } from '@/help/glossary.ts'

// P10.5 [FR-HLP-8 to FR-HLP-11, NFR-TEST-18]: every page has its help page, help links resolve, glossary terms exist.
// (The registry itself uses Vite's import.meta.glob; this reads the same files from disk.)

const root = new URL('../../src/help/', import.meta.url).pathname
const files: { path: string; slug: string; body: string }[] = []
for (const dir of readdirSync(root)) {
  const full = join(root, dir)
  if (!statSync(full).isDirectory()) continue
  for (const f of readdirSync(full).filter((x) => x.endsWith('.md'))) {
    const name = f.replace(/\.md$/, '')
    files.push({
      path: `${dir}/${f}`,
      slug: dir === 'pages' ? `page-${name}` : name,
      body: readFileSync(join(full, f), 'utf8'),
    })
  }
}
const generated = ['glossary', 'goal-kinds', 'role-catalog', 'report-catalog', 'rule-tables']
const slugs = new Set([...files.map((f) => f.slug), ...generated])
const pageSlug = (to: string) =>
  to === '/' ? 'page-home' : to.startsWith('/help') ? 'page-help' : `page-${to.slice(1).replace(/\//g, '-')}`

describe('help coverage', () => {
  test('every page in every section has its help page', () => {
    const pages = sections.flatMap((s) => s.pages.map((p) => p.to))
    const missing = pages.filter((to) => !slugs.has(pageSlug(to)))
    expect(missing).toEqual([])
    for (const extra of ['page-goals-goal', 'page-past-register', 'page-onboarding'])
      expect(slugs.has(extra)).toBe(true)
  })

  test('every help page has a title, and its help: links resolve', () => {
    for (const f of files) {
      expect([f.path, /^# .+/m.test(f.body)]).toEqual([f.path, true])
      for (const m of f.body.matchAll(/\]\(help:([a-z0-9-]+)\)/g))
        expect([f.path, slugs.has(m[1]!)]).toEqual([f.path, true])
    }
  })

  test('every glossary term marked in help exists', () => {
    const ids = new Set(GLOSSARY.map((t) => t.id))
    const slug = (s: string) =>
      s
        .toLowerCase()
        .replace(/[’']/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
    for (const f of files)
      for (const m of f.body.matchAll(/\[\[([^\]|]+)/g))
        expect([f.path, m[1], ids.has(slug(m[1]!))]).toEqual([f.path, m[1], true])
  })

  test('a term P15.1 renamed is in the glossary only as a pointer to its new name (U7)', () => {
    const old = ['Nondiscretionary', 'Discretionary', 'Investment accounts', 'Income stream', 'Essential spending']
    for (const t of GLOSSARY.filter((g) => old.includes(g.term)))
      expect([t.term, t.definition.startsWith('Now called')]).toEqual([t.term, true])
    for (const t of ['Needs', 'Wants', 'Override', 'Planned account'])
      expect(GLOSSARY.some((g) => g.term === t)).toBe(true)
  })
})
