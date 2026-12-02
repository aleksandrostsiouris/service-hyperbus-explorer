import { describe, expect, it } from 'vitest'
import { mapBody } from './body'

describe('mapBody', () => {
  it('pretty-prints JSON text', () => {
    const r = mapBody('{"a":1,"b":[2]}')
    expect(r.bodyKind).toBe('json')
    expect(r.body).toBe('{\n  "a": 1,\n  "b": [\n    2\n  ]\n}')
  })

  it('treats AMQP object bodies as JSON', () => {
    expect(mapBody({ hello: 'world' }).bodyKind).toBe('json')
  })

  it('detects XML and plain text', () => {
    expect(mapBody('<order id="1"/>').bodyKind).toBe('xml')
    expect(mapBody('just words').bodyKind).toBe('text')
  })

  it('decodes UTF-8 bytes, including multibyte characters', () => {
    const r = mapBody(Buffer.from('héllo €', 'utf8'))
    expect(r.bodyKind).toBe('text')
    expect(r.body).toBe('héllo €')
    expect(r.size).toBe(Buffer.byteLength('héllo €'))
  })

  it('returns base64 for binary payloads', () => {
    const bytes = Uint8Array.from([0xff, 0xfe, 0x00, 0x80])
    const r = mapBody(bytes)
    expect(r.bodyKind).toBe('binary')
    expect(Buffer.from(r.body, 'base64')).toEqual(Buffer.from(bytes))
    expect(r.size).toBe(4)
  })

  it('handles an empty body', () => {
    expect(mapBody(null).body).toBe('null')
  })
})
