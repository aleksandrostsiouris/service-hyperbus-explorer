import { useState, type ReactNode } from 'react'
import { CalendarIcon } from 'lucide-react'
import { Button } from '@renderer/components/ui/glass'
import { Calendar } from '@renderer/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renderer/components/ui/select'

const two = (n: number): string => String(n).padStart(2, '0')
const numbers = (count: number): string[] => Array.from({ length: count }, (_, i) => two(i))
const HOURS = numbers(24)
const MINUTES = numbers(60)

/** The same "YYYY-MM-DDTHH:mm" local form a datetime-local input produces. */
const toValue = (d: Date): string =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`

function inFiveMinutes(): Date {
  const date = new Date()
  date.setMinutes(date.getMinutes() + 5)
  return date
}

function TimePart({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: string
  options: string[]
  onChange: (value: string) => void
}): ReactNode {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} size="sm" className="w-[72px] text-[13px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-56">
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** shadcn calendar in a popover with 24-hour time, replacing the native datetime-local control. */
export function DateTimePicker({ value, onChange }: { value: string; onChange: (value: string) => void }): ReactNode {
  const [open, setOpen] = useState(false)
  const selected = value ? new Date(value) : undefined
  // a picked day keeps the chosen time, or starts five minutes from now
  const base = (): Date => selected ?? inFiveMinutes()
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const setTime = (hours: number, minutes: number): void => {
    const next = new Date(base())
    next.setHours(hours, minutes, 0, 0)
    onChange(toValue(next))
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button className="justify-start tabular-nums">
          <CalendarIcon size={14} />
          {selected
            ? selected.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })
            : 'Pick date and time'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-0">
        <Calendar
          mode="single"
          selected={selected}
          {...(selected ? { defaultMonth: selected } : {})}
          disabled={{ before: today }}
          onSelect={(day) => {
            if (!day) return
            const time = base()
            const next = new Date(day)
            next.setHours(time.getHours(), time.getMinutes(), 0, 0)
            onChange(toValue(next))
          }}
        />
        <div className="flex items-center gap-2 border-t px-3 py-2 text-xs">
          Time
          <TimePart
            label="Hour"
            value={selected ? two(selected.getHours()) : ''}
            options={HOURS}
            onChange={(h) => setTime(Number(h), base().getMinutes())}
          />
          :
          <TimePart
            label="Minute"
            value={selected ? two(selected.getMinutes()) : ''}
            options={MINUTES}
            onChange={(m) => setTime(base().getHours(), Number(m))}
          />
          <div className="flex-1" />
          <Button size="sm" variant="primary" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
