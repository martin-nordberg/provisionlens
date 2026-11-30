import { Link, useSearch } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS, centsTick, ReportChart, roleColors } from '@/app/components/charts/reportCharts.tsx'
import { DataTable } from '@/app/components/report/DataTable.tsx'
import { DrillLink } from '@/app/components/report/DrillLink.tsx'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { HideZeroToggle } from '@/app/components/report/ReportFilters.tsx'
import { ReportPeriodPicker } from '@/app/components/report/ReportPeriodPicker.tsx'
import { ReportTable } from '@/app/components/report/ReportTable.tsx'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { SpanSelect } from '@/app/components/report/SpanSelect.tsx'
import { useLedger, useRangeTotalsOrEmpty, useReportTrail, useSetSearch } from '@/app/components/report/useReport.ts'
import { ReportTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { Button } from '@/components/ui/button'
import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import { rangeColumns } from '@/ledger/reports/columns.ts'
import { csvCents, reportCsvRows } from '@/ledger/reports/csv.ts'
import { givingSections } from '@/ledger/reports/giving.ts'
import { columnAmounts } from '@/ledger/reports/grouping.ts'
import { recentMonths, yearRanges } from '@/ledger/reports/multiPeriod.ts'
import { addDays, resolvePeriod } from '@/ledger/reports/periods.ts'
import { assertionProblems } from '@/ledger/reports/review.ts'
import { vendorTotals } from '@/ledger/reports/vendors.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Vendors [RPT-LED-10]: the top vendors in a period, and one vendor's history. Past › Giving [RPT-LED-12]:
// giving by recipient and year, deductible and not. Past › Review queue [RPT-LED-18]: what needs a look.

const NONE: never[] = []

export type VendorReportSearch = { period: string; vendor?: string }
export type GivingSearch = { period: string; years?: number; hideZero?: boolean }
export type ReviewSearch = { days?: number }

export const givingYears = [1, 2, 3, 5, 10] as const
export const reviewDays = [7, 14, 30, 60, 90] as const

// ---- Vendors ----

export function VendorReportPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Vendors"
        description="Who you paid most, and who paid you, in a period; and one vendor’s history."
      />
      {file ? <VendorReport /> : <NoPlensFile />}
    </div>
  )
}

function VendorReport() {
  const search = useSearch({ from: '/past/vendor-report' })
  return search.vendor ? <VendorHistory vndrId={search.vendor} /> : <TopVendors period={search.period} />
}

