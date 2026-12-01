import type { ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { glossaryTerm } from '@/help/glossary.ts'

/** A glossary term where it appears [FR-HLP-9]: underlined, its definition on hover, a link to the glossary. */
export function Term({ id, children }: { id: string; children: ReactNode }) {
  const t = glossaryTerm(id)
  if (!t) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          href={`#/help/glossary#${t.id}`}
          className="underline decoration-dotted underline-offset-2 hover:text-brand"
          data-term={t.id}
          aria-description={t.definition}
        >
          {children}
        </a>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">{t.definition}</TooltipContent>
    </Tooltip>
  )
}
