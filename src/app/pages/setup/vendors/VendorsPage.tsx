import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PanelHeader } from '@/app/components/fields.tsx'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { HEAD, HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { ListTreeTemplate } from '@/app/components/templates/templates.tsx'
import { useDraft, useSaveOnLeave } from '@/app/ledger/draft.ts'
import { runCommand, useAccounts, useCategories, useEditable, useVendors } from '@/app/ledger/ledgerData.ts'
import { LEDGER_TIPS } from '@/app/ledger/ledgerTips.ts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import { accountFullPath } from '@/ledger/accountCategories/accountTree.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { Vendor } from '@/ledger/vendors/Vendor.ts'
import { genVndrId } from '@/ledger/vendors/VndrId.ts'
import { cn } from '@/lib/utils'

// Setup › Vendors [FR-LED-1, FR-LED-3]: who you pay and who pays you, each with an optional default account that
// new transactions with the vendor are filed to (List or tree template).

export function VendorsPage() {
  return (
    <div className="flex h-full flex-col gap-3">
      <PanelHeader title="Vendors" description="Who you pay and who pays you, with each one’s default account." />
      <VendorsEditor />
    </div>
  )
}

/** Accounts a vendor's transactions are usually filed to, with path labels: expenses and income first. */
function useAccountOptions(accounts: Account[], categories: AccountCategory[]) {
  return useMemo(() => {
    const order = { EXPENSE: 0, INCOME: 1, LIABILITY: 2, ASSET: 3, EQUITY: 4 }
    return accounts
      .filter((a) => a.acctType !== 'EQUITY')
      .map((a) => ({ id: a.id as string, label: accountFullPath(a, categories), type: a.acctType }))
      .sort((a, b) => order[a.type] - order[b.type] || a.label.localeCompare(b.label))
  }, [accounts, categories])
}

function VendorsEditor() {
  const vendors = useVendors()
  const accounts = useAccounts()
  const categories = useCategories()
  const editable = useEditable()
  const options = useAccountOptions(accounts, categories)
  const [selected, setSelected] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newDefault, setNewDefault] = useState('')
  const accountLabel = (id: string | undefined) => options.find((o) => o.id === id)?.label ?? ''
  const sorted = useMemo(() => [...vendors].sort((a, b) => a.name.localeCompare(b.name)), [vendors])

  const add = async () => {
    const name = newName.trim()
    if (!name) return
    const ok = await runCommand('vendors', 'createVendor', {
      id: genVndrId(),
      name,
      ...(newDefault ? { defaultAcctId: newDefault } : {}),
    })
    if (ok) {
      setNewName('')
      setNewDefault('')
    }
  }

  const vendor = sorted.find((v) => v.id === selected)
  return (
    <ListTreeTemplate
      label="Vendors"
      toolbar={
        <form
          aria-label="Add a vendor"
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <div className="grid gap-1">
            <TipLabel htmlFor="new-vendor-name" tip={LEDGER_TIPS['vendor.name']}>
              New vendor
            </TipLabel>
            <Input
              id="new-vendor-name"
              className="h-8 w-56"
              disabled={!editable}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <TipLabel htmlFor="new-vendor-default" tip={LEDGER_TIPS['vendor.defaultAccount']}>
              Default account
            </TipLabel>
            <AccountSelect
              id="new-vendor-default"
              options={options}
              value={newDefault}
              onChange={setNewDefault}
              disabled={!editable}
            />
          </div>
          <Button type="submit" size="sm" disabled={!editable || !newName.trim()}>
            Add vendor
          </Button>
        </form>
      }
      list={
        <table className={TABLE.report}>
          <thead className={HEAD.report}>
            <tr className={HEAD_ROW}>
              <th className={thClass('report')}>Name</th>
              <th className={thClass('report')}>Default account</th>
              <th className={thClass('report')}>Status</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((v) => (
              <tr
                key={v.id}
                aria-selected={v.id === selected}
                className={cn(ROW.report, v.id === selected && 'bg-accent', !v.isActive && 'text-muted-foreground')}
              >
                <td className={tdClass('report')}>
                  <button type="button" className="text-left hover:underline" onClick={() => setSelected(v.id)}>
                    {v.name}
                  </button>
                </td>
                <td className={tdClass('report')}>{accountLabel(v.defaultAcctId)}</td>
                <td className={tdClass('report')}>{v.isActive ? 'Active' : 'Inactive'}</td>
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={3} className="py-2 text-muted-foreground">
                  No vendors yet. Add the stores, employers and people you pay or get paid by.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      }
      detail={
        vendor && (
          <VendorDetail
            key={vendor.id}
            vendor={vendor}
            options={options}
            editable={editable}
            onDeleted={() => setSelected(null)}
          />
        )
      }
    />
  )
}

function AccountSelect({
  id,
  options,
  value,
  onChange,
  disabled,
}: {
  id: string
  options: { id: string; label: string }[]
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <select
      id={id}
      disabled={disabled}
      className="h-8 max-w-80 rounded-md border bg-background px-2 text-sm"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">(none)</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

function VendorDetail({
  vendor,
  options,
  editable,
  onDeleted,
}: {
  vendor: Vendor
  options: { id: string; label: string }[]
  editable: boolean
  onDeleted: () => void
}) {
  // Name, description, default account and bank-file matches save when you leave the vendor [D4, D5 of
  // docs/setup-consolidation.md]; Active saves at once.
  const savedPatterns = (vendor.matchPatterns ?? []).join(', ')
  const { draft, latest, set, reset, changed } = useDraft({
    name: vendor.name as string,
    description: vendor.description as string,
    defaultAcctId: (vendor.defaultAcctId ?? '') as string,
    patterns: savedPatterns,
  })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [active, setActive] = useState(vendor.isActive)

  const save = async () => {
    const draft = latest()
    const name = draft.name.trim()
    const patternList = draft.patterns
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
    const patch = {
      ...(name && name !== vendor.name ? { name } : {}),
      ...(draft.description !== vendor.description ? { description: draft.description } : {}),
      ...(draft.defaultAcctId && draft.defaultAcctId !== vendor.defaultAcctId
        ? { defaultAcctId: draft.defaultAcctId }
        : {}),
      ...(patternList.join(', ') !== savedPatterns ? { matchPatterns: patternList } : {}),
    }
    if (Object.keys(patch).length > 0) await runCommand('vendors', 'patchVendor', { id: vendor.id, ...patch })
    if (!name) {
      toast.info(`A name can’t be empty, so it stays “${vendor.name}”.`)
      set('name', vendor.name)
    }
  }
  useSaveOnLeave(changed ? JSON.stringify(draft) : null, save)
  const remove = async () => {
    if (await runCommand('vendors', 'deleteVendor', { id: vendor.id })) onDeleted()
    else setConfirmDelete(false)
  }

  return (
    <form
      aria-label="Vendor details"
      className="flex flex-col gap-3"
      onSubmit={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        // Enter in a field saves now.
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault()
          void save()
        }
      }}
    >
      <h3 className="font-medium">Vendor</h3>
      <div className="grid gap-1">
        <TipLabel htmlFor="vendor-name" tip={LEDGER_TIPS['vendor.name']}>
          Name
        </TipLabel>
        <Input id="vendor-name" disabled={!editable} value={draft.name} onChange={(e) => set('name', e.target.value)} />
      </div>
      <div className="grid gap-1">
        <TipLabel htmlFor="vendor-description" tip={LEDGER_TIPS['vendor.description']}>
          Description
        </TipLabel>
        <Input
          id="vendor-description"
          disabled={!editable}
          value={draft.description}
          onChange={(e) => set('description', e.target.value)}
        />
      </div>
      <div className="grid gap-1">
        <TipLabel htmlFor="vendor-default" tip={LEDGER_TIPS['vendor.defaultAccount']}>
          Default account
        </TipLabel>
        <AccountSelect
          id="vendor-default"
          options={options}
          value={draft.defaultAcctId}
          onChange={(v) => set('defaultAcctId', v)}
          disabled={!editable}
        />
      </div>
      <div className="grid gap-1">
        <TipLabel htmlFor="vendor-patterns" tip={LEDGER_TIPS['vendor.matchPatterns']}>
          Matches in bank files
        </TipLabel>
        <Input
          id="vendor-patterns"
          disabled={!editable}
          placeholder="e.g. KROGER, KROGER FUEL"
          value={draft.patterns}
          onChange={(e) => set('patterns', e.target.value)}
        />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id="vendor-active"
          disabled={!editable}
          checked={active}
          onCheckedChange={(v) => {
            const next = v === true
            setActive(next)
            void runCommand('vendors', 'patchVendor', { id: vendor.id, isActive: next }).then(
              (ok) => ok || setActive(!next),
            )
          }}
        />
        <TipLabel htmlFor="vendor-active" tip={LEDGER_TIPS['vendor.active']}>
          Active
        </TipLabel>
      </div>
      <p className="text-muted-foreground text-xs">Changes are saved when you leave this vendor.</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!editable || !changed} onClick={reset}>
          Reset
        </Button>
        {!confirmDelete ? (
          <Button type="button" size="sm" variant="outline" disabled={!editable} onClick={() => setConfirmDelete(true)}>
            Delete…
          </Button>
        ) : (
          <span className="flex items-center gap-1 text-sm">
            Delete {vendor.name}?
            <Button type="button" size="sm" variant="destructive" onClick={() => void remove()}>
              Delete
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </span>
        )}
      </div>
    </form>
  )
}
