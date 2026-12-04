import { Link, useRouterState, useSearch } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import type { TransactionsSearch } from '@/app/components/report/DrillLink.tsx'
import { ReportActions } from '@/app/components/report/ReportActions.tsx'
import { REPORT_TIPS } from '@/app/components/report/reportTips.ts'
import { useSetSearch } from '@/app/components/report/useReport.ts'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { HEAD, HEAD_ROW, ROW, thClass } from '@/app/components/table/tableStyles.ts'
import { RegisterTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts, useCategories, useVendors } from '@/app/ledger/ledgerData.ts'
import type { Crumb } from '@/app/shell/Breadcrumbs.tsx'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import { csvCents } from '@/ledger/reports/csv.ts'
import { drilledAmount } from '@/ledger/reports/drill.ts'
import type { TransactionFilter } from '@/ledger/services/reports/IReportQrySvc.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'
import { AmountField } from '../register/registerFields.tsx'

// Past › Transaction search: a filtered register [RPT-LED-11, FR-RPT-3]. Filters by dates, account, vendor, amount,
// text, needs-review and cleared; the results are a register, exported as CSV or saved as a view [FR-RPT-7]. Report
// amounts drill down to it, and its total is the amount drilled into: each transaction's amount is its entries in
// the filtered accounts [NFR-TEST-16].

const NONE: never[] = []
const LIMIT = 10_000
/** Rows drawn at first; the total always covers every match [NFR-RPT-1]. */
const SHOWN = 500

/** The store filter for the page's search params. */
export function filterOf(search: TransactionsSearch): TransactionFilter {
  return {
    ...(search.start ? { start: search.start } : {}),
    ...(search.end ? { end: search.end } : {}),
    ...(search.accts ? { acctIds: search.accts.split(',').filter(Boolean) } : {}),
    ...(search.vendor ? { vndrId: search.vendor } : {}),
    ...(search.text ? { text: search.text } : {}),
    ...(search.min !== undefined ? { minCents: search.min } : {}),
    ...(search.max !== undefined ? { maxCents: search.max } : {}),
    ...(search.review ? { needsReview: true } : {}),
    ...(search.cleared ? { cleared: search.cleared } : {}),
    limit: LIMIT,
  }
}

export function TransactionsPage() {
  const file = usePlensFile((s) => s.file)
  const search = useSearch({ from: '/past/transactions' })
  return (
    <div className="flex min-h-0 flex-1 flex-col p-4">
      <PageHeader
        title={search.label ?? 'Transaction search'}
        description="Find transactions by date, account, vendor, amount or words. With an account chosen, amounts are its entries."
        trail={search.trail}
      />
      {file ? <TransactionList key={JSON.stringify(filterOf(search))} search={search} /> : <NoPlensFile />}
    </div>
  )
}

