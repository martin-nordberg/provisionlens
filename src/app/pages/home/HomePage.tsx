import { SavedViewsList } from '@/app/components/report/SavedViews.tsx'
import { useLedger, useRangeTotals } from '@/app/components/report/useReport.ts'
import { DashboardTemplate, Tile } from '@/app/components/templates/templates.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useFileCommands } from '@/app/files/useFileCommands.ts'
import { Button } from '@/components/ui/button'
import { columnAmounts } from '@/ledger/reports/grouping.ts'
import { todayIso } from '@/lib/dateShortcuts.ts'
import { formatCents } from '@/lib/format.ts'
import { PageHeader } from '../PageHeader.tsx'
import { useReviewCount } from '../past/reports/LedgerLists.tsx'
import { SectionLinks } from '../SectionLinks.tsx'
import { NoPlensFile } from './NoPlensFile.tsx'

/** Home [FR-UI-19, FR-UI-34]: the dashboard once a file is open; otherwise how to start. */
export function HomePage() {
  const file = usePlensFile((s) => s.file)
  const cmd = useFileCommands()
  return (
    <div className="flex flex-col gap-6 p-4">
      <PageHeader title="Home" description={file ? file.name : 'Plan and track your household’s finances.'} />
      {file ? (
        <section aria-label="Dashboard" className="grid gap-2">
          <LedgerTiles />
          <SavedViewsList only="home" />
          <SectionLinks section="past" />
        </section>
      ) : (
        <NoPlensFile />
      )}
      {/* The retirement model still uses its own household file until the plan moves into the ProvisionLens file. */}
      <section aria-labelledby="home-retirement" className="flex max-w-xl flex-col gap-2 rounded border p-4">
        <h3 id="home-retirement" className="font-medium">
          Retirement model
        </h3>
        <p className="text-muted-foreground text-sm">
          Model when to start Social Security, using your savings, taxes, expected expenses and uncertainty.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={cmd.newHousehold}>
            New household…
          </Button>
          <Button variant="outline" onClick={() => void cmd.open()}>
            Open…
          </Button>
        </div>
      </section>
    </div>
  )
}

/** The ledger's dashboard tiles [FR-UI-34]: net worth today, and what needs review. */
function LedgerTiles() {
  const { accounts } = useLedger()
  const totals = useRangeTotals([{ start: '', end: todayIso() }])
  const review = useReviewCount()
  let netWorth = 0
  for (const [id, [v = 0]] of columnAmounts(totals ?? [], accounts, 1)) {
    const t = accounts.find((a) => a.id === id)?.acctType
    if (t === 'ASSET') netWorth += v
    else if (t === 'LIABILITY') netWorth -= v
  }
  return (
    <DashboardTemplate>
      <Tile
        title="Net worth"
        value={totals ? formatCents(netWorth) : '…'}
        note="What you own minus what you owe, today."
        to="/past/net-worth"
      />
      <Tile
        title="Needs review"
        value={<span data-testid="review-count">{review}</span>}
        note={review === 0 ? 'Nothing needs a look.' : 'Transactions and balance checks to look at.'}
        to="/past/review"
      />
    </DashboardTemplate>
  )
}
