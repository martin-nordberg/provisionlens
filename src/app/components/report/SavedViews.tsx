import { Link } from '@tanstack/react-router'
import { X } from 'lucide-react'
import type { ComponentProps } from 'react'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { type SavedView, useSettings } from '@/state/settingsStore.ts'

// Saved report views [FR-RPT-7]: listed on the Past page (with a way to delete them), on the Dashboard when pinned there, and
// in their section's menu when pinned there.

/** The open file's saved views. */
export function useSavedViews(): SavedView[] {
  const fileId = usePlensFile((s) => s.file?.fileId)
  const views = useSettings((s) => s.savedViews)
  return fileId ? views.filter((v) => v.fileId === fileId) : []
}

/** A link that opens a saved view. Other props (a menu item's role and handlers) pass through to the link. */
export function SavedViewLink({
  view,
  className,
  ...rest
}: { view: SavedView; className?: string } & Omit<ComponentProps<'a'>, 'href' | 'children'>) {
  return (
    <Link {...rest} to={view.path as '/'} search={view.search as never} className={className ?? 'hover:underline'}>
      {view.name}
    </Link>
  )
}

export function SavedViewsList({ only }: { only?: 'home' }) {
  const views = useSavedViews().filter((v) => only !== 'home' || v.pinHome)
  const all = useSettings((s) => s.savedViews)
  const set = useSettings((s) => s.set)
  if (views.length === 0) return null
  return (
    <section aria-label="Saved views" className="max-w-xl">
      <h3 className="mb-1 font-medium">Saved views</h3>
      <ul className="text-sm">
        {[...views]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((v) => (
            <li key={v.id} className="flex items-center gap-2 border-t py-1">
              <SavedViewLink view={v} />
              {only !== 'home' && (
                <button
                  type="button"
                  className="ml-auto rounded p-0.5 text-muted-foreground hover:text-foreground"
                  aria-label={`Delete the view ${v.name}`}
                  onClick={() => set({ savedViews: all.filter((x) => x.id !== v.id) })}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
      </ul>
    </section>
  )
}
