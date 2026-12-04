import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { type PageDef, sections } from '@/app/sections.ts'
import { cn } from '@/lib/utils'

// Past [FR-UI-19, FR-UI-21]: like Setup, a grouped list of the section's pages on the left (the same icons, names and
// groups as the Past tab's menu) and the chosen page on the right. One account's register is outside this layout: its
// title leads back to Registers instead.

const past = sections.find((s) => s.id === 'past')!

export function PastLayout() {
  const hasFile = usePlensFile((s) => s.file !== null)
  const pathname = useRouterState({ select: (s) => s.location.pathname.replace(/(.)\/$/, '$1') })
  // Without a file each page says how to start, as Setup's do.
  if (!hasFile) return <Outlet />
  return (
    // The list sits on the left, or above the page on a narrow screen.
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <PastNav current={pathname} />
      <main className="min-w-0 flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  )
}

function PastNav({ current }: { current: string }) {
  const groups: { name: string | undefined; pages: PageDef[] }[] = []
  for (const p of past.pages) {
    const last = groups.at(-1)
    if (last && last.name === p.group) last.pages.push(p)
    else groups.push({ name: p.group, pages: [p] })
  }
  return (
    <nav
      aria-label="Past pages"
      className="no-print max-h-48 w-full shrink-0 overflow-auto border-b p-2 md:max-h-none md:w-52 md:border-r md:border-b-0"
    >
      {groups.map((g) => (
        <section key={g.name ?? 'top'} aria-label={g.name} className="mb-3">
          {g.name && <h3 className="px-2 pb-0.5 font-medium text-brand text-xs">{g.name}</h3>}
          <ul className="grid gap-0.5">
            {g.pages.map((p) => (
              <li key={p.to}>
                <Link
                  to={p.to as '/past'}
                  aria-current={p.to === current ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted',
                    p.to === current && 'bg-muted font-medium',
                  )}
                >
                  {p.icon ? (
                    <p.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  ) : (
                    <span className="size-4 shrink-0" aria-hidden />
                  )}
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  )
}
