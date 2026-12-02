import { SavedViewsList } from '@/app/components/report/SavedViews.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useFileCommands } from '@/app/files/useFileCommands.ts'
import { Button } from '@/components/ui/button'
import { PageHeader } from '../PageHeader.tsx'
import { SectionLinks } from '../SectionLinks.tsx'
import { Checklist } from './Checklist.tsx'
import { Dashboard } from './Dashboard.tsx'
import { NoPlensFile } from './NoPlensFile.tsx'

/** Home [FR-UI-19, FR-UI-34]: the dashboard once a file is open; otherwise how to start. */
export function HomePage() {
  const file = usePlensFile((s) => s.file)
  const cmd = useFileCommands()
  return (
    <div className="flex flex-col gap-6 p-4">
      <PageHeader
        title="Home"
        description={file ? file.name : 'Your household’s money, past to future, in one file.'}
      />
      {file ? (
        <section aria-label="Home dashboard" className="grid gap-3">
          <Checklist />
          <Dashboard />
          <SavedViewsList only="home" />
          <SectionLinks section="past" />
        </section>
      ) : (
        <NoPlensFile />
      )}
      {/* Plans kept as household YAML files (the earlier retirement model's format) still open from here. */}
      <section aria-labelledby="home-retirement" className="flex max-w-xl flex-col gap-2 rounded border p-4">
        <h3 id="home-retirement" className="font-medium">
          Household files (YAML)
        </h3>
        <p className="text-muted-foreground text-sm">
          Open or start a retirement plan kept in a household YAML file, the format of the earlier retirement model.
          Your ProvisionLens file keeps its own plan.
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
