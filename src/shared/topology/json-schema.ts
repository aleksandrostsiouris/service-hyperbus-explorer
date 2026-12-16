import { Validator, type OutputUnit, type Schema } from '@cfworker/json-schema'
import metaSchema from 'ajv/dist/refs/json-schema-draft-07.json'

/**
 * JSON Schema checks without code generation: the renderer's Content-Security-Policy forbids
 * eval, which rules out compiling validators (ajv) at runtime.
 */
const meta = new Validator(metaSchema as Schema, '7', false)

/** Problems with the schema itself; empty when it is a valid draft-07 schema. */
export function schemaProblems(schema: unknown): string[] {
  return meta.validate(schema).errors.map((e) => `${e.instanceLocation.replace(/^#/, '') || '/'}: ${e.error}`)
}

export interface InstanceProblem {
  /** JSON pointer into the value, "" for the root */
  pointer: string
  message: string
}

/** Problems with a value against a schema, without the "a child failed" wrapper entries. */
export function instanceProblems(schema: Record<string, unknown>, value: unknown): InstanceProblem[] {
  let errors: OutputUnit[]
  try {
    errors = new Validator(schema as Schema, '7', false).validate(value).errors
  } catch {
    return [] // an unresolvable $ref: validate() already reports the schema as invalid
  }
  const wrappers = new Set(['properties', 'items', 'allOf', '$ref', 'patternProperties'])
  return errors.filter((e) => !wrappers.has(e.keyword)).map((e) => ({ pointer: e.instanceLocation.replace(/^#/, ''), message: e.error }))
}
