import { expect, test } from 'bun:test'
import { CURRENT_SCHEMA_VERSION } from '@/schema/model.ts'

// The e2e fixtures written as plan documents use `PLAN_SCHEMA` (test/e2e/plensHelpers.ts), which can't import the
// schema; a stale one fails most of the e2e suite, so it's checked here, in seconds.
test('the e2e fixtures’ plan schema version is the current one', async () => {
  const helpers = await Bun.file(new URL('../e2e/plensHelpers.ts', import.meta.url)).text()
  expect(Number(/export const PLAN_SCHEMA = (\d+)/.exec(helpers)?.[1])).toBe(CURRENT_SCHEMA_VERSION)
})
