import { SavedViewsList } from '@/app/components/report/SavedViews.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { PageHeader } from '../PageHeader.tsx'
import { SectionLinks } from '../SectionLinks.tsx'
import { Checklist } from './Checklist.tsx'
import { Dashboard } from './Dashboard.tsx'
import { NoPlensFile } from './NoPlensFile.tsx'

/** Home [FR-UI-19, FR-UI-34]: the dashboard once a file is open; otherwise how to start. */
export function HomePage() {
  const file = usePlensFile((s) => s.file)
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
    </div>
  )
}
