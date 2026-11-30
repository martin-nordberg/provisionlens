import { useState } from 'react'
import { TIP_TRIGGER, Tip } from '@/app/components/Tip.tsx'
import { TIPS } from '@/app/tips.ts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CURRENT_SCHEMA_VERSION, HouseholdFile } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'
import { useUi } from '@/state/uiStore.ts'

type Form = {
  person1Birth: string
  person1Sex: 'male' | 'female'
  person2Birth: string
  person2Sex: 'male' | 'female'
  person2Monthly: string
  person2Claimed: string
}

/**
 * Collects the facts the schema requires before a household can exist [FR-HH-1, FR-HH-3]: Person 1, and optionally
 * Person 2, who may already be claiming Social Security.
 */
export function NewHouseholdDialog() {
  const open = useUi((s) => s.newDialogOpen)
  const setOpen = useUi((s) => s.setNewDialogOpen)
  const [form, setForm] = useState<Form>({
    person1Birth: '',
    person1Sex: 'male',
    person2Birth: '',
    person2Sex: 'female',
    person2Monthly: '',
    person2Claimed: '',
  })
  const [error, setError] = useState<string | null>(null)
  const field = (k: 'person1Birth' | 'person2Birth' | 'person2Monthly' | 'person2Claimed') => ({
    id: k,
    value: form[k],
    'aria-description': TIPS[`new.${k}`],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }),
  })
  const sexSelect = (k: 'person1Sex' | 'person2Sex') => (
    <select
      id={k}
      className="h-9 rounded-md border bg-background px-2 text-sm"
      value={form[k]}
      onChange={(e) => setForm({ ...form, [k]: e.target.value as 'male' | 'female' })}
    >
      <option value="male">Male</option>
      <option value="female">Female</option>
    </select>
  )
  const label = (id: keyof Form, text: string) => (
    <Tip tip={TIPS[`new.${id}`]}>
      <Label htmlFor={id} className={TIP_TRIGGER}>
        {text}
      </Label>
    </Tip>
  )

  const create = () => {
    const claiming = form.person2Monthly.trim() !== '' || form.person2Claimed !== ''
    const parsed = HouseholdFile.safeParse({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      household: {
        people: {
          person1: { birthDate: form.person1Birth, sex: form.person1Sex, ss: { status: 'not_claiming' } },
          ...(form.person2Birth
            ? {
                person2: {
                  birthDate: form.person2Birth,
                  sex: form.person2Sex,
                  ss: claiming
                    ? {
                        status: 'claiming',
                        currentMonthly: Number(form.person2Monthly),
                        claimedDate: form.person2Claimed,
                      }
                    : { status: 'not_claiming' },
                },
              }
            : {}),
        },
      },
      scenarios: [{ id: 'base', name: 'Base case' }],
    })
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => `${i.path.at(-1)?.toString()}: ${i.message}`).join('; '))
      return
    }
    useDocument.getState().newFile(parsed.data)
    setError(null)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New household</DialogTitle>
          <DialogDescription>
            Enter the facts every model needs; everything else is edited in Setup. Leave Person 2 blank for a one-adult
            household.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            {label('person1Birth', 'Person 1 birth date')}
            <Input type="date" {...field('person1Birth')} />
          </div>
          <div className="grid gap-1">
            {label('person1Sex', 'Person 1 sex (for life tables)')}
            {sexSelect('person1Sex')}
          </div>
          <div className="grid gap-1">
            {label('person2Birth', 'Person 2 birth date')}
            <Input type="date" {...field('person2Birth')} />
          </div>
          <div className="grid gap-1">
            {label('person2Sex', 'Person 2 sex (for life tables)')}
            {sexSelect('person2Sex')}
          </div>
          <div className="grid gap-1">
            {label('person2Monthly', 'Person 2 current monthly benefit ($)')}
            <Input inputMode="decimal" {...field('person2Monthly')} />
          </div>
          <div className="grid gap-1">
            {label('person2Claimed', 'Person 2 claimed (month)')}
            <Input type="month" {...field('person2Claimed')} />
          </div>
        </div>
        {error && <p className="text-destructive text-xs">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={create}>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