function TopVendors({ period }: { period: string }) {
  const set = useSetSearch<VendorReportSearch>()
  const ledger = useLedger()
  const p = resolvePeriod(period, todayIso())
  const range = { start: p.start, end: p.end, label: p.label }
  const totals = useRangeTotalsOrEmpty([range], { byVendor: true })
  const activity =
    useStoreQuery(getStoreClient(), 'reports', 'vendorActivity', { start: p.start, end: p.end }).data ?? NONE
  const rows = useMemo(() => {
    const byVendor = vendorTotals(totals, ledger.accounts, 1)
    const name = new Map(ledger.vendors.map((v) => [v.id as string, v.name as string]))
    return activity
      .map((a) => ({
        ...a,
        name: name.get(a.vndrId) ?? 'Unknown vendor',
        spent: byVendor.get(a.vndrId)?.spent[0] ?? 0,
        received: byVendor.get(a.vndrId)?.received[0] ?? 0,
      }))
      .sort((x, y) => y.spent - x.spent || y.received - x.received || x.name.localeCompare(y.name))
  }, [totals, activity, ledger])
  const title = `Vendors ${p.label}`
  const trail = useReportTrail(title)
  const expenseIds = ledger.accounts.filter((a) => a.acctType === 'EXPENSE').map((a) => a.id as string)
  const incomeIds = ledger.accounts.filter((a) => a.acctType === 'INCOME').map((a) => a.id as string)
  const top = rows.filter((r) => r.spent > 0).slice(0, 10)
  return (
    <ReportTemplate
      label="Vendors"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker period={period} onChange={(period) => set({ period })} tip={REPORT_TIPS.period} />
          <ReportActions
            title={title}
            csvRows={() => [
              ['Vendor', 'Transactions', 'Spent', 'Received', 'Last'],
              ...rows.map((r) => [r.name, String(r.count), csvCents(r.spent), csvCents(r.received), r.lastDate]),
            ]}
          />
        </>
      }
      chart={
        <ReportChart title={`Top vendors by spending, ${p.label}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={top} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid-line)" horizontal={false} />
              <XAxis type="number" tick={AXIS} tickFormatter={centsTick} stroke="var(--grid-line)" />
              <YAxis type="category" dataKey="name" tick={AXIS} width={140} stroke="var(--grid-line)" />
              <Tooltip formatter={(v) => formatCents(Number(v))} cursor={{ fill: 'var(--accent)' }} />
              <Bar dataKey="spent" name="Spent" fill={roleColors.spending} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <DataTable
          caption={title}
          className="max-w-3xl"
          columns={['Vendor', 'Transactions', 'Spent', 'Received', 'Last']}
          rows={rows.map((r) => ({
            key: r.vndrId,
            testId: 'vendor-row',
            cells: [
              <button key="v" type="button" className="hover:underline" onClick={() => set({ vendor: r.vndrId })}>
                {r.name}
              </button>,
              String(r.count),
              <DrillLink
                key="s"
                drill={{ acctIds: expenseIds, vndrId: r.vndrId }}
                range={range}
                label={`${r.name}, ${p.label}`}
                trail={trail}
              >
                {formatCents(r.spent)}
              </DrillLink>,
              <DrillLink
                key="r"
                drill={{ acctIds: incomeIds, vndrId: r.vndrId }}
                range={range}
                label={`${r.name}, ${p.label}`}
                trail={trail}
              >
                {formatCents(r.received)}
              </DrillLink>,
              formatDate(r.lastDate),
            ],
          }))}
        />
      }
    />
  )
}

function VendorHistory({ vndrId }: { vndrId: string }) {
  const set = useSetSearch<VendorReportSearch>()
  const ledger = useLedger()
  const months = useMemo(() => recentMonths(24, todayIso()), [])
  const totals = useRangeTotalsOrEmpty(months, { byVendor: true })
  const v = useMemo(
    () => vendorTotals(totals, ledger.accounts, months.length).get(vndrId),
    [totals, ledger, months, vndrId],
  )
  const name = ledger.vendors.find((x) => x.id === vndrId)?.name ?? 'Vendor'
  const title = `Vendors ${name}`
  const trail = useReportTrail(title)
  const expenseIds = ledger.accounts.filter((a) => a.acctType === 'EXPENSE').map((a) => a.id as string)
  const incomeIds = ledger.accounts.filter((a) => a.acctType === 'INCOME').map((a) => a.id as string)
  const data = months.map((m, i) => ({ label: m.label, spent: v?.spent[i] ?? 0, received: v?.received[i] ?? 0 }))
  return (
    <ReportTemplate
      label="Vendor history"
      printTitle={`${name}, the last 24 months`}
      filters={
        <>
          <Button size="sm" variant="ghost" onClick={() => set({ vendor: undefined })}>
            <ArrowLeft className="size-3.5" /> All vendors
          </Button>
          <h3 className="font-medium">{name}</h3>
          <Link to="/past/transactions" search={{ vendor: vndrId, trail }} className="text-sm hover:underline">
            Every transaction with {name}
          </Link>
          <ReportActions
            title={title}
            csvRows={() => [
              ['Month', 'Spent', 'Received'],
              ...data.map((d) => [d.label, csvCents(d.spent), csvCents(d.received)]),
            ]}
          />
        </>
      }
      chart={
        <ReportChart
          title={`${name} by month`}
          legend={[
            { label: 'Spent', color: roleColors.spending, bar: true },
            { label: 'Received', color: roleColors.income, bar: true },
          ]}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--grid-line)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="var(--grid-line)" minTickGap={16} />
              <YAxis tick={AXIS} tickFormatter={centsTick} width={56} stroke="var(--grid-line)" />
              <Tooltip formatter={(x) => formatCents(Number(x))} />
              <Bar dataKey="spent" name="Spent" fill={roleColors.spending} isAnimationActive={false} />
              <Bar dataKey="received" name="Received" fill={roleColors.income} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ReportChart>
      }
      table={
        <DataTable
          caption={`${name} by month`}
          className="max-w-xl"
          columns={['Month', 'Spent', 'Received']}
          rows={[...data].reverse().map((d, j) => {
            const m = months[months.length - 1 - j]!
            return {
              key: d.label,
              cells: [
                d.label,
                <DrillLink
                  key="s"
                  drill={{ acctIds: expenseIds, vndrId }}
                  range={m}
                  label={`${name}, ${d.label}`}
                  trail={trail}
                >
                  {formatCents(d.spent)}
                </DrillLink>,
                <DrillLink
                  key="r"
                  drill={{ acctIds: incomeIds, vndrId }}
                  range={m}
                  label={`${name}, ${d.label}`}
                  trail={trail}
                >
                  {formatCents(d.received)}
                </DrillLink>,
              ],
            }
          })}
        />
      }
    />
  )
}

// ---- Giving ----

export function GivingPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Giving"
        description="Giving by recipient and year: charitable giving you can deduct, and gifts you can’t. Accounts count as giving by their role."
      />
      {file ? <Giving /> : <NoPlensFile />}
    </div>
  )
}

function Giving() {
  const search = useSearch({ from: '/past/giving' })
  const years = search.years ?? 3
  const hideZero = search.hideZero ?? false
  const set = useSetSearch<GivingSearch>()
  const ledger = useLedger()
  const year = Number(search.period.slice(0, 4))
  const ranges = yearRanges(year, years, todayIso())
  const totals = useRangeTotalsOrEmpty(ranges, { byVendor: true })
  const { deductible, notDeductible, total } = useMemo(
    () => givingSections(ledger, columnAmounts(totals, ledger.accounts, ranges.length, true), ranges.length),
    [totals, ledger, ranges.length],
  )
  const columns = rangeColumns(ranges.map((r) => r.label))
  const title = years === 1 ? `Giving ${year}` : `Giving ${year - years + 1}–${year}`
  const trail = useReportTrail(title)
  const totalLines = [{ label: 'Total giving', values: total, testId: 'giving-total' }]
  return (
    <ReportTemplate
      label="Giving"
      printTitle={title}
      filters={
        <>
          <ReportPeriodPicker
            period={search.period}
            onChange={(period) => set({ period })}
            label="Year"
            tip={REPORT_TIPS.period}
            kinds={['year']}
          />
          <SpanSelect
            id="giving-years"
            label="Years"
            tip={REPORT_TIPS.givingYears}
            value={years}
            choices={givingYears}
            format={(n) => (n === 1 ? 'This year only' : `${n} years`)}
            onChange={(n) => set({ years: n === 3 ? undefined : n })}
          />
          <HideZeroToggle value={hideZero} onChange={(v) => set({ hideZero: v || undefined })} />
          <ReportActions
            title={title}
            csvRows={() => reportCsvRows([deductible, notDeductible], columns, totalLines, { hideZero })}
          />
        </>
      }
      table={
        <ReportTable
          caption={title}
          columns={columns}
          ranges={ranges}
          sections={[deductible, notDeductible]}
          totalLines={totalLines}
          hideZero={hideZero}
          trail={trail}
        />
      }
    />
  )
}

// ---- Review queue ----

export function ReviewQueuePage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="p-4">
      <PageHeader
        title="Review queue"
        description="Transactions marked for review, transactions that haven’t cleared in a while, and balance checks that need attention."
      />
      {file ? <ReviewQueue /> : <NoPlensFile />}
    </div>
  )
}

/** How many items the review queue lists, for Home [FR-UI-34]. */
export function useReviewCount(days = 30): number {
  const client = getStoreClient()
  const today = todayIso()
  const review = useStoreQuery(client, 'reports', 'filterTransactions', { needsReview: true, limit: 1000 }).data
  const uncleared = useStoreQuery(client, 'reports', 'filterTransactions', {
    cleared: 'uncleared',
    end: addDays(today, -days),
    limit: 1000,
  }).data
  const statuses = useStoreQuery(client, 'reports', 'assertionStatuses').data
  return (review?.length ?? 0) + (uncleared?.length ?? 0) + assertionProblems(statuses ?? NONE, today, 45).length
}

function ReviewQueue() {
  const search = useSearch({ from: '/past/review' })
  const days = search.days ?? 30
  const set = useSetSearch<ReviewSearch>()
  const ledger = useLedger()
  const client = getStoreClient()
  const today = todayIso()
  const before = addDays(today, -days)
  const review = useStoreQuery(client, 'reports', 'filterTransactions', { needsReview: true }).data ?? NONE
  const uncleared =
    useStoreQuery(client, 'reports', 'filterTransactions', { cleared: 'uncleared', end: before }).data ?? NONE
  const statuses = useStoreQuery(client, 'reports', 'assertionStatuses').data ?? NONE
  const problems = assertionProblems(statuses, today, 45)
  const pathOf = new Map(ledger.accounts.map((a) => [a.id as string, accountCategoryPath(a, ledger.categories)]))
  const vendorName = new Map(ledger.vendors.map((v) => [v.id as string, v.name as string]))
  const trail = useReportTrail('Review queue')
  // At most 500 of each are listed; the headings give the counts [NFR-RPT-1].
  const txnRows = (txns: typeof review, kind: string) =>
    txns.slice(0, 500).map((t) => {
      const acctId =
        t.entries.find((e) =>
          ledger.accounts.some((a) => a.id === e.acctId && (a.acctType === 'ASSET' || a.acctType === 'LIABILITY')),
        )?.acctId ?? t.entries[0]?.acctId
      return {
        key: `${kind}-${t.id}`,
        testId: `review-${kind}`,
        cells: [
          acctId ? (
            <Link
              key="d"
              to="/past/register/$acctId"
              params={{ acctId }}
              search={{ trail, select: t.id }}
              className="hover:underline"
            >
              {formatDate(t.postDate)}
            </Link>
          ) : (
            formatDate(t.postDate)
          ),
          [t.vndrId ? vendorName.get(t.vndrId) : '', t.description].filter(Boolean).join(' — '),
          acctId ? (pathOf.get(acctId) ?? '') : '',
          formatCents(t.entries.reduce((s, e) => s + e.debit, 0)),
        ],
      }
    })
  const none = (text: string) => <p className="text-muted-foreground text-sm">{text}</p>
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div role="toolbar" aria-label="Report filters" className="flex items-center gap-2">
        <SpanSelect
          id="review-days"
          label="Not cleared after"
          tip={REPORT_TIPS.reviewDays}
          value={days}
          choices={reviewDays}
          format={(n) => `${n} days`}
          onChange={(n) => set({ days: n === 30 ? undefined : n })}
        />
      </div>
      <section aria-label="Needs review">
        <h3 className="mb-1 font-medium">Needs review ({review.length})</h3>
        {review.length === 0 ? (
          none('Nothing is marked for review. Imported transactions whose category was guessed appear here.')
        ) : (
          <DataTable
            caption="Needs review"
            columns={['Date', 'Transaction', 'Account', 'Amount']}
            textColumns={3}
            rows={txnRows(review, 'flagged')}
          />
        )}
      </section>
      <section aria-label="Not cleared">
        <h3 className="mb-1 font-medium">
          Not cleared after {days} days ({uncleared.length})
        </h3>
        {uncleared.length === 0 ? (
          none(`Everything posted before ${formatDate(before)} has cleared.`)
        ) : (
          <DataTable
            caption="Not cleared"
            columns={['Date', 'Transaction', 'Account', 'Amount']}
            textColumns={3}
            rows={txnRows(uncleared, 'uncleared')}
          />
        )}
      </section>
      <section aria-label="Balance checks">
        <h3 className="mb-1 font-medium">Balance checks ({problems.length})</h3>
        {problems.length === 0 ? (
          none('Every balance check agrees with its register, and none is more than 45 days old.')
        ) : (
          <DataTable
            caption="Balance checks"
            columns={['Account', 'Date', 'Problem']}
            textColumns={3}
            rows={problems.map((p) => ({
              key: `${p.kind}-${p.acctId}-${p.date}`,
              testId: `review-${p.kind}`,
              cells: [
                <Link
                  key="a"
                  to="/past/register/$acctId"
                  params={{ acctId: p.acctId }}
                  search={{ trail }}
                  className="hover:underline"
                >
                  {pathOf.get(p.acctId) ?? 'Unknown account'}
                </Link>,
                formatDate(p.date),
                p.kind === 'failed'
                  ? `The statement says ${formatCents(p.stated)}; the register says ${formatCents(p.balance)}.`
                  : 'The latest balance check is more than 45 days old. Check the account against a recent statement.',
              ],
            }))}
          />
        )}
      </section>
    </div>
  )
}
