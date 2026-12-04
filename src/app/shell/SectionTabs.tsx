import { Link, useRouterState } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { Fragment } from 'react'
import { SavedViewLink, useSavedViews } from '@/app/components/report/SavedViews.tsx'
import { sectionOf, sections } from '@/app/sections.ts'
import { tabHue } from '@/app/theme/tokens.ts'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

// Top tabs, one per section [FR-UI-20, D: OQ-UI-5, D: OQ-UI-14]. Clicking a tab opens the section's main page; its
// arrow opens a menu of the section's pages, and of the report views saved and pinned to it [FR-RPT-7].

export function SectionTabs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const current = sectionOf(pathname)
  const pinned = useSavedViews().filter((v) => v.pinMenu)
  return (
    <nav aria-label="Sections" className="flex items-stretch gap-0.5 self-stretch pt-1">
      {sections.map((section) => {
        const active = section.id === current.id
        const views = pinned.filter((v) => sectionOf(v.path).id === section.id)
        // A section's pages show their icons [FR-UI-21]; a page without one keeps its label in line with the rest.
        const withIcons = section.pages.some((p) => p.icon)
        return (
          <div
            key={section.id}
            className={cn(
              'flex items-center rounded-t-md border-y-2',
              active ? 'bg-background text-foreground' : 'bg-muted text-foreground/75 hover:text-foreground',
            )}
            // Each tab has a quiet hue (the timeline phases' hues, and its own for the others) [FR-UI-29, D: OQ-UI-9]:
            // under the tab, or over it when it's active. Both borders are always there, so the label doesn't move
            // when the tab is selected.
            style={{
              borderTopColor: active ? tabHue[section.id] : 'transparent',
              borderBottomColor: active ? 'transparent' : tabHue[section.id],
            }}
          >
            <Link
              to={section.to as '/'}
              aria-current={active ? 'page' : undefined}
              data-section={section.id}
              className="rounded-tl-md px-2 py-1 font-medium text-sm focus-visible:outline-2 focus-visible:outline-ring"
            >
              {section.label}
            </Link>
            {section.pages.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`${section.label} pages`}
                  className="rounded-tr-md py-1 pr-1 pl-0.5 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <ChevronDown className="size-3.5" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  {section.pages.map((page, i) => (
                    <Fragment key={page.to}>
                      {page.group && page.group !== section.pages[i - 1]?.group && (
                        <DropdownMenuLabel className="text-muted-foreground text-xs">{page.group}</DropdownMenuLabel>
                      )}
                      <DropdownMenuItem asChild>
                        <Link to={page.to as '/'}>
                          {page.icon ? (
                            <page.icon className="size-4 text-muted-foreground" aria-hidden />
                          ) : (
                            withIcons && <span className="size-4 shrink-0" aria-hidden />
                          )}
                          {page.label}
                        </Link>
                      </DropdownMenuItem>
                    </Fragment>
                  ))}
                  {views.length > 0 && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="text-muted-foreground text-xs">Saved views</DropdownMenuLabel>
                      {views.map((v) => (
                        <DropdownMenuItem key={v.id} asChild>
                          <SavedViewLink view={v} className="" />
                        </DropdownMenuItem>
                      ))}
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )
      })}
    </nav>
  )
}
