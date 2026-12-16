/**
 * Placeholders such as `{uuid}` in a sample payload. Each names a primitive: it types the
 * generated schema and becomes a fresh value when the message is sent.
 */
export const PRIMITIVES = {
  uuid: { schema: { type: 'string', format: 'uuid' }, info: 'Random UUID', make: (): unknown => crypto.randomUUID() },
  string: { schema: { type: 'string' }, info: 'Text', make: (): unknown => 'text' },
  int: { schema: { type: 'integer' }, info: 'Whole number', make: (): unknown => Math.floor(Math.random() * 1000) },
  number: { schema: { type: 'number' }, info: 'Decimal number', make: (): unknown => Math.round(Math.random() * 100_000) / 100 },
  boolean: { schema: { type: 'boolean' }, info: 'true or false', make: (): unknown => Math.random() < 0.5 },
  date: { schema: { type: 'string', format: 'date' }, info: "Today's date", make: (): unknown => new Date().toISOString().slice(0, 10) },
  datetime: { schema: { type: 'string', format: 'date-time' }, info: 'Current time, UTC', make: (): unknown => new Date().toISOString() },
  email: { schema: { type: 'string', format: 'email' }, info: 'Email address', make: (): unknown => 'name@example.com' },
  null: { schema: { type: 'null' }, info: 'null', make: (): unknown => null }
}

export type Primitive = keyof typeof PRIMITIVES

const NAMES = Object.keys(PRIMITIVES).join('|')
/** a JSON string (skipped over) or a placeholder written without quotes */
const BARE = new RegExp(`"(?:[^"\\\\]|\\\\.)*"|\\{(${NAMES})\\}`, 'g')
const WHOLE = new RegExp(`^\\{(${NAMES})\\}$`)

/** The primitive a string value stands for, when it is exactly one placeholder. */
export const placeholderName = (value: string): Primitive | null => (WHOLE.exec(value)?.[1] as Primitive | undefined) ?? null

/** `{uuid}` → `"uuid"`: same length, so editor positions still line up. */
export const maskPlaceholders = (text: string): string =>
  text.replace(BARE, (match, name: string | undefined) => (name ? `"${name}"` : match))

/** JSON.parse that also accepts unquoted placeholders, kept as `"{name}"` strings. */
export const parseExample = (text: string): unknown =>
  JSON.parse(text.replace(BARE, (match, name: string | undefined) => (name ? `"{${name}}"` : match)))

/** Replace every placeholder with a generated value. */
export function fillPlaceholders(value: unknown): unknown {
  if (typeof value === 'string') {
    const name = placeholderName(value)
    return name ? PRIMITIVES[name].make() : value
  }
  if (Array.isArray(value)) return value.map(fillPlaceholders)
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillPlaceholders(v)]))
  }
  return value
}

/** A message body with its placeholders filled in; returned untouched when it has none. */
export function expandBody(text: string): string {
  try {
    const value = parseExample(text)
    const filled = JSON.stringify(fillPlaceholders(value), null, 2)
    const unchanged = JSON.stringify(value, null, 2) === filled && maskPlaceholders(text) === text
    return unchanged ? text : filled
  } catch {
    return text
  }
}
