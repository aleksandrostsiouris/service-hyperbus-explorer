import type { SchemaNode } from './schema-tools'
import type { Topology } from './model'

const isNode = (v: unknown): v is SchemaNode => typeof v === 'object' && v !== null && !Array.isArray(v)

export const pascalCase = (value: string): string =>
  value
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('')

/** A C# namespace suggestion from the topology name. */
export const defaultNamespace = (name: string): string => {
  const base = pascalCase(name)
  return /^[A-Za-z_]/.test(base) ? `${base}.Contracts` : 'Contracts'
}

/**
 * Modelina names a class after its schema's `title`; without one, nested types come out as
 * `AnonymousSchema_7`. It also adds a dictionary for extra properties unless they are ruled out.
 */
function named(node: unknown, name: string): unknown {
  if (!isNode(node)) return node
  const out: SchemaNode = { ...node }
  const properties = node['properties']
  if (isNode(properties)) {
    out['title'] ??= name
    out['additionalProperties'] ??= false
    out['properties'] = Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, named(v, name + pascalCase(k))]))
  } else if (Array.isArray(node['enum'])) {
    out['title'] ??= name
  }
  if (node['items']) out['items'] = named(node['items'], `${name}Item`)
  return out
}

/** The topology with type names filled into its payload schemas, ready for code generation. */
export const withTypeNames = (t: Topology): Topology => ({
  ...t,
  messages: t.messages.map((m) => ({ ...m, payloadSchema: named(m.payloadSchema, pascalCase(m.name) || 'Message') as SchemaNode }))
})
