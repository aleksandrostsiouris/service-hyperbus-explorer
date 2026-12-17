import type { ReactNode } from 'react'
import { fromDuration, toDuration, type DurationParts } from '@shared/topology/duration'
import { Input } from '@renderer/components/ui/input'

const NAMES: Record<keyof DurationParts, string> = { d: 'days', h: 'hours', m: 'minutes', s: 'seconds' }

/** Time-picker style segments (days, hours, minutes, seconds) that read and write an ISO 8601 duration. */
export function DurationField({
  label,
  value,
  onChange,
  units
}: {
  label: string
  value: string
  onChange: (iso: string) => void
  units: (keyof DurationParts)[]
}): ReactNode {
  const parts = fromDuration(value) ?? { d: 0, h: 0, m: 0, s: 0 }
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      {units.map((unit) => (
        <label key={unit} className="flex items-center gap-1 text-[11px] text-muted">
          <Input
            aria-label={`${label}, ${NAMES[unit]}`}
            inputMode="numeric"
            className="h-8 w-12 px-1.5 text-center text-xs tabular-nums"
            value={String(parts[unit])}
            onChange={(e) => onChange(toDuration({ ...parts, [unit]: Number(e.target.value.replace(/\D/g, '').slice(0, 6)) }))}
          />
          {unit}
        </label>
      ))}
      <span className="font-mono text-[10.5px] text-muted">{value}</span>
    </div>
  )
}
