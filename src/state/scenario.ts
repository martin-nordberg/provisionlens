import { useMemo } from 'react'
import { assemblePlan, baseYearOf, budgetPlanFor } from '@/engine/model/assemble.ts'
import { type PlanDebtRow, planDebtRows } from '@/engine/model/debtsFromLedger.ts'
import { type PlanAccountRow, planAccountRows } from '@/engine/model/fromLedger.ts'
import { type GoalLedgerView, goalLedgerViews } from '@/engine/model/goalsFromLedger.ts'
import { type HomeFacts, homeFacts, type PlanHomeView, planHomeView } from '@/engine/model/homeFromLedger.ts'
import {
  type PlanAnnuityRow,
  type PlanStreamRow,
  planAnnuityRows,
  planStreamRows,
} from '@/engine/model/incomeFromLedger.ts'
import type { LedgerFacts } from '@/engine/model/ledgerFacts.ts'
import { type PlanContributionRow, type PlanWorkView, payFacts, planWorkView } from '@/engine/model/payFromLedger.ts'
import { prepare } from '@/engine/model/prepare.ts'
import { modeledProperties, type PlanRealEstateRow, planRealEstateRows } from '@/engine/model/realEstateFromLedger.ts'
import {
  type EngineHousehold,
  type PlanAnnuityT,
  type PlanDebtT,
  type PlanDocument,
  PlanRealEstate,
  type PlanRealEstateT,
  type PlanScenarioT,
  type PlanStreamT,
  type PlanWorkContributionT,
} from '@/schema/model.ts'
import { activeScenario, useDocument, withOverrides } from './documentStore.ts'
import { useLedgerFacts } from './ledgerFacts.ts'

export function useActiveScenario(): PlanScenarioT | null {
  return useDocument(activeScenario)
}

export function useFile(): PlanDocument | null {
  return useDocument((s) => s.file)
}

/** Update the active scenario in place (one undo step). */
export function updateScenario(recipe: (s: PlanScenarioT) => void, label?: string) {
  const st = useDocument.getState()
  const id = st.activeScenarioId
  st.update((d) => {
    const s = d.scenarios.find((x) => x.id === id) ?? d.scenarios[0]
    if (s) recipe(s)
  }, label)
}

export function updateFile(recipe: (f: PlanDocument) => void, label?: string) {
  useDocument.getState().update(recipe, label)
}

/**
 * The plan as the engine sees it [P15.2]: the stored plan with the ledger's facts filled in by `assemblePlan`
 * (accounts and balances [FR-LED-5], and the budget's spending for scenarios that take it from the budget
 * [FR-BUD-23]). Null until the plan and the facts are both in.
 */
function useEngineFile(file: PlanDocument | null): EngineHousehold | null {
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(() => (file && facts ? assemblePlan(file, facts) : null), [file, facts])
}

/**
 * The active scenario's accounts with their sources [P15.1]: the ledger account behind each, whether the scenario
 * stores it, and whether its balance is overridden. Null until the ledger arrives.
 */
export function usePlanAccountRows(): PlanAccountRow[] | null {
  const file = useFile()
  const s = useActiveScenario()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(() => (s && facts ? planAccountRows(s, facts) : null), [s, facts])
}

/**
 * What the ledger says about each of the active scenario's goals [P15.8]: its funding accounts, the year-1 budget's
 * lines that save for it, its earmark's balance and this year's saving. Null until the ledger arrives.
 */
export function useGoalLedgerViews(): { views: Map<string, GoalLedgerView>; facts: LedgerFacts } | null {
  const file = useFile()
  const s = useActiveScenario()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(() => (s && facts ? { views: goalLedgerViews(s, facts), facts } : null), [s, facts])
}

/**
 * The active scenario's debts with their sources [P15.3]: the loan account behind each, whether the scenario stores
 * it, what it overrides, and what's missing. Null until the ledger arrives.
 */
export function usePlanDebtRows(): PlanDebtRow[] | null {
  const file = useFile()
  const s = useActiveScenario()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(() => (s && facts ? planDebtRows(s, facts) : null), [s, facts])
}

/**
 * The active scenario's home with its sources [P15.4]: the account behind it and the budget's costs. Null without a
 * home or until the ledger arrives.
 */
export function usePlanHomeView(): PlanHomeView | null {
  const file = useFile()
  const s = useActiveScenario()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(() => (s && facts ? planHomeView(s, facts) : null), [s, facts])
}

/** The active scenario's other real estate with its sources [P15.5]; null until the ledger arrives. */
export function usePlanRealEstateRows(): PlanRealEstateRow[] | null {
  const file = useFile()
  const s = useActiveScenario()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(() => (s && facts ? planRealEstateRows(s, facts) : null), [s, facts])
}

/** Edits a property's entry in the active scenario, first storing one for an account it doesn't mention yet. */
export function updatePlanRealEstate(row: PlanRealEstateRow, recipe: (e: PlanRealEstateT) => void, label?: string) {
  updateScenario((d) => {
    if (row.storedIndex === null) {
      if (!row.ledger) return
      d.realEstate.push(PlanRealEstate.parse({ ledgerAcctId: row.ledger.acctId }))
      recipe(d.realEstate[d.realEstate.length - 1]!)
    } else recipe(d.realEstate[row.storedIndex]!)
  }, label)
}

