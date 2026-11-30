// Writes the generated 10-year ledger (bigLedger.ts) as an unencrypted .plens file, for the report speed check
// [NFR-TEST-17] and for trying the reports on a large household. Built with bun:sqlite, which is much faster than
// entering 30,000 transactions through the app.
// Usage: bun scripts/samples/bigLedgerFile.ts <out.plens> [end YYYY-MM-DD] [years]
import { openBunDriver } from '../../src/store/driver/bunSqlite.ts'
import { createLedgerFile } from '../../src/store/ledger/ledgerFile.ts'
import { LedgerSession } from '../../src/store/ledger/session.ts'
import { bigLedgerCommands } from './bigLedger.ts'

const [out, end = new Date().toLocaleDateString('sv'), years = '10'] = process.argv.slice(2)
if (!out) throw new Error('usage: bun scripts/samples/bigLedgerFile.ts <out.plens> [end YYYY-MM-DD] [years]')
const file = openBunDriver()
const opened = await createLedgerFile(file, openBunDriver(), { password: undefined, deviceName: 'Sample generator' })
const session = new LedgerSession(opened.store, opened.origId, () => {})
const commands = bigLedgerCommands({ end, years: Number(years) })
for (let i = 0; i < commands.length; i += 5000) await session.commandBatch(commands.slice(i, i + 5000))
await Bun.write(out, file.exportBytes())
console.log(`Wrote ${out}: ${commands.length} commands through ${end}`)
