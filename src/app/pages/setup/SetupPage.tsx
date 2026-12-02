import { usePlensFile } from '@/app/files/plensFile.ts'
import { NoFilePage } from '../home/NoPlensFile.tsx'
import { PageHeader } from '../PageHeader.tsx'
import { SectionLinks } from '../SectionLinks.tsx'

/** Setup [FR-UI-19]: what describes the household and the file. */
export function SetupPage() {
  const hasFile = usePlensFile((s) => s.file !== null)
  if (!hasFile) return <NoFilePage title="Setup" description="Everything that describes the household and the file." />
  return (
    <div className="p-4">
      <PageHeader title="Setup" description="Everything that describes the household and the file." />
      <SectionLinks section="setup" />
    </div>
  )
}