/** The scenario's pensions, annuities and income streams with their sources [P15.6]; null until the ledger arrives. */
export function usePlanIncomeRows(): {
  annuities: PlanAnnuityRow[]
  streams: PlanStreamRow[]
  lastYear: LedgerFacts['lastYear']
} | null {
  const file = useFile()
  const s = useActiveScenario()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(
    () =>
      s && facts
        ? { annuities: planAnnuityRows(s, facts), streams: planStreamRows(s, facts), lastYear: facts.lastYear }
        : null,
    [s, facts],
  )
}

/** Edits a linked annuity's entry in the active scenario, first storing one for an account it doesn't mention yet. */
export function updatePlanAnnuity(row: PlanAnnuityRow, recipe: (e: PlanAnnuityT) => void, label?: string) {
  updateScenario((d) => {
    if (row.storedIndex === null) {
      if (!row.ledger) return
      d.income.annuities.push({ ledgerAcctId: row.ledger.acctId })
      recipe(d.income.annuities[d.income.annuities.length - 1]!)
    } else recipe(d.income.annuities[row.storedIndex]!)
  }, label)
}

/** Edits a linked stream's entry in the active scenario, first storing one for an account it doesn't mention yet. */
export function updatePlanStream(row: PlanStreamRow, recipe: (e: PlanStreamT) => void, label?: string) {
  updateScenario((d) => {
    if (row.storedIndex === null) {
      if (!row.ledger) return
      d.income.streams.push({ ledgerAcctId: row.ledger.acctId })
      recipe(d.income.streams[d.income.streams.length - 1]!)
    } else recipe(d.income.streams[row.storedIndex]!)
  }, label)
}

/** An adult's work with its sources: pay and saving from the paychecks [P15.7]; null until the ledger arrives. */
export function usePlanWorkView(person: 'person1' | 'person2'): PlanWorkView | null {
  const file = useFile()
  const s = useActiveScenario()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  const pays = useMemo(() => (facts ? payFacts(facts) : null), [facts])
  return useMemo(() => (s && pays ? planWorkView(s, pays, person) : null), [s, pays, person])
}

/** Edits a linked contribution's entry in the active scenario, first storing one for a template line it lacks. */
export function updatePlanContribution(
  person: 'person1' | 'person2',
  row: PlanContributionRow,
  recipe: (e: PlanWorkContributionT) => void,
  label?: string,
) {
  updateScenario((d) => {
    const list = d.work[person].contributions
    if (row.storedIndex === null) {
      if (!row.ledgerAcctId) return
      list.push({ ledgerAcctId: row.ledgerAcctId, match: [], nonElective: 0 })
      recipe(list[list.length - 1]!)
    } else recipe(list[row.storedIndex]!)
  }, label)
}

/** The ledger's `primary-home` account, for a scenario turning its home on; undefined until the ledger arrives. */
export function useLedgerHome(): HomeFacts | null | undefined {
  const file = useFile()
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(() => (facts ? homeFacts(facts) : undefined), [facts])
}

/** Edits a debt's entry in the active scenario, first storing one for a loan account it doesn't mention yet. */
export function updatePlanDebt(row: PlanDebtRow, recipe: (e: PlanDebtT) => void, label?: string) {
  updateScenario((d) => {
    if (row.storedIndex === null) {
      if (!row.ledger) return
      d.debts.push({ ledgerAcctId: row.ledger.acctId, refinances: [] })
      recipe(d.debts[d.debts.length - 1]!)
    } else recipe(d.debts[row.storedIndex]!)
  }, label)
}

/** How many accounts the active scenario's plan has (ledger and planned); the stored count until the ledger is in. */
export function usePlanAccountCount(): number {
  const rows = usePlanAccountRows()
  const stored = useActiveScenario()?.accounts.length ?? 0
  return rows?.length ?? stored
}

/** Whether the ledger has a budget for the plan's year 1, where the plan's spending comes from [P15.10]. */
export function useHasBudget(): boolean {
  const file = useDocument((st) => st.file)
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return !!facts?.budget
}

/** A scenario's spending: the budget's groups with its overrides and spending changes (null until the facts are in). */
export function useBudgetPlanFor(s: PlanScenarioT | null) {
  const file = useDocument((st) => st.file)
  const facts = useLedgerFacts(file?.household.baseDate ?? null)
  return useMemo(
    () =>
      s && facts
        ? budgetPlanFor(
            {
              assumptions: s.assumptions,
              home: s.home,
              goals: s.goals,
              expenses: s.expenses,
              spendingChanges: s.spendingChanges,
              modeledProperties: modeledProperties(s, facts),
            },
            facts.budget,
            true,
            true,
            baseYearOf(facts.asOf),
          )
        : null,
    [s, facts],
  )
}

/** The file with the active scenario's what-if overrides applied; what the Console and Results compute on. */
export function useEffectiveFile(): EngineHousehold | null {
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

function usePreparedFor(file: EngineHousehold | null) {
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
