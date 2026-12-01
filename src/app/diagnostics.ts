import { federalRules, limitRules, medicareRules, scRules, ssaRules } from '@/engine/rules/tables.ts'

// Copy diagnostics [FR-HLP-12, FR-PRD-6]: what the developer needs to help, and never household data: the app version,
// the rule tables' years, the browser, and recent errors with anything that could be the household's (names in
// quotes, file names, amounts, dates, numbers, e-mail addresses) taken out. There is no telemetry: this is only ever
// copied to the clipboard by the user.

const MAX_ERRORS = 10
const recent: { at: string; message: string }[] = []

/** Removes anything from a message that could be the household's own data. */
export function scrub(message: string): string {
  return (
    message
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '‹email›')
      .replace(/[“"'‘][^”"'’]*[”"'’]/g, '‹text›')
      // A file name after the verbs the app's messages use ("Could not open Our family.plens: …"), spaces and all.
      .replace(
        /\b(open|save|create|copy|import|as)\s+[^:;\n]*?\.(plens|yaml|yml|csv|ofx|qfx|checquery)\b/gi,
        '$1 ‹file›',
      )
      .replace(/[^\s/\\]+\.(plens|yaml|yml|csv|ofx|qfx|checquery)\b/gi, '‹file›')
      .replace(/\$\s?[\d,]+(\.\d+)?/g, '‹amount›')
      .replace(/\b\d{4}-\d{2}(-\d{2})?\b/g, '‹date›')
      .replace(/\b\d[\d,.]*\b/g, '‹n›')
      .slice(0, 300)
  )
}

/** Records an error for the diagnostics (scrubbed as it's kept). */
export function noteError(message: string): void {
  recent.push({ at: new Date().toISOString().slice(0, 19), message: scrub(message) })
  if (recent.length > MAX_ERRORS) recent.shift()
}

/** Listens for uncaught errors and rejections. */
export function installErrorCapture(): void {
  window.addEventListener('error', (e) => noteError(e.message || String(e.error)))
  window.addEventListener('unhandledrejection', (e) =>
    noteError(e.reason instanceof Error ? e.reason.message : String(e.reason)),
  )
}

export interface DiagnosticsInput {
  version: string
  userAgent: string
  errors: readonly { at: string; message: string }[]
}

/** The diagnostics text (pure). */
export function diagnosticsReport(i: DiagnosticsInput): string {
  const rules = [
    `IRS tax ${federalRules.latestYear}`,
    `IRS limits ${limitRules.latestYear}`,
    `SSA COLA ${ssaRules.latestColaYear}`,
    `Medicare ${medicareRules.latestYear}`,
    `SC ${scRules.latestYear}`,
  ].join(', ')
  return [
    `ProvisionLens ${i.version}`,
    `Rule tables: ${rules}`,
    `Browser: ${i.userAgent}`,
    `Recent errors (${i.errors.length}):`,
    ...(i.errors.length ? i.errors.map((e) => `  ${e.at} ${scrub(e.message)}`) : ['  none']),
  ].join('\n')
}

export function currentDiagnostics(): string {
  return diagnosticsReport({ version: __APP_VERSION__, userAgent: navigator.userAgent, errors: recent })
}
