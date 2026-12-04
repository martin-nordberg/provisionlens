import { SavedViewsList } from '@/app/components/report/SavedViews.tsx'
import { HEAD, HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts, useCategories } from '@/app/ledger/ledgerData.ts'
import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import { formatCents } from '@/lib/format.ts'
import { NoFilePage } from '../home/NoPlensFile.tsx'
import { PageHeader } from '../PageHeader.tsx'
import { SectionLinks } from '../SectionLinks.tsx'
import { RegisterLink, useBalances } from './RegistersPage.tsx'

/** Past: registers and reports of what has happened [FR-UI-19], with shortcuts to the primary accounts. */
export function PastPage() {
  const file = usePlensFile((s) => s.file)
  if (!file) return <NoFilePage title="Past" description="Registers and reports of what has happened." />
  return (
    <div className="flex flex-col gap-4 p-4">
      <PageHeader title="Past" description="Registers and reports of what has happened." />
      <SavedViewsList />
      {/* The tiles, with the primary accounts beside them on a wide screen and below them on a narrow one. */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <SectionLinks section="past" className="lg:flex-1" />
        <PrimaryAccounts />
      </div>
    </div>
  )
}

function PrimaryAccounts() {
  const accounts = useAccounts()
  const categories = useCategories()
  const balances = useBalances()
  const primary = accounts.filter((a) => a.isPrimary)
  return (
    <section aria-label="Primary accounts" className="w-full max-w-xl lg:w-96 lg:shrink-0">
      <h3 className="mb-1 font-medium">Primary accounts</h3>
      {primary.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Mark the accounts you use most as primary (Setup › Accounts and categories) to list them here.
        </p>
      ) : (
        <table className={TABLE.report}>
          <thead className={HEAD.report}>
            <tr className={HEAD_ROW}>
              <th className={thClass('report')}>Account</th>
              <th className={thClass('report', true)}>Balance</th>
            </tr>
          </thead>
          <tbody>
            {primary.map((a) => (
              <tr key={a.id} className={ROW.report}>
                <td className={tdClass('report')}>
                  <RegisterLink account={a} label={accountCategoryPath(a, categories)} />
                </td>
                <td className={tdClass('report', true)}>{formatCents(balances.get(a.id) ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
