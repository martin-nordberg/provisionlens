import { Link, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { newPlens, openPlens, openRecentPlens, openSample } from '@/app/files/plensFile.ts'
import { listRecent, type RecentFile } from '@/app/files/recentFiles.ts'
import { sections } from '@/app/sections.ts'
import { Button } from '@/components/ui/button'
import { SAMPLES, type SampleId } from '@/samples/definitions.ts'
import { PageHeader } from '../PageHeader.tsx'

/**
 * Shown where a page needs a file and none is open: reopen the last file, open another, start one, or try a sample
 * [FR-HLP-2].
 */
export function NoPlensFile() {
  const [sample, setSample] = useState<SampleId>('S2')
  const def = SAMPLES.find((s) => s.id === sample)!
  // The most recently opened file is the one last closed, since none is open now.
  const [last, setLast] = useState<RecentFile | null>(null)
  useEffect(() => {
    let live = true
    void listRecent().then((recent) => live && setLast(recent[0] ?? null))
    return () => {
      live = false
    }
  }, [])
  const reopen = async (r: RecentFile) => {
    await openRecentPlens(r)
    // A file that is gone is dropped from the list; offer the next one.
    const recent = await listRecent()
    setLast(recent[0] ?? null)
  }
  return (
    <div className="flex max-w-xl flex-col gap-4 rounded border p-4">
      <p className="text-muted-foreground text-sm">
        Open your file to see this page, or start a new one. Your file stays on this computer.
      </p>
      {last && (
        <div>
          <Button onClick={() => void reopen(last)} title={`Open ${last.name}, the file you had open last`}>
            Reopen {last.name}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void openPlens()}>
          Open file…
        </Button>
        <Button variant={last ? 'outline' : 'default'} onClick={() => void newPlens()}>
          New file…
        </Button>
        <Button variant="outline" asChild>
          <Link to="/onboarding">Set up a new household</Link>
        </Button>
      </div>
      <section aria-label="Try a sample" className="grid gap-2 border-t pt-3">
        <h3 className="font-medium text-sm">Try a sample</h3>
        <p className="text-muted-foreground text-xs">
          A made-up household with a few years of history, budgets, goals and a plan. It opens without a password and
          isn’t saved unless you save a copy.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Sample household"
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={sample}
            onChange={(e) => setSample(e.target.value as SampleId)}
          >
            {SAMPLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <Button variant="secondary" onClick={() => void openSample(sample)}>
            Try this sample
          </Button>
        </div>
        <p className="text-xs">{def.story}</p>
      </section>
    </div>
  )
}

/**
 * A whole page with no file open, laid out like every other page: its title and description, then how to start.
 * Without a title, the page is looked up in the section list (a section's main page takes the section's name).
 */
export function NoFilePage({ title, description }: { title?: string; description?: string }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname.replace(/(.)\/$/, '$1') })
  let found: { title: string; description: string } | undefined
  for (const section of sections) {
    const i = section.pages.findIndex((p) => p.to === pathname)
    if (i >= 0) {
      const page = section.pages[i]!
      found = { title: page.to === section.to ? section.label : page.label, description: page.description }
      break
    }
  }
  return (
    <div className="flex h-full flex-col overflow-auto p-4">
      <PageHeader title={title ?? found?.title ?? 'ProvisionLens'} description={description ?? found?.description} />
      <NoPlensFile />
    </div>
  )
}
