import { useState } from 'react'
import { Markdown } from '@/help/markdown.tsx'
import { HELP_SECTIONS, helpDoc, helpDocs, searchHelp } from '@/help/registry.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { PageHeader } from '../PageHeader.tsx'

// Help [FR-HLP-10, D: OQ-HLP-2, D: OQ-HLP-5]: every help page by section, searchable by title and text, bundled with
// the app. The Stewardship section is optional (a display setting).

export function HelpPage() {
  const [query, setQuery] = useState('')
  const stewardship = useSettings((s) => s.stewardship)
  const docs = helpDocs()
  const hits = query.trim() ? searchHelp(query) : null
  return (
    <div className="flex max-w-5xl flex-col gap-4 p-4">
      <PageHeader title="Help" description="How to use ProvisionLens. Press F1 on any page for that page’s help." />
      <input
        aria-label="Search help"
        placeholder="Search help (title and text)"
        className="h-8 max-w-md rounded-md border bg-background px-2 text-sm"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {hits ? (
        <ul className="grid gap-1" aria-label="Help search results">
          {hits.length === 0 && <li className="text-muted-foreground text-sm">Nothing matches.</li>}
          {hits.map((d) => (
            <li key={d.slug}>
              <a href={`#/help/${d.slug}`} className="text-brand hover:underline">
                {d.title}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {HELP_SECTIONS.filter((s) => !s.optional || stewardship).map((s) => (
            <section key={s.id} aria-label={s.label} className="grid content-start gap-1">
              <h3 className="font-semibold text-sm">{s.label}</h3>
              <ul className="grid gap-0.5 text-sm">
                {docs
                  .filter((d) => d.section === s.id)
                  .sort((a, b) => a.title.localeCompare(b.title))
                  .map((d) => (
                    <li key={d.slug}>
                      <a href={`#/help/${d.slug}`} className="text-brand hover:underline">
                        {d.title}
                      </a>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

export function HelpDocPage({ slug }: { slug: string }) {
  const doc = helpDoc(slug)
  return (
    <div className="flex max-w-4xl flex-col gap-3 p-4">
      <nav aria-label="Breadcrumb" className="text-muted-foreground text-xs">
        <a href="#/help" className="hover:underline">
          Help
        </a>
      </nav>
      {doc ? <Markdown source={doc.body} /> : <p className="text-sm">There’s no help page called “{slug}”.</p>}
    </div>
  )
}
