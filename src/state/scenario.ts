import { useMemo } from 'react'
import { planWithBudget } from '@/engine/budget/toPlan.ts'
import {
  balanceDate,
  type LedgerSnapshot,
  type PlanAccountRow,
  planAccountRows,
  planWithLedger,
} from '@/engine/model/fromLedger.ts'
import { prepare } from '@/engine/model/prepare.ts'
import type { IsoDate } from '@/ledger/core/IsoDate.ts'
import type { HouseholdFile, ScenarioT } from '@/schema/model.ts'
import { useBudgetLink } from './budgetLink.ts'
import { activeScenario, useDocument, withOverrides } from './documentStore.ts'
import { getStoreClient, useStoreQuery } from './storeClient.ts'

export function useActiveScenario(): ScenarioT | null {
  return useDocument(activeScenario)
}

export function useFile(): HouseholdFile | null {
  return useDocument((s) => s.file)
}

/** Update the active scenario in place (one undo step). */
export function updateScenario(recipe: (s: ScenarioT) => void, label?: string) {
  const st = useDocument.getState()
  const id = st.activeScenarioId
  st.update((d) => {
    const s = d.scenarios.find((x) => x.id === id) ?? d.scenarios[0]
    if (s) recipe(s)
  }, label)
}

export function updateFile(recipe: (f: HouseholdFile) => void, label?: string) {
  useDocument.getState().update(recipe, label)
}

/** The ledger's accounts and balances the day before the plan's base date (FR-LED-6); null until they arrive. */
function useLedgerSnapshot(file: HouseholdFile | null): LedgerSnapshot | null {
  const asOf = balanceDate(file?.household.baseDate ?? '2027-01')
  const client = getStoreClient()
  const accounts = useStoreQuery(client, 'accounts', 'findAccountsAll').data
  const rows = useStoreQuery(client, 'transactions', 'findAccountBalancesAsOf', asOf as IsoDate).data
  return useMemo(() => {
    if (!accounts || !rows) return null
    const type = new Map(accounts.map((a) => [a.id as string, a.acctType]))
    const balances = new Map(
      rows.map((r) => [r.acctId as string, (type.get(r.acctId) === 'LIABILITY' ? -1 : 1) * (r.debit - r.credit)]),
    )
    return { accounts, balances, asOf }
  }, [accounts, rows, asOf])
}

/**
 * The plan as the engine sees it: with the .plens file's ledger accounts and balances joined in [FR-LED-5], and the
 * budget's spending for scenarios that take their expenses from it [FR-BUD-23].
 */
function useEngineFile(file: HouseholdFile | null): HouseholdFile | null {
  const snapshot = useLedgerSnapshot(file)
  const link = useBudgetLink(file, snapshot)
  return useMemo(() => {
    if (!file || !snapshot) return file
    const joined = planWithLedger(file, snapshot)
    return link ? planWithBudget(joined, link) : joined
  }, [file, snapshot, link])
}

/**
 * The active scenario's accounts with their sources [P15.1]: the ledger account behind each, whether the scenario
 * stores it, and whether its balance is overridden. Null until the ledger arrives.
 */
export function usePlanAccountRows(): PlanAccountRow[] | null {
  const file = useFile()
  const s = useActiveScenario()
  const snapshot = useLedgerSnapshot(file)
  return useMemo(() => (s && snapshot ? planAccountRows(s, snapshot) : null), [s, snapshot])
}

/** The budget's expense items for a scenario that takes them from the budget (null otherwise, or without a budget). */
export function useBudgetPlanFor(s: ScenarioT | null) {
  const file = useDocument((st) => st.file)
  const snapshot = useLedgerSnapshot(file)
  const link = useBudgetLink(file, snapshot)
  return useMemo(() => (s && link ? link({ ...s, expensesFrom: 'budget' }) : null), [s, link])
}

/** The file with the active scenario's what-if overrides applied; what the Console and Results compute on. */
export function useEffectiveFile(): HouseholdFile | null {
  const file = useDocument((s) => s.file)
  const id = useDocument((s) => s.activeScenarioId)
  const ov = useDocument((s) => (id ? s.overrides[id] : undefined))
  const withOv = useMemo(() => {
    if (!file) return null
    if (!ov || Object.keys(ov).length === 0) return file
    return { ...file, scenarios: file.scenarios.map((s) => (s.id === id ? withOverrides(s, ov) : s)) }
  }, [file, id, ov])
  return useEngineFile(withOv)
}

export function useOverrideCount(scenarioId: string | null): number {
  return useDocument((s) => (scenarioId ? Object.keys(s.overrides[scenarioId] ?? {}).length : 0))
}

function usePreparedFor(file: HouseholdFile | null) {
  const id = useDocument((s) => s.activeScenarioId)
  return useMemo(() => {
    if (!file) return null
    try {
      return prepare(file, id ?? undefined)
    } catch {
      return null
    }
  }, [file, id])
}

/** Engine preparation for the saved active scenario (Setup's computed values). */
export function usePrepared() {
  return usePreparedFor(useEngineFile(useFile()))
}

/** Engine preparation including what-if overrides (Console and Results). */
export function useEffectivePrepared() {
  return usePreparedFor(useEffectiveFile())
}
