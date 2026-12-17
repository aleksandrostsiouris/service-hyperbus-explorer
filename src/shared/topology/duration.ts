export interface DurationParts {
  d: number
  h: number
  m: number
  s: number
}

const ISO = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.\d+)?S)?)?$/

/** Days, hours, minutes and seconds of an ISO 8601 duration; null for years, months or text that is not one. */
export function fromDuration(value: string): DurationParts | null {
  const m = ISO.exec(value)
  if (!m || value === 'P' || value.endsWith('T')) return null
  return { d: Number(m[1] ?? 0) * 7 + Number(m[2] ?? 0), h: Number(m[3] ?? 0), m: Number(m[4] ?? 0), s: Number(m[5] ?? 0) }
}

/** `PT1M`, `P14D`, `P1DT2H30M`; nothing at all is `PT0S`. */
export function toDuration({ d, h, m, s }: DurationParts): string {
  const time = `${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s ? `${s}S` : ''}`
  if (!d && !time) return 'PT0S'
  return `P${d ? `${d}D` : ''}${time ? `T${time}` : ''}`
}
