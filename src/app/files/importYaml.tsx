import { toast } from 'sonner'
import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { accountCategoryPath } from '@/ledger/accountCategories/accountTree.ts'
import type { LedgerCommand } from '@/ledger/compensation.ts'
import type { RoleId } from '@/ledger/roles/catalog.ts'
import type { HouseholdFile } from '@/schema/model.ts'
import {
  buildPlanImport,
  compatibleRoles,
  type ImportLedger,
  planAccountRole,
  suggestMatches,
} from '@/schema/planImport.ts'
import { parseHouseholdYaml, serializeHouseholdYaml } from '@/schema/yamlio.ts'
import { runLedgerBatch } from '@/state/ledgerUndo.ts'
import { getStoreClient } from '@/state/storeClient.ts'
import { pickAndOpen, pickSaveTarget, writeHandle } from './fileAccess.ts'
import { loadFilePlan } from './planSync.ts'

// Household YAML into and out of the .plens file's plan [FR-MIG-2, FR-STO-9]. Importing links each of the plan's
// accounts to a ledger account the user chooses (or one created with the right role) and each expense line to an
// expense account, then stores the plan in the file. Exporting writes the plan as YAML, for fixtures and examples.

type ImportState = {
  open: boolean
  name: string
  file: HouseholdFile | null
  ledger: ImportLedger
  choices: (string | null)[]
  replacing: boolean
  set(patch: Partial<ImportState>): void
}

const useImport = create<ImportState>()((set) => ({
  open: false,
  name: '',
  file: null,
  ledger: { accounts: [], categories: [] },
  choices: [],
  replacing: false,
  set: (patch) => set(patch),
}))

/** File › Import household YAML into this file… */
export async function startPlanImport(): Promise<void> {
  const picked = await pickAndOpen()
  if (!picked) return
  const parsed = parseHouseholdYaml(picked.text)
  if (!parsed.ok) {
    toast.error(`${picked.name} can't be imported: ${parsed.errors[0]?.message ?? 'it is not a household file'}`)
    return
  }
  const client = getStoreClient()
  const [accounts, categories, existing] = await Promise.all([
    client.query('accounts', 'findAccountsAll'),
    client.query('accountCategories', 'findAccountCategoriesAll'),
    client.request('planGet', {}),
  ])
  const ledger = { accounts, categories }
  useImport.getState().set({
    open: true,
    name: picked.name,
    file: parsed.value,
    ledger,
    choices: suggestMatches(parsed.value, 0, ledger),
    replacing: existing !== null,
  })
}

/** File › Export plan as YAML… */
export async function exportPlanYaml(): Promise<void> {
  const stored = await getStoreClient().request('planGet', {})
  if (!stored) {
    toast.info('This file has no plan yet. Import a household YAML first.')
    return
  }
  const handle = await pickSaveTarget('Household.yaml')
  if (!handle) return
  await writeHandle(handle, serializeHouseholdYaml(stored.doc as HouseholdFile))
  toast.success(`Exported the plan to ${handle.name}.`)
}

export function PlanImportDialog() {
  const s = useImport()
  const scenario = s.file?.scenarios[0]
  const close = () => s.set({ open: false, file: null })
  const apply = async () => {
    if (!s.file) return
    const imp = buildPlanImport(s.file, s.ledger, [...s.choices])
    if (!(await runLedgerBatch(imp.commands as LedgerCommand[], `Import ${s.name}`))) return
    try {
      await getStoreClient().request('planPut', { doc: imp.plan })
    } catch (err) {
      toast.error(`The plan wasn't stored: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    await loadFilePlan()
    toast.success(
      `Imported the plan from ${s.name}${imp.created.accounts > 0 ? `, with ${imp.created.accounts} new accounts` : ''}.`,
    )
    close()
  }
  return (
    <Dialog open={s.open} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import {s.name}</DialogTitle>
          <DialogDescription>
            Choose the ledger account each of the plan’s accounts stands for, or let the import create one with the
            right role. Expense lines are linked to expense accounts of the same name, or new ones.
            {s.replacing && ' This replaces the plan already in this file.'}
          </DialogDescription>
        </DialogHeader>
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground text-xs">
            <tr>
              <th className="py-1 font-normal">Plan account</th>
              <th className="py-1 font-normal">Ledger account</th>
            </tr>
          </thead>
          <tbody>
            {scenario?.accounts.map((a, i) => {
              const roles = compatibleRoles(a)
              const options = s.ledger.accounts.filter((x) => roles.includes(x.role as RoleId))
              const label = `${a.label ?? a.type.replace(/_/g, ' ')} (${'owner' in a ? a.owner : a.beneficiary})`
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: plan accounts have no ids; their order is fixed here
                <tr key={i} className="border-t">
                  <td className="py-1">{label}</td>
                  <td className="py-1">
                    <select
                      aria-label={`Ledger account for ${label}`}
                      className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                      value={s.choices[i] ?? ''}
                      onChange={(e) => {
                        const choices = [...s.choices]
                        choices[i] = e.target.value || null
                        s.set({ choices })
                      }}
                    >
                      <option value="">Create a new account ({planAccountRole(a).replace(/-/g, ' ')})</option>
                      {options.map((x) => (
                        <option key={x.id} value={x.id}>
                          {accountCategoryPath(x, s.ledger.categories)}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button onClick={() => void apply()}>Import</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
