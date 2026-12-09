import { CURRENT_SCHEMA_VERSION, type EngineHousehold, PlanDocument } from '@/schema/model.ts'

/**
 * An engine fixture (YAML, no ledger) as a stored plan [P15.2, P15.3]: its accounts and debts become planned entries
 * that keep their facts, and the home's mortgage a planned debt of kind `mortgage`. For tests of the document store
 * and the .plens file, which hold `PlanDocument`s.
 */
export function asPlanDocument(engine: EngineHousehold): PlanDocument {
  const raw = structuredClone(engine) as unknown as {
    scenarios: { debts: Record<string, unknown>[]; home?: { mortgage?: Record<string, unknown> } }[]
  }
  for (const s of raw.scenarios) {
    const m = s.home?.mortgage
    if (!m || !s.home) continue
    delete s.home.mortgage
    s.debts.push({ id: 'mortgage', label: 'Mortgage', kind: 'mortgage', refinances: [], ...m })
  }
  return PlanDocument.parse({ ...raw, schemaVersion: CURRENT_SCHEMA_VERSION })
}
