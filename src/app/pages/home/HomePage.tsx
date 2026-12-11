import { SavedViewsList } from '@/app/components/report/SavedViews.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { PageHeader } from '../PageHeader.tsx'
import { SectionLinks } from '../SectionLinks.tsx'
import { Checklist } from './Checklist.tsx'
import { Dashboard } from './Dashboard.tsx'
import { NoFilePage } from './NoPlensFile.tsx'

/** The Dashboard (the Home section) [FR-UI-19, FR-UI-34]: the dashboard once a file is open; otherwise how to start. */
export function HomePage() {
  const file = usePlensFile((s) => s.file)
  if (!file) return <NoFilePage title="Dashboard" description="Your household’s money, past to future, in one file." />
  return (
    <div className="flex flex-col gap-6 p-4">
      <PageHeader title="Dashboard" description={file.name} />
      <section aria-label="Dashboard" className="grid gap-3">
        <Checklist />
        <Dashboard />
        <SavedViewsList only="home" />
        <SectionLinks section="past" />
      </section>
    </div>
  )
}
