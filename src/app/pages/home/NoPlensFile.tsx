import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { newPlens, openPlens, openSample } from '@/app/files/plensFile.ts'
import { Button } from '@/components/ui/button'
import { SAMPLES, type SampleId } from '@/samples/definitions.ts'

/** Shown where a page needs a ProvisionLens file and none is open: open one, start one, or try a sample [FR-HLP-2]. */
export function NoPlensFile() {
  const [sample, setSample] = useState<SampleId>('S2')
  const def = SAMPLES.find((s) => s.id === sample)!
  return (
    <div className="flex max-w-xl flex-col gap-4 rounded border p-4">
      <p className="text-muted-foreground text-sm">
        Open your ProvisionLens file to see this page, or start a new one. Your file stays on this computer.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/onboarding">Set up a new household</Link>
        </Button>
        <Button variant="outline" onClick={() => void newPlens()}>
          New ProvisionLens file…
        </Button>
        <Button variant="outline" onClick={() => void openPlens()}>
          Open ProvisionLens file…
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
            Try a sample
          </Button>
        </div>
        <p className="text-xs">{def.story}</p>
      </section>
    </div>
  )
}
