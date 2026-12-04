import { Link, useRouterState } from '@tanstack/react-router'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { pageAt, pageIcon } from '@/app/sections.ts'
import { Breadcrumbs, type Crumb } from '@/app/shell/Breadcrumbs.tsx'

/**
 * A page's title row, with the drill-down trail above it when there is one [FR-UI-22]. The page's icon (from its
 * entry in sections.ts, or `icon`) goes left of the title, as on its tile [FR-UI-21].
 */
export function PageHeader({
  title,
  description,
  trail,
  actions,
  icon,
  parent,
}: {
  title: string
  description?: string
  trail?: Crumb[]
  actions?: React.ReactNode
  /** For a page whose route isn't in sections.ts, such as one account's register. */
  icon?: LucideIcon
  /** The page this one belongs to, shown before the title as "<icon> Parent › Title" with a link back to it. */
  parent?: { label: string; to: string }
}) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const Icon = icon ?? pageIcon(path)
  return (
    <header className="mb-3 flex flex-wrap items-end gap-3">
      <div className="min-w-0">
        {trail && trail.length > 0 && <Breadcrumbs trail={trail} current={title} />}
        {parent ? (
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-base text-brand">
            {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
            <Link to={parent.to as '/'} className="hover:underline">
              {parent.label}
            </Link>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <h2 className="font-semibold text-base">{title}</h2>
          </div>
        ) : (
          <h2 className="flex items-center gap-1.5 font-semibold text-base">
            {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
            {title}
          </h2>
        )}
        {description && <p className="text-muted-foreground text-xs">{description}</p>}
      </div>
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </header>
  )
}

/** The title row of the page at the current route, with its label and description from sections.ts. */
export function CurrentPageHeader({ actions }: { actions?: React.ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const page = pageAt(path)
  if (!page) return null
  return <PageHeader title={page.label} description={page.description} actions={actions} />
}
