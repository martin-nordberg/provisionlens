import { CURRENT_SCHEMA_VERSION, type EngineHousehold, PlanDocument } from '@/schema/model.ts'

/**
 * An engine fixture (YAML, no ledger) as a stored plan [P15.2]: its accounts become planned accounts that keep their
 * balances. For tests of the document store and the .plens file, which hold `PlanDocument`s.
 */
export function asPlanDocument(engine: EngineHousehold): PlanDocument {
  return PlanDocument.parse({ ...structuredClone(engine), schemaVersion: CURRENT_SCHEMA_VERSION })
}
