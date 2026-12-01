import { GOAL_KINDS } from '@/app/pages/goals/goalKinds.ts'
import { sections } from '@/app/sections.ts'
import {
  collegeRules,
  federalRules,
  giftRules,
  limitRules,
  medicareRules,
  scRules,
  ssaRules,
} from '@/engine/rules/tables.ts'
import { roleCatalog, roleIds } from '@/ledger/roles/catalog.ts'
import { GLOSSARY } from './glossary.ts'
import { plainText } from './markdown.tsx'

// The help pages [FR-HLP-8, FR-HLP-10, FR-HLP-11, D: OQ-HLP-2, D: OQ-HLP-5]: Markdown files in src/help, bundled
// into the app (so they work offline with the rest of it), plus reference pages generated from the app's own
// catalogs so they never drift: the glossary, goal kinds, roles, reports and rule tables. Each page of the app has a
// page of help, found from its route (pageHelpSlug).

export type HelpSection = 'getting-started' | 'concepts' | 'how-to' | 'pages' | 'reference' | 'about' | 'stewardship'

export const HELP_SECTIONS: { id: HelpSection; label: string; optional?: boolean }[] = [
  { id: 'getting-started', label: 'Getting started' },
  { id: 'concepts', label: 'Concepts' },
  { id: 'how-to', label: 'How-to guides' },
  { id: 'pages', label: 'Pages' },
  { id: 'reference', label: 'Reference' },
  { id: 'about', label: 'FAQ, privacy and releases' },
  { id: 'stewardship', label: 'Stewardship', optional: true },
]

export interface HelpDoc {
  slug: string
  section: HelpSection
  title: string
  body: string
  text: string
}

const files = import.meta.glob('./**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

function fromFile(path: string, body: string): HelpDoc {
  const [, folder = 'about', name = ''] = /^\.\/([^/]+)\/([^/]+)\.md$/.exec(path) ?? []
  const title = /^#\s+(.*)$/m.exec(body)?.[1] ?? name
  const section = (folder === 'pages' ? 'pages' : folder) as HelpSection
  return { slug: folder === 'pages' ? `page-${name}` : name, section, title, body, text: plainText(body) }
}

const generated = (slug: string, section: HelpSection, title: string, body: string): HelpDoc => ({
  slug,
  section,
  title,
  body: `# ${title}\n\n${body}`,
  text: plainText(body),
})

function referenceDocs(): HelpDoc[] {
  const glossary = GLOSSARY.map((t) => `### ${t.term}\n\n${t.definition}`).join('\n\n')
  const kinds = Object.values(GOAL_KINDS)
    .map(
      (k) =>
        `| ${k.label} | ${k.usually === 'working' ? 'Working years' : k.usually === 'retirement' ? 'Retirement' : 'Either'} |`,
    )
    .join('\n')
  const roles = roleIds
    .map((id) => roleCatalog[id])
    .map((r) => `| ${r.label} | ${r.acctType.toLowerCase()} | ${r.planningGroup ?? ''} |`)
    .join('\n')
  const reports = sections
    .flatMap((s) => s.pages.map((p) => `| [${p.label}](help:${pageSlug(p.to)}) | ${s.label} | ${p.description} |`))
    .join('\n')
  const rules = [
    ['Federal income tax (brackets, deductions)', federalRules.latestYear, 'IRS revenue procedures'],
    ['Retirement plan, IRA and HSA limits', limitRules.latestYear, 'IRS notices and revenue procedures'],
    ['Medicare premiums and IRMAA', medicareRules.latestYear, 'CMS'],
    ['Social Security COLAs and wage base', ssaRules.latestColaYear, 'SSA'],
    ['South Carolina income tax', scRules.latestYear, 'SC Department of Revenue, Act 110'],
    ['Gift tax annual exclusion', giftRules.latestYear, 'IRS revenue procedures'],
    ['College cost presets', collegeRules.tableYear, 'College Board, Trends in College Pricing'],
  ]
    .map(([name, year, source]) => `| ${name} | ${year} | ${source} |`)
    .join('\n')
  return [
    generated(
      'glossary',
      'reference',
      'Glossary',
      `Terms marked with a dotted underline in the app link here.\n\n${glossary}`,
    ),
    generated(
      'goal-kinds',
      'reference',
      'Goal kinds',
      `Every goal uses the same model: a cost at a date (once, every few years or yearly), a priority, must-have or nice-to-have, an account that funds it, and how it's saved for. Each kind fills in sensible defaults and its own settings. See [Goals and priorities](help:goals-and-priorities).\n\n| Kind | Usually in |\n|---|---|\n${kinds}`,
    ),
    generated(
      'role-catalog',
      'reference',
      'The role catalog',
      `Every account has a role. Budgets, reports and the plan read roles, never account names. See [Accounts and roles](help:accounts-and-roles).\n\n| Role | Type | Planning group |\n|---|---|---|\n${roles}`,
    ),
    generated(
      'report-catalog',
      'reference',
      'The report catalog',
      `Every page and report, by section.\n\n| Page | Section | What it shows |\n|---|---|---|\n${reports}`,
    ),
    generated(
      'rule-tables',
      'reference',
      'Rule tables and their sources',
      `Tax and benefit rules come from tables in the app, each with its published source. A year past the latest table is projected with inflation, and the warnings panel says so.\n\n| Table | Latest year | Source |\n|---|---|---|\n${rules}`,
    ),
  ]
}

/** The help page for an app route: page-<route>, with dynamic routes folded together. */
export function pageSlug(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/') return 'page-home'
  if (path.startsWith('/help')) return 'page-help'
  if (path.startsWith('/past/register/')) return 'page-past-register'
  if (/^\/goals\/(?!life$)[^/]+$/.test(path)) return 'page-goals-goal'
  return `page-${path.slice(1).replace(/\//g, '-')}`
}

let cache: HelpDoc[] | null = null

export function helpDocs(): HelpDoc[] {
  cache ??= [...Object.entries(files).map(([p, b]) => fromFile(p, b)), ...referenceDocs()]
  return cache
}

export const helpDoc = (slug: string): HelpDoc | undefined => helpDocs().find((d) => d.slug === slug)

/** Pages whose title or text has every word of the query, titles first. */
export function searchHelp(query: string): HelpDoc[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const hits = helpDocs().filter((d) => words.every((w) => `${d.title} ${d.text}`.toLowerCase().includes(w)))
  const inTitle = (d: HelpDoc) => words.every((w) => d.title.toLowerCase().includes(w))
  return hits.sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)) || a.title.localeCompare(b.title))
}
