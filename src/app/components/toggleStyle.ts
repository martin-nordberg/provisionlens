import { toggleVariants } from '@/components/ui/toggle'
import { cn } from '@/lib/utils'

// Toggle button groups look the same everywhere: a border around the group, borderless buttons inside, and the active
// button in the light track blue with black text. They cover shadcn ToggleGroups (data-state="on") and hand-made
// groups of buttons (aria-pressed), tabs (aria-selected) or links (aria-current).

/** The group: a bordered strip around its buttons. Add it to a ToggleGroup's className or a plain container. */
export const TOGGLE_GROUP = 'flex w-fit flex-wrap items-center gap-0.5 rounded-lg border p-0.5'

/** An item's on and off look, for ToggleGroupItem's className. */
export const ACTIVE_TOGGLE =
  'text-muted-foreground hover:text-foreground data-[state=on]:bg-brand-track data-[state=on]:text-foreground data-[state=on]:hover:bg-brand-track/80 aria-pressed:bg-brand-track aria-pressed:text-foreground aria-pressed:hover:bg-brand-track/80 aria-selected:bg-brand-track aria-selected:text-foreground aria-[current=page]:bg-brand-track aria-[current=page]:text-foreground'

/** A hand-made group's button or link: the small toggle size with the shared on and off look. */
export const toggleItem = (className?: string) => cn(toggleVariants({ size: 'sm' }), ACTIVE_TOGGLE, className)
