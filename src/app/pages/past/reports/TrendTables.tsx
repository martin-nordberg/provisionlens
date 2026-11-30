import { useSearch } from '@tanstack/react-router'
import { IncomeExpenseReport } from '@/app/components/report/IncomeExpenseReport.tsx'
import { GroupSelect, HideZeroToggle } from '@/app/components/report/ReportFilters.tsx'
import { ReportPeriodPicker } from '@/app/components/report/ReportPeriodPicker.tsx'
import { printTitle, type ReportSearch, withDefaults } from '@/app/components/report/reportSearch.ts'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { useSetSearch } from '@/app/components/report/useReport.ts'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { monthlyAveragesLayout, yearOverYearLayout } from '@/ledger/reports/layouts.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Year over Year [RPT-LED-8] and Monthly Averages [RPT-LED-9]: each category over several years with the
// change from last year, and each category's average and median month over a span of complete months. (The
// averages also seed next year's budget, FR-BUD-12, when the budget arrives.)

const selectClass = 'h-8 rounded-md border bg-background px-2 text-sm'

export type YearOverYearSearch = ReportSearch & { years?: number }
export type MonthlyAveragesSearch = Omit<ReportSearch, 'period'> & { period?: string; months?: number }

export const yearChoices = [1, 2, 3, 4, 5, 10] as const
export const monthChoices = [3, 6, 12, 24, 36] as const

export function YearOverYearPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Year over Year"
        description="Each category this year against earlier years, with the change from last year. This year so far is compared with earlier years to the same date."
      />
      {file ? <YearOverYear /> : <NoPlensFile />}
    </div>
  )
}

function YearOverYear() {
  const raw = useSearch({ from: '/past/year-over-year' })
  const search = withDefaults(raw)
  const years = raw.years ?? 3
  const set = useSetSearch<YearOverYearSearch>()
  const year = Number(search.period.slice(0, 4))
  const { ranges, columns } = yearOverYearLayout(year, years, todayIso())
  const title = `Year over Year ${year - years}–${year}`
  return (
    <IncomeExpenseReport
      label="Year over Year"
      title={title}
      printTitle={printTitle(title, search)}
      ranges={ranges}
      columns={columns}
      group={search.group}
      hideZero={search.hideZero}
      filters={
        <>
          <ReportPeriodPicker
            period={search.period}
            onChange={(period) => set({ period })}
            label="Year"
            tip={REPORT_TIPS.period}
            kinds={['year']}
          />
          <div className="flex items-center gap-1">
            <TipLabel htmlFor="yoy-years" tip={REPORT_TIPS.years}>
              Against
            </TipLabel>
            <select
              id="yoy-years"
              className={selectClass}
              value={years}
              onChange={(e) => set({ years: Number(e.target.value) === 3 ? undefined : Number(e.target.value) })}
            >
              {yearChoices.map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? 'Last year' : `The last ${n} years`}
                </option>
              ))}
            </select>
          </div>
          <GroupSelect value={search.group} onChange={(group) => set({ group })} />
          <HideZeroToggle value={search.hideZero} onChange={(hideZero) => set({ hideZero })} />
        </>
      }
    />
  )
}

export function MonthlyAveragesPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Monthly Averages"
        description="Each category’s average and median month over a span of complete months."
      />
      {file ? <MonthlyAverages /> : <NoPlensFile />}
    </div>
  )
}

function MonthlyAverages() {
  const raw = useSearch({ from: '/past/monthly-averages' })
  const search = withDefaults({ ...raw, period: '' })
  const months = raw.months ?? 12
  const set = useSetSearch<MonthlyAveragesSearch>()
  const { ranges, columns } = monthlyAveragesLayout(months, todayIso())
  const span = `${ranges[0]!.label} – ${ranges.at(-1)!.label}`
  const title = `Monthly Averages ${span}`
  return (
    <IncomeExpenseReport
      label="Monthly Averages"
      title={title}
      printTitle={printTitle(title, search)}
      ranges={ranges}
      columns={columns}
      group={search.group}
      hideZero={search.hideZero}
      filters={
        <>
          <div className="flex items-center gap-1">
            <TipLabel htmlFor="avg-months" tip={REPORT_TIPS.months}>
              Over
            </TipLabel>
            <select
              id="avg-months"
              className={selectClass}
              value={months}
              onChange={(e) => set({ months: Number(e.target.value) === 12 ? undefined : Number(e.target.value) })}
            >
              {monthChoices.map((n) => (
                <option key={n} value={n}>
                  The last {n} complete months
                </option>
              ))}
            </select>
          </div>
          <span className="text-muted-foreground text-xs" data-testid="averages-span">
            {span}
          </span>
          <GroupSelect value={search.group} onChange={(group) => set({ group })} />
          <HideZeroToggle value={search.hideZero} onChange={(hideZero) => set({ hideZero })} />
        </>
      }
    />
  )
}
