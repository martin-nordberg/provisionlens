import { useRouterState } from '@tanstack/react-router'
import { Download, Printer, Star } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { toCsv } from '@/ledger/reports/csv.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { TipLabel } from '../TipLabel.tsx'
import { REPORT_TIPS } from './reportTips.ts'

// A report's output [FR-RPT-6, FR-RPT-7, D: OQ-RPT-10]: CSV export of its table, printing through the print
// stylesheet (no PDF library; the browser saves as PDF), and saving its filters as a named view.

/** Offers text as a file download. */
export function downloadText(name: string, text: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** "Income Statement 2026.csv" with characters file systems refuse removed. */
export const csvFileName = (title: string) => `${title.replace(/[\\/:*?"<>|]/g, '-')}.csv`

export function ReportActions({
  title,
  csvRows,
}: {
  /** The report and its period, e.g. "Income Statement 2026": the CSV's file name and the view's suggested name. */
  title: string
  csvRows: () => string[][]
}) {
  const [saving, setSaving] = useState(false)
  return (
    <div className="no-print ml-auto flex items-center gap-1">
      <Button size="sm" variant="outline" onClick={() => downloadText(csvFileName(title), toCsv(csvRows()))}>
        <Download className="size-3.5" /> Export CSV
      </Button>
      <Button size="sm" variant="outline" onClick={() => window.print()}>
        <Printer className="size-3.5" /> Print
      </Button>
      <Button size="sm" variant="outline" onClick={() => setSaving(true)}>
        <Star className="size-3.5" /> Save view…
      </Button>
      {saving && <SaveViewDialog suggested={title} onClose={() => setSaving(false)} />}
    </div>
  )
}

function SaveViewDialog({ suggested, onClose }: { suggested: string; onClose: () => void }) {
  const fileId = usePlensFile((s) => s.file?.fileId)
  const location = useRouterState({ select: (s) => s.location })
  const views = useSettings((s) => s.savedViews)
  const set = useSettings((s) => s.set)
  const [name, setName] = useState(suggested)
  const [pinHome, setPinHome] = useState(false)
  const [pinMenu, setPinMenu] = useState(true)
  const trimmed = name.trim()
  const save = () => {
    if (!fileId || !trimmed) return
    // The trail belongs to how the page was reached, not to the view.
    const { trail: _trail, ...search } = location.search as Record<string, unknown>
    const others = views.filter((v) => !(v.fileId === fileId && v.name === trimmed))
    set({
      savedViews: [
        ...others,
        { id: crypto.randomUUID(), fileId, name: trimmed, path: location.pathname, search, pinHome, pinMenu },
      ],
    })
    toast.success(`Saved the view “${trimmed}”.`)
    onClose()
  }
  const replacing = views.some((v) => v.fileId === fileId && v.name === trimmed)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save view</DialogTitle>
          <DialogDescription>
            Saves this report’s filters under a name. Opening the view shows the report with today’s data.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="grid gap-1">
            <TipLabel htmlFor="view-name" tip={REPORT_TIPS['view.name']}>
              Name
            </TipLabel>
            <Input id="view-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
            {replacing && <p className="text-muted-foreground text-xs">Replaces the view with this name.</p>}
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="view-pin-menu" checked={pinMenu} onCheckedChange={(v) => setPinMenu(v === true)} />
            <TipLabel htmlFor="view-pin-menu" tip={REPORT_TIPS['view.pinMenu']}>
              Show in the section’s menu
            </TipLabel>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="view-pin-home" checked={pinHome} onCheckedChange={(v) => setPinHome(v === true)} />
            <TipLabel htmlFor="view-pin-home" tip={REPORT_TIPS['view.pinHome']}>
              Show on the Dashboard
            </TipLabel>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed || !fileId}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
