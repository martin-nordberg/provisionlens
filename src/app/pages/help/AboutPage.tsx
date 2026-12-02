import { toast } from 'sonner'
import { currentDiagnostics } from '@/app/diagnostics.ts'
import { Button } from '@/components/ui/button'
import { federalRules, limitRules, medicareRules, scRules, ssaRules } from '@/engine/rules/tables.ts'
import { PageHeader } from '../PageHeader.tsx'

// About [FR-PRD-2, FR-HLP-12]: the version, the rule tables' years, release notes, and "Copy diagnostics" for support
// (no household data). Questions go to the developer by email; there's no telemetry.

export function AboutPage() {
  return (
    <div className="flex max-w-2xl flex-col gap-3 p-4">
      <PageHeader title="About ProvisionLens" description={`Version ${__APP_VERSION__}`} />
      <p className="font-medium text-sm">Your household’s money, past to future, in one file.</p>
      <p className="text-sm">
        ProvisionLens keeps your household’s ledger, budget and long-range plan in one file on your computer. It makes
        no network requests with your data.
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" aria-label="Rule tables">
        <dt className="text-muted-foreground">Federal income tax</dt>
        <dd>{federalRules.latestYear}</dd>
        <dt className="text-muted-foreground">Retirement plan limits</dt>
        <dd>{limitRules.latestYear}</dd>
        <dt className="text-muted-foreground">Social Security COLA</dt>
        <dd>{ssaRules.latestColaYear}</dd>
        <dt className="text-muted-foreground">Medicare</dt>
        <dd>{medicareRules.latestYear}</dd>
        <dt className="text-muted-foreground">South Carolina tax</dt>
        <dd>{scRules.latestYear}</dd>
      </dl>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(currentDiagnostics())
              toast.success('Diagnostics copied. They contain no household data.')
            } catch {
              toast.error('The browser didn’t allow copying.')
            }
          }}
        >
          Copy diagnostics
        </Button>
        <a href="#/help/release-notes" className="text-brand text-sm hover:underline">
          Release notes
        </a>
        <a href="#/help/privacy" className="text-brand text-sm hover:underline">
          Privacy
        </a>
      </div>
      <p className="text-muted-foreground text-xs">
        For help, email the developer and paste the diagnostics: the app version, the rule tables’ years, your browser
        and recent error messages, with names, amounts and dates taken out.
      </p>
      <p className="text-muted-foreground text-sm">Educational planning tool — not financial, tax or legal advice.</p>
    </div>
  )
}
