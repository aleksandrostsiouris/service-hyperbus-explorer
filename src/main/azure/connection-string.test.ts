import { describe, expect, it } from 'vitest'
import { parseEndpoint } from './connection-string'

describe('parseEndpoint', () => {
  it('extracts the host without scheme or trailing slash', () => {
    const r = parseEndpoint('Endpoint=sb://contoso.servicebus.windows.net/;SharedAccessKeyName=root;SharedAccessKey=abc=')
    expect(r).toEqual({ endpoint: 'contoso.servicebus.windows.net', emulator: false })
  })

  it('flags the local emulator and keeps the port', () => {
    const r = parseEndpoint('Endpoint=sb://localhost:5673;SharedAccessKeyName=root;SharedAccessKey=k;UseDevelopmentEmulator=true;')
    expect(r).toEqual({ endpoint: 'localhost:5673', emulator: true })
  })

  it('is case-insensitive on keys', () => {
    expect(parseEndpoint('endpoint=sb://x.servicebus.windows.net;usedevelopmentemulator=TRUE').emulator).toBe(true)
  })

  it('rejects a string without an endpoint', () => {
    expect(() => parseEndpoint('SharedAccessKeyName=root;SharedAccessKey=k')).toThrow(/Endpoint/)
  })

  it('never exposes the key in the result', () => {
    const r = parseEndpoint('Endpoint=sb://x.servicebus.windows.net/;SharedAccessKey=TOPSECRET')
    expect(JSON.stringify(r)).not.toContain('TOPSECRET')
  })
})
