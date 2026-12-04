import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { CompactTable } from '@/app/components/table/CompactTable.tsx'
import { TableHeading } from '@/app/components/table/TableHeading.tsx'
import { TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { TooltipProvider } from '@/components/ui/tooltip'

// P14.1 [FR-UI-28, D: OQ-UI-17]: the three table styles, and headings that are never visibly blank.

const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <table>
        <thead>
          <tr>{node}</tr>
        </thead>
      </table>
    </TooltipProvider>,
  )

test('report headings are light grey and medium; entry headings blue; numbers right-aligned; no monospace', () => {
  expect(thClass('report')).toContain('text-muted-foreground')
  expect(thClass('report')).toContain('font-medium')
  expect(thClass('entry')).toContain('text-brand')
  expect(thClass('compact', true)).toContain('text-right')
  expect(tdClass('report', true)).toContain('tabular-nums')
  expect(TABLE.compact).toContain('text-xs')
  for (const style of ['report', 'compact', 'entry'] as const)
    expect([thClass(style), tdClass(style, true), TABLE[style]].join(' ')).not.toContain('font-mono')
})

test('a heading shows its label, with a tooltip when it has one', () => {
  expect(html(<TableHeading style="report" label="Balance" num />)).toContain('>Balance</th>')
  const tipped = html(<TableHeading style="entry" label="Owed" tip="What's owed at the year's end." />)
  expect(tipped).toContain('cursor-help')
  expect(tipped).toContain('Owed')
})

test('an icon-only column has a label for screen readers and nothing to see', () => {
  expect(html(<TableHeading style="entry" label="Edit" iconOnly />)).toContain('<span class="sr-only">Edit</span>')
})

test('a compact table: report style at 12 px, numbers right-aligned, totals emphasized', () => {
  const out = renderToStaticMarkup(
    <TooltipProvider>
      <CompactTable
        label="Payoff strategies"
        columns={[{ header: 'Strategy' }, { header: 'Interest', num: true }]}
        rows={[
          { key: 'a', cells: ['Avalanche', '$1,200'] },
          { key: 't', cells: ['Total', '$1,200'], total: true },
        ]}
      />
    </TooltipProvider>,
  )
  expect(out).toContain('aria-label="Payoff strategies"')
  expect(out).toContain('text-xs')
  expect(out).toContain('border-t-2 font-semibold')
  expect(out).toMatch(/text-right tabular-nums">\$1,200/)
  expect(out).not.toContain('font-mono')
})
