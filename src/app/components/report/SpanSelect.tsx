import { TipLabel } from '../TipLabel.tsx'

// A choice of how far back a chart goes (years or months).

export function SpanSelect({
  id,
  label,
  tip,
  value,
  choices,
  format,
  onChange,
}: {
  id: string
  label: string
  tip: string
  value: number
  choices: readonly number[]
  format: (n: number) => string
  onChange: (n: number) => void
}) {
  return (
    <div className="flex items-center gap-1">
      <TipLabel htmlFor={id} tip={tip}>
        {label}
      </TipLabel>
      <select
        id={id}
        className="h-8 rounded-md border bg-background px-2 text-sm"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {choices.map((n) => (
          <option key={n} value={n}>
            {format(n)}
          </option>
        ))}
      </select>
    </div>
  )
}
