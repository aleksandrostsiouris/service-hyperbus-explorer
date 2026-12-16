/** Small helpers over JSON Schema for templates and editor completion. */
import { placeholderName, PRIMITIVES } from './placeholders'

export type SchemaNode = Record<string, unknown>

const isNode = (v: unknown): v is SchemaNode => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Follow local `$ref`s (`#/definitions/...`, `#/$defs/...`). */
export function deref(root: SchemaNode, node: unknown): SchemaNode | null {
  let current = node
  for (let hops = 0; hops < 20; hops++) {
    if (!isNode(current)) return null
    const ref = current['$ref']
    if (typeof ref !== 'string' || !ref.startsWith('#/')) return current
    current = ref
      .slice(2)
      .split('/')
      .reduce<unknown>((at, part) => (isNode(at) ? at[part.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined), root)
  }
  return null
}

/** The schema that applies at a path of property names and array indexes. */
export function schemaAt(root: SchemaNode, path: (string | number)[]): SchemaNode | null {
  let node = deref(root, root)
  for (const step of path) {
    if (!node) return null
    const properties = node['properties']
    const next =
      typeof step === 'number' ? node['items'] : isNode(properties) && step in properties ? properties[step] : node['additionalProperties']
    node = deref(root, next)
  }
  return node
}

const FORMATS: Record<string, string> = {
  'date-time': '2026-01-01T00:00:00Z',
  date: '2026-01-01',
  uuid: '00000000-0000-0000-0000-000000000000',
  email: 'name@example.com'
}

const STRING_FORMATS: [string, RegExp][] = [
  ['date-time', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/],
  ['date', /^\d{4}-\d{2}-\d{2}$/],
  ['uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i],
  ['email', /^[^@\s]+@[^@\s]+\.[^@\s]+$/]
]

/** One schema that accepts everything both accept. */
function merge(a: SchemaNode, b: SchemaNode): SchemaNode {
  const types = (s: SchemaNode): string[] => ([] as string[]).concat((s['type'] as string | string[] | undefined) ?? [])
  let union = [...new Set([...types(a), ...types(b)])]
  if (union.includes('number')) union = union.filter((t) => t !== 'integer')
  const out: SchemaNode = { type: union.length === 1 ? union[0] : union }
  if (a['format'] && a['format'] === b['format']) out['format'] = a['format']

  const pa = a['properties'] as Record<string, SchemaNode> | undefined
  const pb = b['properties'] as Record<string, SchemaNode> | undefined
  if (pa || pb) {
    const keys = [...new Set([...Object.keys(pa ?? {}), ...Object.keys(pb ?? {})])]
    out['properties'] = Object.fromEntries(keys.map((k) => [k, pa?.[k] && pb?.[k] ? merge(pa[k], pb[k]) : (pa?.[k] ?? pb?.[k])]))
    // only an object side can make a property optional
    const required = (s: SchemaNode, other: SchemaNode): string[] =>
      ((s['properties'] ? s['required'] : other['required']) ?? []) as string[]
    const inB = new Set(required(b, a))
    const both = required(a, b).filter((k) => inB.has(k))
    if (both.length) out['required'] = both
  }
  const items = [a['items'], b['items']].filter(isNode)
  if (items.length) out['items'] = items.length === 2 ? merge(items[0] as SchemaNode, items[1] as SchemaNode) : items[0]
  return out
}

/** A starting JSON Schema for a sample payload: every property present is required. */
export function inferSchema(value: unknown): SchemaNode {
  if (value === null) return { type: 'null' }
  if (Array.isArray(value)) {
    return value.length ? { type: 'array', items: value.map(inferSchema).reduce(merge) } : { type: 'array' }
  }
  if (isNode(value)) {
    const keys = Object.keys(value)
    return {
      type: 'object',
      properties: Object.fromEntries(keys.map((k) => [k, inferSchema(value[k])])),
      ...(keys.length ? { required: keys } : {})
    }
  }
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' }
  if (typeof value === 'boolean') return { type: 'boolean' }
  const primitive = placeholderName(String(value))
  if (primitive) return { ...PRIMITIVES[primitive].schema }
  const format = STRING_FORMATS.find(([, pattern]) => pattern.test(String(value)))?.[0]
  return format ? { type: 'string', format } : { type: 'string' }
}

/** An example value that follows the schema, used to start a message body. */
export function template(root: SchemaNode, node: unknown = root, depth = 0): unknown {
  const s = deref(root, node)
  if (!s || depth > 6) return null
  if ('const' in s) return s['const']
  if ('default' in s) return s['default']
  const examples = s['examples']
  if (Array.isArray(examples) && examples.length) return examples[0]
  const values = s['enum']
  if (Array.isArray(values) && values.length) return values[0]
  const type = Array.isArray(s['type']) ? s['type'][0] : s['type']
  const properties = s['properties']
  if (type === 'object' || isNode(properties)) {
    return Object.fromEntries(Object.entries(isNode(properties) ? properties : {}).map(([k, v]) => [k, template(root, v, depth + 1)]))
  }
  if (type === 'array') return s['items'] ? [template(root, s['items'], depth + 1)] : []
  if (type === 'string') return FORMATS[String(s['format'])] ?? ''
  if (type === 'number' || type === 'integer') return typeof s['minimum'] === 'number' ? s['minimum'] : 0
  if (type === 'boolean') return false
  return null
}
