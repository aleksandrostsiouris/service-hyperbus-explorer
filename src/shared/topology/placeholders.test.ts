// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { instanceProblems } from './json-schema'
import { expandBody, fillPlaceholders, maskPlaceholders, parseExample } from './placeholders'
import { inferSchema } from './schema-tools'

const EXAMPLE = '{ "id": {uuid}, "qty": {int}, "at": "{datetime}", "note": "use {uuid} here", "lines": [{string}], "empty": {} }'

describe('placeholders', () => {
  it('types the schema from them', () => {
    expect(inferSchema(parseExample(EXAMPLE))).toMatchObject({
      properties: {
        id: { type: 'string', format: 'uuid' },
        qty: { type: 'integer' },
        at: { type: 'string', format: 'date-time' },
        note: { type: 'string' },
        lines: { items: { type: 'string' } }
      }
    })
  })

  it('fills them with values that satisfy that schema', () => {
    const value = parseExample(EXAMPLE)
    const filled = fillPlaceholders(value) as { note: string }
    expect(instanceProblems(inferSchema(value), filled)).toEqual([])
    // a placeholder inside longer text is left alone
    expect(filled.note).toBe('use {uuid} here')
  })

  it('keeps editor positions when masking', () => {
    expect(maskPlaceholders(EXAMPLE)).toHaveLength(EXAMPLE.length)
    expect(() => JSON.parse(maskPlaceholders(EXAMPLE))).not.toThrow()
  })

  it('leaves bodies without placeholders untouched', () => {
    expect(expandBody('{"a":1}')).toBe('{"a":1}')
    expect(expandBody('not json {uuid')).toBe('not json {uuid')
    expect(expandBody('{"id": {uuid}}')).toMatch(/"id": "[0-9a-f-]{36}"/)
  })
})
