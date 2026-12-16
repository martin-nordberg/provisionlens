import { Link, Navigate, Outlet, useRouterState } from '@tanstack/react-router'
import { CircleCheck, CircleDashed } from 'lucide-react'
import { useEffect } from 'react'
import { PageIconContext } from '@/app/components/fields.tsx'
import { ExclamationIcon } from '@/app/components/pageIcons.tsx'
import { loadBackupFolder, useBackupFolder } from '@/app/files/backupFolder.ts'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useRoleIssues } from '@/app/ledger/ledgerData.ts'
import { pageIcon } from '@/app/sections.ts'
import { ScenarioTabs } from '@/app/shell/ScenarioTabs.tsx'
import { type CheckItem, completeness } from '@/app/views/setup/completeness.ts'
import { cn } from '@/lib/utils'
import { useDocument } from '@/state/documentStore.ts'
import { useActiveScenario, useFile, useHasBudget, usePlanAccountCount } from '@/state/scenario.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { useUi } from '@/state/uiStore.ts'
import { NoFilePage } from '../home/NoPlensFile.tsx'
import { marksFromRoles } from './factMarks.ts'
import { DEFAULT_SETUP_ITEM, SETUP_GROUPS, SETUP_ITEMS, setupItemAt, setupItemTo } from './setupItems.ts'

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
  const hasPlan = useDocument((s) => s.file !== null)
  if (!hasFile) return current ? <NoFilePage /> : <NoFilePage title="Setup" description={SETUP_DESCRIPTION} />
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* The plan's items edit the active scenario, so its tabs show across Setup [FR-UI-25]. */}
      {hasPlan && <ScenarioTabs />}
      {/* The list sits on the left, or above the item on a narrow screen. */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <SetupNav current={current?.id} />
        <main className="min-w-0 flex-1 overflow-auto p-4">
          <PageIconContext.Provider value={current ? (pageIcon(current.to) ?? null) : null}>
            <Outlet />
          </PageIconContext.Provider>
        </main>
      </div>
    </div>
  )
}

/** /setup opens the item last visited this session. */
export function SetupIndex() {
  const last = useUi((s) => s.lastSetupItem)
  return <Navigate to={(last ?? DEFAULT_SETUP_ITEM) as '/setup/file'} replace />
}

/** The plan's checks before the Console runs [§8.1]; none without a plan. */
function useChecks(): CheckItem[] {
  const file = useFile()
  const scenario = useActiveScenario()
  const accounts = usePlanAccountCount()
  const budget = useHasBudget()
  return file && scenario ? completeness(file, scenario, accounts, budget) : []
}

/** Which items still need something, by id; an item missing from the map has no check of its own. */
function useIncomplete(checks: CheckItem[]): Record<string, boolean> {
  const fromRoles = marksFromRoles(useRoleIssues())
  const hasPlan = useDocument((s) => s.file !== null)
  const accounts = useStoreQuery(getStoreClient(), 'accounts', 'findAccountsAll').data
  const vendors = useStoreQuery(getStoreClient(), 'vendors', 'findVendorsAll').data
  const backups = useBackupFolder((s) => s.name)
  useEffect(loadBackupFolder, [])
  const marks: Record<string, boolean> = { roles: fromRoles.has('roles') }
  // File settings need a backup folder chosen [FR-STO-6].
  if (backups !== undefined) marks.file = backups === null
  // The ledger items need something to be in them; no mark until the ledger has loaded.
  if (accounts) {
    marks.accounts = accounts.length === 0
    // Paychecks are set up when every wages account has a template with its gross pay.
    const wages = accounts.filter((a) => a.role === 'wages')
    const untemplated = wages.some((a) => !((a.roleAttrs.paycheck as { gross?: number } | undefined)?.gross ?? 0))
    marks.paychecks = wages.length === 0 || untemplated
    // Pay comes from the templates (P15.7): a job without one marks Work and pay too.
    if (untemplated && hasPlan) marks.work = true
  }
  if (vendors) marks.vendors = vendors.length === 0
  if (hasPlan)
    for (const item of SETUP_ITEMS)
      if (item.needs === 'plan')
        marks[item.id] = marks[item.id] === true || checks.some((c) => c.section === item.id && !c.done)
  // A fact the ledger lacks marks the plan pages that read it too [P15.11]: a loan without a rate marks Debts.
  for (const id of fromRoles) if (id !== 'roles' && (hasPlan || id === 'paychecks')) marks[id] = true
  return marks
}

function SetupNav({ current }: { current: string | undefined }) {
  const checks = useChecks()
  const incomplete = useIncomplete(checks)
  return (
    <nav
      aria-label="Setup sections"
      className="max-h-48 w-full shrink-0 overflow-auto border-b p-2 md:max-h-none md:w-52 md:border-r md:border-b-0"
    >
      {SETUP_GROUPS.map((group) => {
        const items = SETUP_ITEMS.filter((i) => i.group === group)
        if (items.length === 0) return null
        return (
          <section key={group} aria-label={group} className="mb-3">
            <h3 className="px-2 pb-0.5 font-medium text-brand text-xs">{group}</h3>
            <ul className="grid gap-0.5">
              {items.map((item) => {
                const check = incomplete[item.id]
                // The item's own icon, as in the Setup tab's menu, and a red "!" after it while it needs something.
                const Icon = pageIcon(item.to)
                return (
                  <li key={item.id}>
                    <Link
                      to={item.to as '/setup/file'}
                      aria-current={item.id === current ? 'page' : undefined}
                      aria-label={check ? `${item.label} (incomplete)` : undefined}
                      className={cn(
                        'flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs hover:bg-muted',
                        item.id === current && 'bg-muted font-medium',
                      )}
                    >
                      {Icon ? (
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      ) : (
                        <span className="size-4 shrink-0" aria-hidden />
                      )}
                      <span className="-mx-1 flex w-3 shrink-0 justify-center" aria-hidden>
                        {check && (
                          <ExclamationIcon
                            className="size-3.5 text-destructive"
                            strokeWidth={3}
                            data-testid="incomplete"
                          />
                        )}
                      </span>
                      {item.label}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      {checks.some((c) => !c.done) && (
        <div className="mt-1 rounded-md border p-2" data-testid="completeness">
          <h3 className="mb-1 font-medium text-xs">Needed for the Console</h3>
          <ul className="grid gap-1">
            {checks.map((c) => (
              <li
                key={c.label}
                className={cn('flex items-start gap-1 text-xs', c.done ? 'text-muted-foreground line-through' : '')}
              >
                {c.done ? (
                  <CircleCheck className="mt-0.5 size-3 shrink-0" />
                ) : (
                  <CircleDashed className="mt-0.5 size-3 shrink-0 text-destructive" />
                )}
                <Link to={setupItemTo(c.section) as '/setup/file'} className="text-left hover:underline">
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  )
}
