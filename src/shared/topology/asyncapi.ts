import { stringify } from 'yaml'
import { mayReceive, messagesOfTopic, type Message, type Subscription, type Topic, type Topology } from './model'

export type AsyncApiOptions = { mode: 'overview' } | { mode: 'application'; application: string }

/** Publisher and subscriber names, the applications an AsyncAPI document can describe. */
export function applications(t: Topology): string[] {
  const names = [...t.topics.map((x) => x.name), ...t.subscriptions.map((s) => s.name)]
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

/** Unique keys that are safe inside `$ref` pointers and component names. */
function keys(): (raw: string) => string {
  const used = new Set<string>()
  return (raw) => {
    const base = raw.replace(/[^A-Za-z0-9_-]+/g, '_') || 'item'
    let key = base
    for (let i = 2; used.has(key); i++) key = `${base}_${i}`
    used.add(key)
    return key
  }
}

const ref = (...parts: string[]): { $ref: string } => ({ $ref: `#/${parts.join('/')}` })

function subscriptionBinding(s: Subscription): Record<string, unknown> {
  return {
    name: s.name,
    maxDeliveryCount: s.maxDeliveryCount,
    lockDuration: s.lockDuration,
    requiresSession: s.requiresSession,
    deadLetterOnExpiry: s.deadLetterOnExpiry,
    rules: s.rules
  }
}

export function toAsyncApi(t: Topology, options: AsyncApiOptions): string {
  const app = options.mode === 'application' ? options.application : null
  const channelKey = keys()
  const operationKey = keys()
  const messageKey = keys()
  const messageKeys = new Map<string, string>(t.messages.map((m) => [m.id, messageKey(m.name)]))

  const channels: Record<string, unknown> = {}
  const operations: Record<string, unknown> = {}
  const usedMessages = new Map<string, Message>()

  const operation = (
    name: string,
    action: 'send' | 'receive',
    channel: string,
    messages: Message[],
    application: string,
    subscription?: string
  ): void => {
    operations[operationKey(name)] = {
      action,
      channel: ref('channels', channel),
      ...(messages.length ? { messages: messages.map((m) => ref('channels', channel, 'messages', messageKeys.get(m.id) as string)) } : {}),
      ...(app === null ? { 'x-application': application } : {}),
      ...(subscription ? { 'x-servicebus': { subscription } } : {})
    }
  }

  const addTopic = (topic: Topic): void => {
    const sends = (app === null || topic.name.trim() === app) && topic.messageIds.length > 0
    const receives = t.subscriptions.filter((s) => s.topicId === topic.id && (app === null || s.name.trim() === app))
    if (app !== null && !sends && receives.length === 0) return

    const channel = channelKey(topic.name)
    const all = messagesOfTopic(t, topic.id)
    const sent = sends ? all.filter((m) => topic.messageIds.includes(m.id)) : []
    const received = receives.map((s) => ({ sub: s, messages: all.filter((m) => mayReceive(s, m.name)) }))
    const relevant = app === null ? all : all.filter((m) => sent.includes(m) || received.some((r) => r.messages.includes(m)))
    for (const m of relevant) usedMessages.set(m.id, m)

    channels[channel] = {
      address: topic.name,
      servers: [ref('servers', 'serviceBus')],
      messages: Object.fromEntries(
        relevant.map((m) => [messageKeys.get(m.id) as string, ref('components', 'messages', messageKeys.get(m.id) as string)])
      ),
      'x-servicebus': {
        defaultMessageTimeToLive: topic.defaultMessageTimeToLive,
        duplicateDetection: topic.duplicateDetection,
        subscriptions: receives.map(subscriptionBinding)
      }
    }
    if (sends) operation(`${topic.name}_send`, 'send', channel, sent, topic.name)
    for (const r of received) operation(`${r.sub.name}_receive_${topic.name}`, 'receive', channel, r.messages, r.sub.name, r.sub.name)
  }
  for (const topic of t.topics) addTopic(topic)

  const messages = t.messages.filter((m) => usedMessages.has(m.id))
  const document = {
    asyncapi: '3.0.0',
    info: { title: app === null ? t.name : `${t.name}: ${app}`, version: '1.0.0' },
    defaultContentType: 'application/json',
    servers: {
      serviceBus: {
        host: '{namespace}.servicebus.windows.net',
        protocol: 'amqps',
        protocolVersion: '1.0',
        variables: { namespace: { default: 'your-namespace', description: 'Azure Service Bus namespace name' } }
      }
    },
    channels,
    operations,
    components: {
      messages: Object.fromEntries(
        messages.map((m) => {
          const key = messageKeys.get(m.id) as string
          return [
            key,
            {
              name: m.name,
              title: m.name,
              headers: {
                type: 'object',
                properties: {
                  messageId: { type: 'string' },
                  subject: { type: 'string', const: m.name },
                  ...(m.sessionIdField
                    ? { sessionId: { type: 'string', description: `Taken from the payload field ${m.sessionIdField}` } }
                    : {})
                },
                required: m.sessionIdField ? ['subject', 'sessionId'] : ['subject']
              },
              payload: ref('components', 'schemas', key)
            }
          ]
        })
      ),
      schemas: Object.fromEntries(messages.map((m) => [messageKeys.get(m.id) as string, m.payloadSchema]))
    }
  }
  return stringify(document, { aliasDuplicateObjects: false, lineWidth: 0 })
}
