import type { ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@renderer/components/ui/select'

export interface ChoiceOption {
  value: string
  label: string
  /** options sharing a group are listed under its heading */
  group?: string
}

// Radix items cannot have an empty value, but "none" is a useful choice
const EMPTY = '__empty__'

/** One-of-many picker on shadcn's Select; an empty string value stands for "none". */
export function Choice({
  label,
  value,
  onChange,
  options,
  className
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: ChoiceOption[]
  className?: string
}): ReactNode {
  const item = (o: ChoiceOption): ReactNode => (
    <SelectItem key={o.value} value={o.value || EMPTY}>
      {o.label}
    </SelectItem>
  )
  const groups = [...new Set(options.map((o) => o.group))]
  return (
    <Select value={value || EMPTY} onValueChange={(v) => onChange(v === EMPTY ? '' : v)}>
      <SelectTrigger aria-label={label} size="sm" className={cn('w-full text-xs', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-64">
        {groups.map((group) =>
          group === undefined ? (
            options.filter((o) => o.group === undefined).map(item)
          ) : (
            <SelectGroup key={group}>
              <SelectLabel>{group}</SelectLabel>
              {options.filter((o) => o.group === group).map(item)}
            </SelectGroup>
          )
        )}
      </SelectContent>
    </Select>
  )
}