function TransactionList({ search }: { search: TransactionsSearch }) {
  const accounts = useAccounts()
  const categories = useCategories()
  const vendors = useVendors()
  const href = useRouterState({ select: (s) => s.location.href })
  const filter = filterOf(search)
  const txns = useStoreQuery(getStoreClient(), 'reports', 'filterTransactions', filter).data ?? NONE
  const typeOf = useMemo(() => new Map(accounts.map((a) => [a.id as string, a.acctType])), [accounts])
  const pathOf = useMemo(
    () => new Map(accounts.map((a) => [a.id as string, accountCategoryPath(a, categories)])),
    [accounts, categories],
  )
  const vendorName = useMemo(() => new Map(vendors.map((v) => [v.id as string, v.name as string])), [vendors])
  const drilled = filter.acctIds ? new Set(filter.acctIds) : null
  const rows = useMemo(
    () =>
      txns.map((t) => {
        const amount = drilled ? drilledAmount(t, drilled, typeOf) : t.entries.reduce((sum, e) => sum + e.debit, 0)
        const inFilter = t.entries.filter((e) => !drilled || drilled.has(e.acctId))
        const others = t.entries.filter((e) => drilled && !drilled.has(e.acctId))
        return { t, amount, acctId: inFilter[0]?.acctId ?? t.entries[0]?.acctId, inFilter, others }
      }),
    [txns, drilled, typeOf],
  )
  const total = rows.reduce((s, r) => s + r.amount, 0)
  const [shown, setShown] = useState(SHOWN)
  const title = search.label ?? 'Transaction search'
  const trail: Crumb[] = [...(search.trail ?? []), { label: title, href }]
  const names = (entries: { acctId: string }[]) =>
    [...new Set(entries.map((e) => pathOf.get(e.acctId) ?? 'Unknown account'))].join('; ')
  return (
    <RegisterTemplate
      label="Transactions"
      filters={
        <>
          <SearchFilters search={search} pathOf={pathOf} />
          <ReportActions
            title={title}
            csvRows={() => [
              ['Date', 'Cleared', 'Vendor', 'Description', 'Accounts', 'Amount'],
              ...rows.map(({ t, amount, inFilter }) => [
                t.postDate,
                t.clearedDate ?? '',
                t.vndrId ? (vendorName.get(t.vndrId) ?? '') : '',
                t.description,
                names(inFilter),
                csvCents(amount),
              ]),
            ]}
          />
        </>
      }
      grid={
        <table className="w-full text-sm">
          {/* The entry style [D: OQ-UI-17]: each row opens a register to edit. */}
          <thead className={HEAD.entry}>
            <tr className={HEAD_ROW}>
              <th className={thClass('entry')}>Date</th>
              <th className={thClass('entry')}>Vendor</th>
              <th className={thClass('entry')}>Description</th>
              <th className={thClass('entry')}>{drilled ? 'Account' : 'Accounts'}</th>
              {drilled && <th className={thClass('entry')}>Other side</th>}
              <th className={thClass('entry', true)}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map(({ t, amount, acctId, inFilter, others }) => (
              <tr key={t.id} className={ROW.entry} data-testid="transaction-row">
                <td className="px-2 py-0.5 whitespace-nowrap">
                  {acctId ? (
                    <Link
                      to="/past/register/$acctId"
                      params={{ acctId }}
                      search={{ trail, select: t.id }}
                      className="hover:underline"
                    >
                      {formatDate(t.postDate)}
                    </Link>
                  ) : (
                    formatDate(t.postDate)
                  )}
                </td>
                <td className="px-2 py-0.5">{t.vndrId ? vendorName.get(t.vndrId) : ''}</td>
                <td className="px-2 py-0.5">
                  {t.description}
                  {t.needsReview && <span className="ml-1 text-warning text-xs">needs review</span>}
                </td>
                <td className="px-2 py-0.5">{names(inFilter)}</td>
                {drilled && <td className="px-2 py-0.5 text-muted-foreground">{names(others)}</td>}
                <td className="px-2 py-0.5 text-right tabular-nums">{formatCents(amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
      footer={
        <>
          <span data-testid="transaction-count">
            {rows.length === 1 ? '1 transaction' : `${rows.length.toLocaleString()} transactions`}
            {rows.length >= LIMIT && ' (the first 10,000; narrow the filters to see the rest)'}
          </span>
          {rows.length > shown && (
            <Button size="sm" variant="outline" className="h-6" onClick={() => setShown(rows.length)}>
              Show all {rows.length.toLocaleString()}
            </Button>
          )}
          <span>
            Total <span data-testid="transactions-total">{formatCents(total)}</span>
          </span>
        </>
      }
    />
  )
}

function SearchFilters({ search, pathOf }: { search: TransactionsSearch; pathOf: Map<string, string> }) {
  const set = useSetSearch<TransactionsSearch>()
  const vendors = useVendors()
  // A changed filter no longer describes what was drilled into, so the drill-down label goes.
  const change = (patch: Partial<TransactionsSearch>) => set({ ...patch, label: undefined })
  const accts = search.accts?.split(',').filter(Boolean) ?? []
  const accounts = [...pathOf.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const select = 'h-8 max-w-56 rounded-md border bg-background px-2 text-sm'
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1">
        <TipLabel htmlFor="search-from" tip={REPORT_TIPS['search.from']}>
          From
        </TipLabel>
        <Input
          id="search-from"
          type="date"
          className="h-8 w-36"
          value={search.start ?? ''}
          onChange={(e) => change({ start: e.target.value || undefined })}
        />
      </div>
      <div className="grid gap-1">
        <TipLabel htmlFor="search-to" tip={REPORT_TIPS['search.to']}>
          To
        </TipLabel>
        <Input
          id="search-to"
          type="date"
          className="h-8 w-36"
          value={search.end ?? ''}
          onChange={(e) => change({ end: e.target.value || undefined })}
        />
      </div>
      <div className="grid gap-1">
        <TipLabel htmlFor="search-account" tip={REPORT_TIPS['search.account']}>
          Account
        </TipLabel>
        <select
          id="search-account"
          className={select}
          value={accts.length > 1 ? 'many' : (accts[0] ?? '')}
          onChange={(e) => change({ accts: e.target.value === 'many' ? search.accts : e.target.value || undefined })}
        >
          <option value="">Any account</option>
          {accts.length > 1 && <option value="many">{accts.length} accounts (from a report)</option>}
          {accounts.map(([id, path]) => (
            <option key={id} value={id}>
              {path}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <TipLabel htmlFor="search-vendor" tip={REPORT_TIPS['search.vendor']}>
          Vendor
        </TipLabel>
        <select
          id="search-vendor"
          className={select}
          value={search.vendor ?? ''}
          onChange={(e) => change({ vendor: e.target.value || undefined })}
        >
          <option value="">Any vendor</option>
          <option value="none">No vendor</option>
          {[...vendors]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
        </select>
      </div>
      <div className="grid gap-1">
        <TipLabel htmlFor="search-text" tip={REPORT_TIPS['search.text']}>
          Words
        </TipLabel>
        <Input
          id="search-text"
          className="h-8 w-40"
          key={search.text ?? ''}
          defaultValue={search.text ?? ''}
          onKeyDown={(e) => {
            if (e.key === 'Enter') change({ text: e.currentTarget.value.trim() || undefined })
          }}
          onBlur={(e) => {
            const text = e.currentTarget.value.trim() || undefined
            if (text !== search.text) change({ text })
          }}
        />
      </div>
      <AmountField
        label="At least"
        tip={REPORT_TIPS['search.min']}
        cents={search.min ?? null}
        onChange={(min) => change({ min: min ?? undefined })}
        className="w-28"
      />
      <AmountField
        label="At most"
        tip={REPORT_TIPS['search.max']}
        cents={search.max ?? null}
        onChange={(max) => change({ max: max ?? undefined })}
        className="w-28"
      />
      <div className="grid gap-1">
        <TipLabel htmlFor="search-cleared" tip={REPORT_TIPS['search.cleared']}>
          Cleared
        </TipLabel>
        <select
          id="search-cleared"
          className={select}
          value={search.cleared ?? ''}
          onChange={(e) => change({ cleared: (e.target.value || undefined) as TransactionsSearch['cleared'] })}
        >
          <option value="">Cleared or not</option>
          <option value="cleared">Cleared</option>
          <option value="uncleared">Not cleared yet</option>
        </select>
      </div>
      <div className="flex h-8 items-center gap-1.5">
        <Checkbox
          id="search-review"
          checked={search.review === true}
          onCheckedChange={(v) => change({ review: v === true ? true : undefined })}
        />
        <TipLabel htmlFor="search-review" tip={REPORT_TIPS['search.review']}>
          Needs review
        </TipLabel>
      </div>
    </div>
  )
}
