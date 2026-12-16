import { test as base } from '@playwright/test'
import MCR, { type CoverageReportOptions } from 'monocart-coverage-reports'

// Which UI code the e2e tests run [test coverage review 2026-12-16, T10]: with E2E_COVERAGE=1 (`bun run e2e:coverage`)
// each test's page records Chromium's V8 coverage, mapped through the build's source maps to src/ by
// monocart-coverage-reports, with branches. Only the page's own scripts: the engine and store workers, and pages a
// test opens in contexts of its own, aren't measured. The e2e files import `test` from here; the rest is Playwright's.

export * from '@playwright/test'

export const coverageOn = !!process.env.E2E_COVERAGE

export const coverageOptions: CoverageReportOptions = {
  name: 'ProvisionLens e2e coverage',
  outputDir: './coverage/e2e',
  // The app's own bundles, not the service worker or Vite's helpers.
  entryFilter: (entry) => /\/assets\/.*\.js$/.test(entry.url),
  sourceFilter: (path) => path.startsWith('src/') && !path.startsWith('src/components/ui/'),
  reports: ['v8', 'lcovonly', 'console-summary'],
  cleanCache: false,
}

export const test = base.extend<{ recordCoverage: undefined }>({
  recordCoverage: [
    async ({ page }, use) => {
      if (!coverageOn) return use(undefined)
      await page.coverage.startJSCoverage({ resetOnNavigation: false })
      await use(undefined)
      await MCR(coverageOptions).add(await page.coverage.stopJSCoverage())
    },
    { auto: true },
  ],
})
