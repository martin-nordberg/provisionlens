import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAccounts, useCategories, useEditable, useVendors } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  exportAccounts,
  type ImportPlan,
  type LineError,
  planAccountsImport,
} from '@/ledger/exchange/accountsExchange.ts'
import { runLedgerBatch } from '@/state/ledgerUndo.ts'

// Export and import of the accounts, categories and vendors [FR-MIG-3]: a JSON file to move a chart of accounts
// between households. Import checks the whole file first and imports all of it or nothing, naming bad lines.

const count = (n: number, noun: string, plural = `${noun}s`) => `${n} ${n === 1 ? noun : plural}`

/** "4 accounts, 2 categories and 1 vendor". */
function summary(c: ImportPlan['counts']): string {
  return `${count(c.accounts, 'account')}, ${count(c.categories, 'category', 'categories')} and ${count(c.vendors, 'vendor')}`
}

export function AccountsExchange() {
  const categories = useCategories()
  const accounts = useAccounts()
  const vendors = useVendors()
  const editable = useEditable()
  const input = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<
    { name: string; plan: ImportPlan; errors?: never } | { name: string; errors: LineError[]; plan?: never } | null
  >(null)

  const download = () => {
    const text = exportAccounts({ categories, accounts, vendors })
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'accounts-and-vendors.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const choose = async (file: File) => {
    const r = planAccountsImport(await file.text(), { categories, accounts, vendors })
    setResult(r.ok ? { name: file.name, plan: r.plan } : { name: file.name, errors: r.errors })
  }
  const apply = async (plan: ImportPlan) => {
    if (await runLedgerBatch(plan.commands, 'import accounts')) {
      toast.success(`Imported ${summary(plan.counts)}`)
      setResult(null)
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={download}>
        <Download className="size-4" /> Export…
      </Button>
      <Button size="sm" variant="outline" disabled={!editable} onClick={() => input.current?.click()}>
        <Upload className="size-4" /> Import…
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        aria-label="Accounts and vendors file to import"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void choose(f)
        }}
      />
      <Dialog open={result !== null} onOpenChange={(open) => !open && setResult(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import {result?.name}</DialogTitle>
            <DialogDescription>
              {result?.plan
                ? 'Everything in the file can be imported.'
                : 'Nothing was imported. Fix these lines in the file and try again.'}
            </DialogDescription>
          </DialogHeader>
          {result?.plan && (
            <p className="text-sm" data-testid="exchange-summary">
              Adds {summary(result.plan.counts)}
              {result.plan.reused > 0
                ? `, into ${count(result.plan.reused, 'category', 'categories')} you already have`
                : ''}
              .
            </p>
          )}
          {result?.errors && (
            <ul className="max-h-64 list-disc overflow-auto pl-5 text-sm" aria-label="Problems in the file">
              {result.errors.slice(0, 100).map((e) => (
                <li key={`${e.line}-${e.message}`}>
                  Line {e.line}: {e.message}
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResult(null)}>
              {result?.plan ? 'Cancel' : 'Close'}
            </Button>
            {result?.plan && (
              <Button onClick={() => void apply(result.plan)} disabled={!editable}>
                Import
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
