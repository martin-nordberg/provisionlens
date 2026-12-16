import { defineConfig, devices } from '@playwright/test'

// `bun run e2e:coverage` (E2E_COVERAGE=1): coverage of the UI code, see test/e2e/coverage.ts.
const coverage = !!process.env.E2E_COVERAGE

export default defineConfig({
  fullyParallel: true,
  // Each page runs its own engine worker pool; more parallel pages starve the CPU.
  workers: 2,
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { trace: 'retain-on-failure' },
  ...(coverage ? { globalSetup: './test/e2e/coverageSetup.ts', globalTeardown: './test/e2e/coverageReport.ts' } : {}),
  projects: [
    {
      // The built app, as users get it.
      name: 'chromium',
      testDir: './test/e2e',
      testMatch: '**/*.e2e.ts',
      testIgnore: '**/reportSpeed.e2e.ts',
      // Tests start as returning visitors who have seen the first-run disclaimer (FirstRun.tsx); its own test resets it.
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: 'http://localhost:4173',
        storageState: 'test/e2e/returning.json',
      },
    },
    {
      // Timings [NFR-RPT-1]: run after the other projects, alone, so other tests don't compete for the CPU.
      name: 'speed',
      testDir: './test/e2e',
      testMatch: '**/reportSpeed.e2e.ts',
      dependencies: ['chromium', 'browser'],
      // Tests start as returning visitors who have seen the first-run disclaimer (FirstRun.tsx); its own test resets it.
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: 'http://localhost:4173',
        storageState: 'test/e2e/returning.json',
      },
    },
    {
      // Browser-only store code (SQLite WASM, OPFS, Web Crypto) run in a worker by test/browser/harness.
      name: 'browser',
      testDir: './test/browser',
      testMatch: '**/*.browser.ts',
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5198' },
    },
  ],
  webServer: [
    {
      command: 'bun run build && bun run preview --port 4173 --strictPort',
      url: 'http://localhost:4173',
      // A coverage run needs its own build, with source maps.
      reuseExistingServer: !process.env.CI && !coverage,
      timeout: 120_000,
    },
    {
      command: 'bunx --bun vite --config test/browser/vite.config.ts',
      url: 'http://localhost:5198',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
})
