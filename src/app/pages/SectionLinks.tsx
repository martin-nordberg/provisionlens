import { Link } from '@tanstack/react-router'
import { type PageDef, type SectionId, sections } from '@/app/sections.ts'
import { cn } from '@/lib/utils'

/**
 * A section main page's links to the section's other pages [FR-UI-21], under the same group headings as the tab's
 * menu when the pages have groups.
 */
export function SectionLinks({ section, className }: { section: SectionId; className?: string }) {
  const def = sections.find((s) => s.id === section)!
  const pages = def.pages.filter((p) => p.to !== def.to)
  if (pages.length === 0) return null
  const groups: { name: string | undefined; pages: PageDef[] }[] = []
  for (const p of pages) {
    const last = groups.at(-1)
    if (last && last.name === p.group) last.pages.push(p)
    else groups.push({ name: p.group, pages: [p] })
  }
  return (
    <div className={cn('grid max-w-3xl gap-4', className)}>
      {groups.map((g) =>
        g.name ? (
          <section key={g.name} aria-label={g.name} className="grid gap-2">
            <h3 className="font-medium text-sm">{g.name}</h3>
            <Tiles pages={g.pages} />
          </section>
        ) : (
          <Tiles key={g.pages[0]!.to} pages={g.pages} />
        ),
      )}
    </div>
  )
}

function Tiles({ pages }: { pages: PageDef[] }) {
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {pages.map((p) => (
        <li key={p.to}>
          <Link
            to={p.to as '/'}
            className="block h-full rounded border p-3 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="flex items-center gap-1.5 font-medium">
              {p.icon && <p.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              {p.label}
            </span>
            <span className="block text-muted-foreground text-xs">{p.description}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
