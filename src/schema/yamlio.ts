import { type Document, LineCounter, type Node, parseDocument } from 'yaml'
import type { ZodError } from 'zod'
import { ENGINE_SCHEMA_VERSION, EngineHousehold } from './model.ts'

export type FileError = { path: string; line?: number; message: string }

export type ParseResult =
  | { ok: true; value: EngineHousehold; doc: Document }
  | { ok: false; errors: FileError[]; doc?: Document }

// A plan written as YAML, for test fixtures, benchmarks and dev scripts: the app itself keeps plans only in the .plens
// file (src/store/plan/planDocument.ts), and neither imports nor exports YAML. YAML plans are in the engine's shape
// (`EngineHousehold`, schema version 4), with every fact filled in, since they have no ledger [P15.2]. Other versions
// are refused: the migrations from older ones were retired in P15.13 [Q25].

/** Parse and validate a plan written as YAML, with located errors. */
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
  if (version !== ENGINE_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        {
          path: 'schemaVersion',
          message:
            version > ENGINE_SCHEMA_VERSION
              ? `file uses schema version ${version}, but this app supports up to ${ENGINE_SCHEMA_VERSION}; update the app`
              : `file uses schema version ${version}, which this app no longer reads; it reads version ${ENGINE_SCHEMA_VERSION} only`,
        },
      ],
      doc,
    }
  }
  const parsed = EngineHousehold.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, errors: zodErrors(parsed.error, doc, lineOf), doc }
  }
  return { ok: true, value: parsed.data, doc }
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
