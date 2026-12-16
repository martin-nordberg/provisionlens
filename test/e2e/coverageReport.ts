import MCR from 'monocart-coverage-reports'
import { coverageOptions } from './coverage.ts'

// The e2e coverage run's teardown: writes the report to coverage/e2e (index.html, lcov.info and a summary)
// [test coverage review 2026-12-16, T10].

export default async function writeCoverage(): Promise<void> {
  await MCR(coverageOptions).generate()
}
