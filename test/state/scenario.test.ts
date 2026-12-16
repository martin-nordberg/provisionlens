import { beforeEach, describe, expect, test } from 'bun:test'
import type { PlanAnnuityRow, PlanStreamRow } from '@/engine/model/incomeFromLedger.ts'
import type { PlanRealEstateRow } from '@/engine/model/realEstateFromLedger.ts'
import { parseHouseholdYaml } from '@/schema/yamlio.ts'
import { useDocument } from '@/state/documentStore.ts'
import {
  updateFile,
  updatePlanAnnuity,
  updatePlanContribution,
  updatePlanDebt,
  updatePlanRealEstate,
  updatePlanStream,
  updateScenario,
} from '@/state/scenario.ts'
import { asPlanDocument } from '../planFixture.ts'

// Editing the active scenario [FR-UI-1, P15.3–P15.7]: each edit is one undo step on the active scenario; editing a
// ledger-linked row the scenario doesn't mention yet first stores an entry for it [test coverage review 2026-12-16,
// T6].

const parsed = parseHouseholdYaml(await Bun.file(new URL('../fixtures/minimal.yaml', import.meta.url)).text())
if (!parsed.ok) throw new Error('minimal.yaml does not parse')
const minimal = asPlanDocument(parsed.value)
const doc = () => useDocument.getState()
const active = () => doc().file!.scenarios.find((s) => s.id === doc().activeScenarioId)!

beforeEach(() => {
  doc().close()
  doc().loadPlan(minimal)
})

test('updateScenario edits the active scenario only, as one undo step', () => {
  doc().addScenario()
  const [first, second] = doc().file!.scenarios
  doc().setActiveScenario(second!.id)
  updateScenario((s) => {
    s.assumptions.inflation.mean = 0.05
  }, 'inflation')
  expect(active().assumptions.inflation.mean).toBe(0.05)
  expect(doc().file!.scenarios[0]!.assumptions.inflation.mean).toBe(first!.assumptions.inflation.mean)
  doc().undo()
  expect(active().assumptions.inflation.mean).toBe(second!.assumptions.inflation.mean)
  updateFile((f) => {
    f.household.baseDate = '2028-01'
  })
  expect(doc().file!.household.baseDate).toBe('2028-01')
})

describe('a ledger-linked row', () => {
  test('one the scenario doesn’t mention gets an entry, then the edit; undo removes both', () => {
    const before = active().income.annuities.length
    const row = { storedIndex: null, ledger: { acctId: 'acctPension' } } as unknown as PlanAnnuityRow
    updatePlanAnnuity(row, (e) => {
      e.override = { monthly: 1_500 }
    })
    expect(active().income.annuities.at(-1)).toEqual({ ledgerAcctId: 'acctPension', override: { monthly: 1_500 } })
    expect(active().income.annuities).toHaveLength(before + 1)
    doc().undo()
    expect(active().income.annuities).toHaveLength(before)
  })

  test('one it stores is edited in place', () => {
    updateScenario((s) => {
      s.income.streams.push({ ledgerAcctId: 'acctRoyalty' })
    })
    const at = active().income.streams.length - 1
    updatePlanStream({ storedIndex: at } as PlanStreamRow, (e) => {
      e.included = false
    })
    expect(active().income.streams[at]).toEqual({ ledgerAcctId: 'acctRoyalty', included: false })
    expect(active().income.streams).toHaveLength(at + 1)
  })

  test('a row with neither a stored entry nor an account changes nothing', () => {
    const before = structuredClone(active())
    updatePlanStream({ storedIndex: null } as PlanStreamRow, (e) => {
      e.included = false
    })
    updatePlanAnnuity({ storedIndex: null } as PlanAnnuityRow, (e) => {
      e.included = false
    })
    expect(active()).toEqual(before)
  })

  test('each kind stores its entry the way its schema needs', () => {
    updatePlanRealEstate(
      { storedIndex: null, ledger: { acctId: 'acctCabin' } } as unknown as PlanRealEstateRow,
      (e) => {
        e.included = false
      },
    )
    expect(active().realEstate.at(-1)).toMatchObject({
      ledgerAcctId: 'acctCabin',
      included: false,
      sale: { mode: 'none' },
    })
    updatePlanDebt({ storedIndex: null, ledger: { acctId: 'acctLoan' } } as never, (e) => {
      e.included = false
    })
    expect(active().debts.at(-1)).toEqual({ ledgerAcctId: 'acctLoan', refinances: [], included: false })
    updatePlanContribution('person2', { storedIndex: null, ledgerAcctId: 'acct401k' } as never, (e) => {
      e.percent = 0.06
    })
    expect(active().work.person2.contributions.at(-1)).toEqual({
      ledgerAcctId: 'acct401k',
      match: [],
      nonElective: 0,
      percent: 0.06,
    })
    expect(active().work.person1.contributions.some((c) => c.ledgerAcctId === 'acct401k')).toBe(false)
  })
})
