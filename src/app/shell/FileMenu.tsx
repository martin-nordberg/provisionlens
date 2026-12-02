import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { closePlens, newPlens, openPlens, openRecentPlens, savePlensCopy, usePlensFile } from '@/app/files/plensFile.ts'
import { listRecent, type RecentFile } from '@/app/files/recentFiles.ts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const mod = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'

/** File commands [FR-STO-1]: the household's .plens file, which holds its ledger, budget, goals and plan. */
export function FileMenu() {
  const navigate = useNavigate()
  const hasFile = usePlensFile((s) => s.file !== null)
  const [recent, setRecent] = useState<RecentFile[]>([])
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (open) void listRecent().then(setRecent)
  }, [open])

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm">
          File
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuItem onSelect={() => void newPlens()}>
          New file…<DropdownMenuShortcut>{mod}Alt+N</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void openPlens()}>
          Open file…<DropdownMenuShortcut>{mod}O</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={recent.length === 0}>Open recent</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {recent.map((r) => (
              <DropdownMenuItem key={`${r.name}-${r.openedAt}`} onSelect={() => void openRecentPlens(r)}>
                {r.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem disabled={!hasFile} onSelect={() => void savePlensCopy()}>
          Save a copy…<DropdownMenuShortcut>{mod}Shift+S</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!hasFile} onSelect={() => void navigate({ to: '/setup/file' })}>
          File settings…
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!hasFile} onSelect={() => void closePlens()}>
          Close file
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
