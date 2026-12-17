// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fromDuration, toDuration } from './duration'
import { emptyTopology, needsSession, type Topology } from './model'
import { validate } from './validate'

const design = (requiresSession: boolean, sessionIdField?: string): Topology => ({
  ...emptyTopology(),
  topics: [{ id: 't', name: 'orders', defaultMessageTimeToLive: 'P14D', duplicateDetection: false, messageIds: ['m'] }],
  subscriptions: [
    {
      id: 's',
      topicId: 't',
      name: 'erp',
      maxDeliveryCount: 10,
      lockDuration: 'PT1M',
      requiresSession,
      deadLetterOnExpiry: true,
      rules: [{ name: 'created', type: 'correlation', subject: 'OrderCreated' }]
    }
  ],
  messages: [
    {
      id: 'm',
      name: 'OrderCreated',
      payloadSchema: { type: 'object', properties: { orderId: { type: 'string' } } },
      ...(sessionIdField ? { sessionIdField } : {})
    }
  ]
})

describe('durations', () => {
  it('round-trips ISO 8601', () => {
    for (const iso of ['PT1M', 'P14D', 'P1DT2H30M', 'PT45S']) expect(toDuration(fromDuration(iso)!)).toBe(iso)
    expect(toDuration({ d: 0, h: 0, m: 0, s: 0 })).toBe('PT0S')
    expect(fromDuration('P1W')).toMatchObject({ d: 7 })
    expect(fromDuration('P1M')).toBeNull()
    expect(fromDuration('banana')).toBeNull()
  })
})

describe('session ids', () => {
  it('are required for messages that reach a session subscriber', () => {
    expect(needsSession(design(true), design(true).messages[0]!)).toBe(true)
    expect(validate(design(true)).some((i) => i.level === 'error' && i.message.includes('session ID'))).toBe(true)
    expect(validate(design(true, 'orderId')).some((i) => i.message.includes('session ID'))).toBe(false)
    expect(validate(design(false)).some((i) => i.message.includes('session ID'))).toBe(false)
  })

  it('warn when the chosen field is not in the schema', () => {
    expect(validate(design(true, 'nope')).some((i) => i.level === 'warning' && i.message.includes('nope'))).toBe(true)
  })
})

interface EmulatorTopic {
  Name: string
  Properties: { DefaultMessageTimeToLive: string }
  Subscriptions: { Properties: { RequiresSession: boolean }; Rules: { Properties: { CorrelationFilter: unknown } }[] }[]
}

describe('emulator config', () => {
  it('maps the design and caps the time to live', async () => {
    const { toEmulatorConfig } = await import('./emulator')
    const { content, notes } = toEmulatorConfig(design(true, 'orderId'))
    const config = JSON.parse(content) as { UserConfig: { Namespaces: { Name: string; Topics: EmulatorTopic[] }[] } }
    const topic = config.UserConfig.Namespaces[0]!.Topics[0]!
    expect(topic.Name).toBe('orders')
    expect(topic.Properties.DefaultMessageTimeToLive).toBe('PT1H')
    expect(notes[0]).toContain('capped')
    expect(topic.Subscriptions[0]!.Properties.RequiresSession).toBe(true)
    expect(topic.Subscriptions[0]!.Rules[0]!.Properties.CorrelationFilter).toEqual({ Label: 'OrderCreated' })
  })
})
