// Writes the eight sample households as unencrypted .plens files [FR-HLP-1, D: OQ-HLP-7]: each from its seed, with
// "today" as given (by default the real today, so a release's samples have a current "this year"). The app builds the
// same samples in the browser for "Try a sample" (src/samples), so these files are for sharing and inspection.
// Usage: bun scripts/samples/samples.ts <out-dir> [today YYYY-MM-DD] [S1 S2 …]
import { SAMPLES, type SampleId } from '../../src/samples/definitions.ts'
import { buildSample } from '../../src/samples/generate.ts'
import { openBunDriver } from '../../src/store/driver/bunSqlite.ts'
import { createLedgerFile } from '../../src/store/ledger/ledgerFile.ts'
import { LedgerSession } from '../../src/store/ledger/session.ts'
import { writePlan } from '../../src/store/plan/planDocument.ts'

const [out, today = new Date().toLocaleDateString('sv'), ...only] = process.argv.slice(2)
if (!out) throw new Error('usage: bun scripts/samples/samples.ts <out-dir> [today YYYY-MM-DD] [S1 S2 …]')
for (const def of SAMPLES) {
  if (only.length && !only.includes(def.id as SampleId)) continue
  const built = buildSample(def, today)
  const file = openBunDriver()
  const f = await createLedgerFile(file, openBunDriver(), { password: undefined, deviceName: 'Sample generator' })
  const session = new LedgerSession(f.store, f.origId, () => {})
  await session.commandBatch(built.commands as never)
  await writePlan(f.store.actionLog.driver, f.codec, built.plan)
  const path = `${out}/${def.id} ${def.title.replace(/[:/]/g, '')}.plens`
  await Bun.write(path, file.exportBytes())
  console.log(`Wrote ${path}: ${built.commands.length} commands`)
}
