import { Checkbox } from '@/components/ui/checkbox'
import { type Grouping, groupings } from '@/ledger/reports/grouping.ts'
import { type ColumnsMode, columnsModes } from '@/ledger/reports/multiPeriod.ts'
import { type Comparison, comparisons } from '@/ledger/reports/periods.ts'
import { TipLabel } from '../TipLabel.tsx'
import { REPORT_TIPS } from './reportTips.ts'

// The filters most reports share [FR-RPT-2, FR-RPT-5]: a comparison, a grouping, and hiding zero rows.

const selectClass = 'h-8 rounded-md border bg-background px-2 text-sm'

export function CompareSelect({ value, onChange }: { value: Comparison; onChange: (c: Comparison) => void }) {
  return (
    <div className="flex items-center gap-1">
      <TipLabel htmlFor="report-compare" tip={REPORT_TIPS.compare}>
        Compare with
      </TipLabel>
      <select
        id="report-compare"
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value as Comparison)}
      >
        {comparisons.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  )
}

export function GroupSelect({
  value,
  onChange,
  allowed,
}: {
  value: Grouping
  onChange: (g: Grouping) => void
  allowed?: Grouping[]
}) {
  return (
    <div className="flex items-center gap-1">
      <TipLabel htmlFor="report-group" tip={REPORT_TIPS.group}>
        Group by
      </TipLabel>
      <select
        id="report-group"
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value as Grouping)}
      >
        {groupings
          .filter((g) => !allowed || allowed.includes(g.value))
          .map((g) => (
            <option key={g.value} value={g.value}>
              {g.label}
            </option>
          ))}
      </select>
    </div>
  )
}

export function HideZeroToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <Checkbox id="report-hide-zero" checked={value} onCheckedChange={(v) => onChange(v === true)} />
      <TipLabel htmlFor="report-hide-zero" tip={REPORT_TIPS.hideZero}>
        Hide zero rows
      </TipLabel>
    </div>
  )
}

export function ColumnsSelect({ value, onChange }: { value: ColumnsMode; onChange: (m: ColumnsMode) => void }) {
  return (
    <div className="flex items-center gap-1">
      <TipLabel htmlFor="report-columns" tip={REPORT_TIPS.columns}>
        Columns
      </TipLabel>
      <select
        id="report-columns"
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value as ColumnsMode)}
      >
        {columnsModes.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
    </div>
  )
}
