import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { LedgerValue, type LedgerValueProps, ledgerValueState } from '@/app/components/LedgerValue.tsx'
import { TooltipProvider } from '@/components/ui/tooltip'

// P15.1 [U8 in docs/unification.md, FR-LED-6, D: OQ-ROLE-11]: one look for a plan value the ledger holds: the
// ledger's value and its source, an override in this scenario, or a warning when the ledger lacks it.

const base: LedgerValueProps = {
  label: 'Balance',
  tip: 'Value of the account on the base date.',
  type: 'currency',
  ledgerValue: 12_345,
  source: <a href="#checking">Checking</a>,
  asOf: '2026-12-31',
  override: undefined,
  onOverride: () => {},
}

const html = (p: Partial<LedgerValueProps>) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <LedgerValue {...base} {...p} />
    </TooltipProvider>,
  )
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

test('the three states', () => {
  expect(ledgerValueState(100, undefined)).toBe('ledger')
  expect(ledgerValueState(100, 90)).toBe('overridden')
  expect(ledgerValueState(undefined, undefined)).toBe('missing')
  expect(ledgerValueState(undefined, 0)).toBe('overridden')
})

test('from the ledger: the value, its account and date, and the override action', () => {
  const h = html({})
  expect(h).toContain('data-ledger-value="ledger"')
  expect(text(h)).toContain('$12,345')
  expect(text(h)).toContain('from Checking , as of 2026-12-31')
  expect(h).toContain('href="#checking"')
  expect(text(h)).toContain('Override in this scenario')
  expect(h).not.toContain('<input')
})

test('overridden: an input with the override, the ledger’s figure, and a reset', () => {
  const h = html({ override: 9_000 })
  expect(h).toContain('data-ledger-value="overridden"')
  expect(h).toMatch(/<input[^>]*value="\$9,000"/)
  expect(text(h)).toContain('Overridden in this scenario.')
  expect(text(h)).toContain('The ledger’s is $12,345')
  expect(text(h)).toContain('Use the ledger')
  expect(text(h)).not.toContain('Save to the account')
})

test('overridden with a fact the account can hold: Save to the account', () => {
  expect(text(html({ override: 0.05, type: 'percent', onSaveToAccount: () => {} }))).toContain('Save to the account')
})

test('missing: a warning that links to the account, and the override action; no reset once overridden', () => {
  const h = html({ ledgerValue: undefined, asOf: undefined })
  expect(h).toContain('data-ledger-value="missing"')
  expect(text(h)).toContain('Not in the ledger')
  expect(text(h)).toContain('Enter it on Checking , or for this scenario only.')
  const o = text(html({ ledgerValue: undefined, override: 100 }))
  expect(o).toContain('The ledger has none')
  expect(o).not.toContain('Use the ledger')
})
