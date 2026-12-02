import { describe, expect, it } from 'vitest'
import { IpcSchemas } from './ipc'

const ref = { kind: 'queue', name: 'orders' } as const

describe('IPC request schemas', () => {
  it('accepts a valid peek and rejects out-of-range counts', () => {
    const ok = { connectionId: 'c1', entity: ref, subQueue: 'active', count: 100 }
    expect(IpcSchemas['messages:peek'].safeParse(ok).success).toBe(true)
    expect(IpcSchemas['messages:peek'].safeParse({ ...ok, count: 0 }).success).toBe(false)
    expect(IpcSchemas['messages:peek'].safeParse({ ...ok, count: 501 }).success).toBe(false)
  })

  it('only accepts numeric sequence numbers as cursors', () => {
    const base = { connectionId: 'c1', entity: ref, subQueue: 'deadletter', count: 10 }
    expect(IpcSchemas['messages:peek'].safeParse({ ...base, fromSequenceNumber: '12345' }).success).toBe(true)
    expect(IpcSchemas['messages:peek'].safeParse({ ...base, fromSequenceNumber: '12; drop' }).success).toBe(false)
  })

  it('rejects unknown sub-queues and malformed entity references', () => {
    expect(IpcSchemas['messages:peek'].safeParse({ connectionId: 'c', entity: ref, subQueue: 'nope', count: 1 }).success).toBe(false)
    expect(
      IpcSchemas['messages:peek'].safeParse({
        connectionId: 'c',
        entity: { kind: 'subscription', name: 'x' },
        subQueue: 'active',
        count: 1
      }).success
    ).toBe(false)
  })

  it('limits send copies and validates the schedule timestamp', () => {
    const base = { connectionId: 'c', target: { kind: 'queue', name: 'q' }, message: { body: 'x' } }
    expect(IpcSchemas['messages:send'].parse(base).copies).toBe(1)
    expect(IpcSchemas['messages:send'].safeParse({ ...base, copies: 1001 }).success).toBe(false)
    expect(IpcSchemas['messages:send'].safeParse({ ...base, scheduledEnqueueTimeUtc: 'tomorrow' }).success).toBe(false)
    expect(IpcSchemas['messages:send'].safeParse({ ...base, scheduledEnqueueTimeUtc: '2030-01-01T10:00:00.000Z' }).success).toBe(true)
  })

  it('normalises and validates Entra namespace input', () => {
    const parse = (namespace: string) => IpcSchemas['connections:add-entra'].safeParse({ accountId: 'a', name: 'n', namespace })
    expect(parse('Contoso-Prod').success).toBe(true)
    expect(parse('contoso-prod.servicebus.windows.net').success).toBe(true)
    expect(parse('evil.example.com').success).toBe(false)
    expect(parse('x').success).toBe(false)
  })

  it('requires at least one sequence number to settle a receive session', () => {
    expect(IpcSchemas['receive:settle'].safeParse({ sessionId: 's', op: 'complete', sequenceNumbers: [] }).success).toBe(false)
    expect(IpcSchemas['receive:settle'].safeParse({ sessionId: 's', op: 'complete', sequenceNumbers: ['1'] }).success).toBe(true)
  })
})
