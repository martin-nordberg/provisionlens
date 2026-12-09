import { type Document, isMap, isScalar, isSeq, LineCounter, type Node, parseDocument } from 'yaml'
import type { ZodError } from 'zod'
import { migrate } from './migrations.ts'
import { ENGINE_SCHEMA_VERSION, EngineHousehold } from './model.ts'

export type FileError = { path: string; line?: number; message: string }

export type ParseResult =
  | {
      ok: true
      value: EngineHousehold
      doc: Document
      /** The file was on an older schema version and was migrated. */
      migrated: boolean
      /** Messages from migrations about anything that needs the user's attention. */
      notes: string[]
    }
  | { ok: false; errors: FileError[]; doc?: Document }

// A plan written as YAML, for test fixtures, benchmarks and dev scripts: the app itself keeps plans only in the .plens
// file (src/store/plan/planDocument.ts), and neither imports nor exports YAML. YAML plans are in the engine's shape
// (`EngineHousehold`, schema version 4 at most), with every fact filled in, since they have no ledger [P15.2].

/** Parse, migrate and validate a plan written as YAML, with located errors. */
export function parseHouseholdYaml(text: string): ParseResult {
  const lineCounter = new LineCounter()
  const doc = parseDocument(text, { lineCounter, prettyErrors: false })
  const lineOf = (offset: number | undefined) => (offset === undefined ? undefined : lineCounter.linePos(offset).line)

  if (doc.errors.length > 0) {
    return {
      ok: false,
      errors: doc.errors.map((e) => ({ path: '', line: lineOf(e.pos[0]), message: e.message })),
    }
  }
  const raw: unknown = doc.toJS()
  if (raw === null || typeof raw !== 'object') {
    return { ok: false, errors: [{ path: '', message: 'file is empty or not a mapping' }], doc }
  }
  const version = (raw as Record<string, unknown>).schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return { ok: false, errors: [{ path: 'schemaVersion', message: 'missing or invalid schemaVersion' }], doc }
  }
  if (version > ENGINE_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        {
          path: 'schemaVersion',
          message: `file uses schema version ${version}, but this app supports up to ${ENGINE_SCHEMA_VERSION}; update the app`,
        },
      ],
      doc,
    }
  }
  const notes: string[] = []
  const migrated = migrate(raw as Record<string, unknown>, version, notes, undefined, ENGINE_SCHEMA_VERSION)
  // Keys the v4 migration renamed are renamed in the document too, so their comments survive a save.
  if (version < 4) renameV4Keys(doc)
  const parsed = EngineHousehold.safeParse(migrated)
  if (!parsed.success) {
    return { ok: false, errors: zodErrors(parsed.error, doc, lineOf), doc }
  }
  // A migrated file keeps its original document: saving merges the new structure into it, so comments survive.
  return { ok: true, value: parsed.data, doc, migrated: version < ENGINE_SCHEMA_VERSION, notes }
}

/** Renames a map key in place (keeping its comments and position). */
function renameKey(doc: Document, path: (string | number)[], from: string, to: string) {
  const node = path.length === 0 ? doc.contents : doc.getIn(path, true)
  if (!isMap(node)) return
  for (const pair of node.items) {
    if (isScalar(pair.key) && pair.key.value === from) pair.key.value = to
  }
}

/** The v4 renames of Primary and Spouse to Person 1 and Person 2, as keys (values are merged on save). */
function renameV4Keys(doc: Document) {
  const people = (p: (string | number)[]) => {
    renameKey(doc, p, 'primary', 'person1')
    renameKey(doc, p, 'spouse', 'person2')
  }
  people(['household', 'people'])
  const scenarios = doc.getIn(['scenarios'], true)
  if (!isSeq(scenarios)) return
  for (let i = 0; i < scenarios.items.length; i++) {
    people(['scenarios', i, 'healthcare', 'pre65'])
    people(['scenarios', i, 'assumptions', 'mortality', 'deathAge'])
    people(['scenarios', i, 'assumptions', 'mortality', 'ageOffset'])
  }
}

function zodErrors(error: ZodError, doc: Document, lineOf: (o: number | undefined) => number | undefined) {
  return error.issues.map((issue) => {
    const path = issue.path.map(String)
    // Walk up until a node exists so missing keys report the line of their parent.
    let line: number | undefined
    for (let n = path.length; n >= 0 && line === undefined; n--) {
      const node = doc.getIn(path.slice(0, n), true) as Node | undefined
      line = lineOf(node?.range?.[0])
    }
    return { path: formatPath(issue.path), line, message: issue.message }
  })
}

function formatPath(path: PropertyKey[]): string {
  return path.reduce<string>(
    (acc, p) => (typeof p === 'number' ? `${acc}[${p}]` : acc ? `${acc}.${String(p)}` : String(p)),
    '',
  )
}
