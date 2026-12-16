import { rmSync } from 'node:fs'
import { coverageOptions } from './coverage.ts'

// The e2e coverage run's setup: clears the last run's report and cache [test coverage review 2026-12-16, T10].

export default function clearCoverage(): void {
  rmSync(coverageOptions.outputDir!, { recursive: true, force: true })
}
