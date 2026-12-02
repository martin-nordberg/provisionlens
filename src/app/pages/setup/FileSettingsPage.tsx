import { PanelHeader } from '@/app/components/fields.tsx'
import { FileSettingsPanel } from '@/app/files/FileSettingsPanel.tsx'
import { usePlensFile } from '@/app/files/plensFile.ts'

/** Setup › File settings [FR-UI-19, FR-STO-5, FR-STO-6]. */
export function FileSettingsPage() {
  const name = usePlensFile((s) => s.file?.name)
  return (
    <div className="flex flex-col gap-3">
      <PanelHeader title="File settings" description={`Encryption, recovery key and backups for ${name}.`} />
      <FileSettingsPanel />
    </div>
  )
}
