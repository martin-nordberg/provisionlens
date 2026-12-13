import { usePlensFile } from '@/app/files/plensFile.ts'
import { federalRules, medicareRules, scRules, ssaRules } from '@/engine/rules/tables.ts'
import { useDocument } from '@/state/documentStore.ts'
import { WarningsBadge } from './WarningsBadge.tsx'

export function StatusBar() {
  const hasPlan = useDocument((s) => s.file !== null)
  return (
    <footer className="flex h-6 items-center gap-4 border-t px-3 text-muted-foreground text-xs">
      <PlensStatus />
      {hasPlan && <WarningsBadge />}
      <span className="ml-auto">
        Educational planning tool — not financial, tax or legal advice. Rules: SSA {ssaRules.latestColaYear}, IRS{' '}
        {federalRules.latestYear}, Medicare {medicareRules.latestYear}, SC {scRules.latestYear}.
      </span>
    </footer>
  )
}

const autosaveText = { saved: 'Saved', pending: 'Unsaved changes', saving: 'Saving…', error: 'Save failed' } as const

/** The open .plens file and its autosave state [FR-STO-3]. */
function PlensStatus() {
  const file = usePlensFile((s) => s.file)
  const autosave = usePlensFile((s) => s.autosave)
  const holder = usePlensFile((s) => s.share?.lease?.deviceName)
  if (!file) return <span>No file open</span>
  return (
    <span data-testid="status-plens" title={autosave.error ?? undefined}>
      {file.name} •{' '}
      {file.sample
        ? 'Sample: changes aren’t saved'
        : file.conflictCopy
          ? 'Read-only: a conflict copy'
          : file.readOnly
            ? holder
              ? `Read-only: open on ${holder}`
              : 'Read-only: open for editing in another window'
            : autosaveText[autosave.state]}
      {file.encrypted ? '' : ' • not encrypted'}
    </span>
  )
}
