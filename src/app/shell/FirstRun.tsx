import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

// The educational disclaimer on first run [FR-PRD-7]; it's always in the status bar after that.

const KEY = 'plens-disclaimer-seen'

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return true
  }
}

export function FirstRun() {
  const [open, setOpen] = useState(() => !seen())
  const close = () => {
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      // Private windows may refuse storage; the disclaimer is always in the status bar too.
    }
    setOpen(false)
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Welcome to ProvisionLens</DialogTitle>
          <DialogDescription>Your household’s money, past to future, in one file on this computer.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          ProvisionLens is an educational planning tool, not financial, tax or legal advice. Its results depend on its
          assumptions and on tax and benefit rules that may be simplified or out of date. Check important decisions with
          a qualified professional.
        </p>
        <p className="text-muted-foreground text-sm">Your data stays on this computer; nothing is sent anywhere.</p>
        <DialogFooter>
          <Button onClick={close}>I understand</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
