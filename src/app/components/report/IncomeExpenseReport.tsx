import { type ReactNode, useMemo } from 'react'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import type { ColumnSpec, LabeledRange } from '@/ledger/reports/columns.ts'
import { reportCsvRows } from '@/ledger/reports/csv.ts'
import {
  buildSection,
  columnAmounts,
  type Grouping,
  type ReportRow,
  type ReportSection,
} from '@/ledger/reports/grouping.ts'
import { ReportActions } from './ReportActions.tsx'
import { ReportTable } from './ReportTable.tsx'
import { useLedger, useRangeTotalsOrEmpty, useReportTrail } from './useReport.ts'

// A report of income and expenses over some ranges [RPT-LED-2, RPT-LED-8, RPT-LED-9]: the two sections, grouped,
// and net income, on the report template with CSV, printing and saved views.

/** Income and expense sections and net income for the ranges. */
export function useIncomeExpense(ranges: readonly LabeledRange[], group: Grouping) {
  const ledger = useLedger()
  const byVendor = group === 'vendor'
  const totals = useRangeTotalsOrEmpty([...ranges], { byVendor })
  return useMemo(() => {
    const amounts = columnAmounts(totals, ledger.accounts, ranges.length, byVendor)
    const income = buildSection('income', 'Income', 'INCOME', group, ledger, amounts, ranges.length)
    const expenses = buildSection('expenses', 'Expenses', 'EXPENSE', group, ledger, amounts, ranges.length)
    return { income, expenses, netIncome: income.totals.map((v, i) => v - expenses.totals[i]!) }
  }, [totals, ledger, ranges.length, group, byVendor])
}

export function IncomeExpenseReport({
  label,
  title,
  printTitle,
  filters,
  ranges,
  columns,
  group,
  hideZero,
  renderAfterRow,
  chart,
  sections: pick = (s) => s,
}: {
  /** The report's name, for its regions. */
  label: string
  /** The report and its period, for the trail, the CSV file and saved views. */
  title: string
  printTitle: string
  filters: ReactNode
  ranges: readonly LabeledRange[]
  columns: readonly ColumnSpec[]
  group: Grouping
  hideZero: boolean
  renderAfterRow?: (row: ReportRow) => ReactNode
  chart?: ReactNode
  /** Which sections to show (all by default). */
  sections?: (all: ReportSection[]) => ReportSection[]
}) {
  const { income, expenses, netIncome } = useIncomeExpense(ranges, group)
  const trail = useReportTrail(title)
  const sections = pick([income, expenses])
  const totalLines =
    sections.length === 2 ? [{ label: 'Net income (income − expenses)', values: netIncome, testId: 'net-income' }] : []
  return (
    <ReportTemplate
      label={label}
      printTitle={printTitle}
      filters={
        <>
          {filters}
          <ReportActions title={title} csvRows={() => reportCsvRows(sections, columns, totalLines, { hideZero })} />
        </>
      }
      chart={chart}
      table={
        <ReportTable
          caption={title}
          columns={columns}
          ranges={ranges}
          sections={sections}
          totalLines={totalLines}
          hideZero={hideZero}
          trail={trail}
          renderAfterRow={renderAfterRow}
        />
      }
    />
  )
}
