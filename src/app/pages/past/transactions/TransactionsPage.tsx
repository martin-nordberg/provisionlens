import { Link, useRouterState, useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import type { TransactionsSearch } from '@/app/components/report/DrillLink.tsx'
import { RegisterTemplate } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts, useCategories, useVendors } from '@/app/ledger/ledgerData.ts'
import type { Crumb } from '@/app/shell/Breadcrumbs.tsx'
import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import { drilledAmount } from '@/ledger/reports/drill.ts'
import type { TransactionFilter } from '@/ledger/services/reports/IReportQrySvc.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Transactions: a filtered register [FR-RPT-3, RPT-LED-11]. Report amounts drill down to it, and its total
// is the amount drilled into: each transaction's amount is its entries in the filtered accounts [NFR-TEST-16].

const NONE: never[] = []
const LIMIT = 10_000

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
        title={search.label ?? 'Transactions'}
        description="The transactions behind a report amount, or found by a search. Amounts are in the filtered accounts."
        trail={search.trail}
      />
      {file ? <TransactionList search={search} /> : <NoPlensFile />}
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
  const trail: Crumb[] = [...(search.trail ?? []), { label: search.label ?? 'Transactions', href }]
  const names = (entries: { acctId: string }[]) =>
    [...new Set(entries.map((e) => pathOf.get(e.acctId) ?? 'Unknown account'))].join('; ')
  return (
    <RegisterTemplate
      label="Transactions"
      filters={<FilterSummary search={search} pathOf={pathOf} vendorName={vendorName} />}
      grid={
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted text-left text-muted-foreground text-xs">
            <tr>
              <th className="px-2 py-1 font-normal">Date</th>
              <th className="px-2 py-1 font-normal">Vendor</th>
              <th className="px-2 py-1 font-normal">Description</th>
              <th className="px-2 py-1 font-normal">{drilled ? 'Account' : 'Accounts'}</th>
              {drilled && <th className="px-2 py-1 font-normal">Other side</th>}
              <th className="px-2 py-1 text-right font-normal">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, amount, acctId, inFilter, others }) => (
              <tr key={t.id} className="border-t" data-testid="transaction-row">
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
          <span>
            Total <span data-testid="transactions-total">{formatCents(total)}</span>
          </span>
        </>
      }
    />
  )
}

function FilterSummary({
  search,
  pathOf,
  vendorName,
}: {
  search: TransactionsSearch
  pathOf: Map<string, string>
  vendorName: Map<string, string>
}) {
  const parts: string[] = []
  if (search.start || search.end) {
    parts.push(
      search.start
        ? `${formatDate(search.start)} – ${formatDate(search.end ?? '')}`
        : `Through ${formatDate(search.end ?? '')}`,
    )
  }
  const accts = search.accts?.split(',').filter(Boolean) ?? []
  if (accts.length === 1) parts.push(pathOf.get(accts[0]!) ?? 'An account')
  else if (accts.length > 1) parts.push(`${accts.length} accounts`)
  if (search.vendor) parts.push(search.vendor === 'none' ? 'No vendor' : (vendorName.get(search.vendor) ?? 'A vendor'))
  return <p className="text-muted-foreground text-xs">{parts.join(' · ') || 'All transactions'}</p>
}
