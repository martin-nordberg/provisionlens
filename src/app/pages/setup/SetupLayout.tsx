import { Link, Navigate, Outlet, useRouterState } from '@tanstack/react-router'
import { CircleCheck, CircleDashed } from 'lucide-react'
import { useEffect } from 'react'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useRoleProblemCount } from '@/app/ledger/ledgerData.ts'
import { cn } from '@/lib/utils'
import { useUi } from '@/state/uiStore.ts'
import { NoFilePage } from '../home/NoPlensFile.tsx'
import { DEFAULT_SETUP_ITEM, SETUP_GROUPS, SETUP_ITEMS, setupItemAt } from './setupItems.ts'

// Setup [FR-UI-19]: everything that describes the household and the file, in one tab. A grouped list of items on the
// left (the layout of ssmodel's Setup view) and the chosen item on the right; each item has its own route.

const SETUP_DESCRIPTION = 'Everything that describes the household and the file.'

export function SetupLayout() {
  const hasFile = usePlensFile((s) => s.file !== null)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const current = setupItemAt(pathname)
  const setLast = useUi((s) => s.setLastSetupItem)
  useEffect(() => {
    if (current) setLast(current.to)
  }, [current, setLast])
  if (!hasFile) return current ? <NoFilePage /> : <NoFilePage title="Setup" description={SETUP_DESCRIPTION} />
  return (
    <div className="flex h-full min-h-0">
      <SetupNav current={current?.id} />
      <main className="min-w-0 flex-1 overflow-auto p-4">
        <Outlet />
      </main>
    </div>
  )
}

/** /setup opens the item last visited this session. */
export function SetupIndex() {
  const last = useUi((s) => s.lastSetupItem)
  return <Navigate to={(last ?? DEFAULT_SETUP_ITEM) as '/setup/file'} replace />
}

/** Which items still need something, by id; an item missing from the map has no check of its own. */
function useIncomplete(): Record<string, boolean> {
  const roleProblems = useRoleProblemCount()
  return { roles: roleProblems > 0 }
}

function SetupNav({ current }: { current: string | undefined }) {
  const incomplete = useIncomplete()
  return (
    <nav aria-label="Setup sections" className="w-52 shrink-0 overflow-auto border-r p-2">
      {SETUP_GROUPS.map((group) => {
        const items = SETUP_ITEMS.filter((i) => i.group === group)
        if (items.length === 0) return null
        return (
          <section key={group} aria-label={group} className="mb-3">
            <h3 className="px-2 pb-0.5 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              {group}
            </h3>
            <ul className="grid gap-0.5">
              {items.map((item) => {
                const check = incomplete[item.id]
                return (
                  <li key={item.id}>
                    <Link
                      to={item.to as '/setup/file'}
                      aria-current={item.id === current ? 'page' : undefined}
                      aria-label={check ? `${item.label} (incomplete)` : undefined}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted',
                        item.id === current && 'bg-muted font-medium',
                      )}
                    >
                      {check === undefined ? (
                        <span className="size-3.5 shrink-0" aria-hidden />
                      ) : check ? (
                        <CircleDashed className="size-3.5 shrink-0 text-destructive" aria-hidden />
                      ) : (
                        <CircleCheck className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      )}
                      {item.label}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </nav>
  )
}
