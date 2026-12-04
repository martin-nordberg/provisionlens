import { TIP_TRIGGER, Tip } from '@/app/components/Tip.tsx'
import { cn } from '@/lib/utils'
import { type TableStyle, thClass } from './tableStyles.ts'

// A column heading in one of the table styles [FR-UI-28, D: OQ-UI-17]. A heading that isn't self-evident has a
// tooltip; a column of icons only (the register's pencil, row actions) has a label for screen readers but nothing to
// see, so no column with data has a visibly blank heading.

export function TableHeading({
  style,
  label,
  tip,
  num,
  iconOnly,
  className,
  colSpan,
}: {
  style: TableStyle
  label: string
  tip?: string
  /** A column of numbers: right-aligned. */
  num?: boolean
  /** A column of icons: the label is for screen readers only. */
  iconOnly?: boolean
  className?: string
  colSpan?: number
}) {
  return (
    <th scope="col" colSpan={colSpan} className={cn(thClass(style, num), className)}>
      {iconOnly ? (
        <span className="sr-only">{label}</span>
      ) : tip ? (
        <Tip tip={tip}>
          <span className={TIP_TRIGGER}>{label}</span>
        </Tip>
      ) : (
        label
      )}
    </th>
  )
}
