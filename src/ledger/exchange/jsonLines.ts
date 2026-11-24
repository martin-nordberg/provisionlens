// JSON.parse that remembers where each object starts, so import errors can name the line [FR-MIG-3]. Strict JSON
// (no comments or trailing commas); a syntax error names its line too.

export class JsonLineError extends Error {
  readonly line: number
  constructor(line: number, message: string) {
    super(message)
    this.line = line
  }
}

export function parseJsonWithLines(text: string): { value: unknown; lineOf: (obj: object) => number } {
  const lines = new WeakMap<object, number>()
  let i = 0
  let line = 1
  const fail = (message: string): never => {
    throw new JsonLineError(line, message)
  }
  const ws = () => {
    for (; i < text.length; i++) {
      const c = text[i]
      if (c === '\n') line++
      else if (c !== ' ' && c !== '\t' && c !== '\r') break
    }
  }
  const str = (): string => {
    const start = i
    i++
    let out = ''
    for (; i < text.length; i++) {
      const c = text[i]!
      if (c === '"') {
        i++
        return out
      }
      if (c === '\n') fail('a string never ends (a " is missing).')
      if (c === '\\') {
        const n = text[++i]
        if (n === 'u') {
          const hex = text.slice(i + 1, i + 5)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('a \\u escape needs four hex digits.')
          out += String.fromCharCode(Number.parseInt(hex, 16))
          i += 4
        } else {
          const map: Record<string, string> = {
            '"': '"',
            '\\': '\\',
            '/': '/',
            b: '\b',
            f: '\f',
            n: '\n',
            r: '\r',
            t: '\t',
          }
          if (n === undefined || !(n in map)) fail(`“\\${n ?? ''}” isn’t a valid escape.`)
          out += map[n!]
        }
      } else {
        out += c
      }
    }
    i = start
    return fail('a string never ends (a " is missing).')
  }
  const value = (): unknown => {
    ws()
    const c = text[i]
    if (c === '{') {
      const obj: Record<string, unknown> = {}
      lines.set(obj, line)
      i++
      ws()
      if (text[i] === '}') {
        i++
        return obj
      }
      for (;;) {
        ws()
        if (text[i] !== '"') fail('expected a quoted property name.')
        const key = str()
        ws()
        if (text[i] !== ':') fail(`expected “:” after “${key}”.`)
        i++
        obj[key] = value()
        ws()
        if (text[i] === ',') {
          i++
          continue
        }
        if (text[i] === '}') {
          i++
          return obj
        }
        fail('expected “,” or “}”.')
      }
    }
    if (c === '[') {
      const arr: unknown[] = []
      lines.set(arr, line)
      i++
      ws()
      if (text[i] === ']') {
        i++
        return arr
      }
      for (;;) {
        arr.push(value())
        ws()
        if (text[i] === ',') {
          i++
          continue
        }
        if (text[i] === ']') {
          i++
          return arr
        }
        fail('expected “,” or “]”.')
      }
    }
    if (c === '"') return str()
    const m = /^(-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 64))
    if (!m) return fail(c === undefined ? 'the file ends too soon.' : `unexpected “${c}”.`)
    i += m[0].length
    return m[0] === 'true' ? true : m[0] === 'false' ? false : m[0] === 'null' ? null : Number(m[0])
  }
  const result = value()
  ws()
  if (i < text.length) fail('there is more after the end of the data.')
  return { value: result, lineOf: (obj) => lines.get(obj) ?? 1 }
}
