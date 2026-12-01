import { useRouterState } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { useState } from 'react'
import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/help/markdown.tsx'
import { helpDoc, pageSlug, searchHelp } from '@/help/registry.ts'

// Page help in a side panel [FR-HLP-8]: the help button (and F1) opens the current page's help beside the page,
// without leaving it, with search over every help page and a link to open it in Help.

type HelpState = { open: boolean; slug: string | null; set(patch: Partial<Omit<HelpState, 'set'>>): void }

export const useHelpPanel = create<HelpState>()((set) => ({ open: false, slug: null, set: (patch) => set(patch) }))

/** Opens the panel on the current page's help (or closes it if it's showing that already). */
export function togglePageHelp(pathname: string) {
  const { open, slug, set } = useHelpPanel.getState()
  const page = pageSlug(pathname)
  if (open && slug === page) set({ open: false })
  else set({ open: true, slug: page })
}

export function HelpPanel() {
  const open = useHelpPanel((s) => s.open)
  const slug = useHelpPanel((s) => s.slug)
  const set = useHelpPanel((s) => s.set)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [query, setQuery] = useState('')
  if (!open) return null
  const doc = helpDoc(slug ?? pageSlug(pathname))
  const hits = query.trim() ? searchHelp(query).slice(0, 12) : []
  return (
    <aside
      aria-label="Page help"
      className="no-print flex w-96 shrink-0 flex-col gap-2 overflow-y-auto border-l bg-background p-3"
      data-testid="help-panel"
    >
      <div className="flex items-center gap-2">
        <input
          aria-label="Search help"
          placeholder="Search help"
          className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Close help"
          onClick={() => set({ open: false })}
        >
          <X className="size-4" />
        </Button>
      </div>
      {hits.length > 0 ? (
        <ul className="grid gap-1 text-sm" aria-label="Help search results">
          {hits.map((h) => (
            <li key={h.slug}>
              <button
                type="button"
                className="text-left text-brand hover:underline"
                onClick={() => {
                  set({ slug: h.slug })
                  setQuery('')
                }}
              >
                {h.title}
              </button>
            </li>
          ))}
        </ul>
      ) : doc ? (
        <>
          <Markdown source={doc.body} />
          <a href={`#/help/${doc.slug}`} className="text-brand text-xs hover:underline">
            Open in Help
          </a>
        </>
      ) : (
        <p className="text-muted-foreground text-sm" data-testid="help-missing">
          There’s no help for this page yet.
        </p>
      )}
    </aside>
  )
}
