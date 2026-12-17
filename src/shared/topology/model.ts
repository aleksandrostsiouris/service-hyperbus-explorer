import { z } from 'zod'

/** The topology designer's source of truth. Node positions live beside it, never inside it. */
const RuleSchema = z.discriminatedUnion('type', [
  z.object({
    name: z.string(),
    type: z.literal('correlation'),
    subject: z.string().optional(),
    properties: z.record(z.string(), z.string()).optional()
  }),
  z.object({ name: z.string(), type: z.literal('sql'), expression: z.string() })
])

export const TopologySchema = z.object({
  schemaVersion: z.literal(1),
  name: z.string(),
  // shown as "Publisher": a Service Bus topic and the events published to it
  topics: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      defaultMessageTimeToLive: z.string(),
      duplicateDetection: z.boolean(),
      messageIds: z.array(z.string()).default([])
    })
  ),
  subscriptions: z.array(
    z.object({
      id: z.string(),
      topicId: z.string(),
      name: z.string(),
      maxDeliveryCount: z.number(),
      lockDuration: z.string(),
      requiresSession: z.boolean(),
      deadLetterOnExpiry: z.boolean(),
      rules: z.array(RuleSchema)
    })
  ),
  messages: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      payloadSchema: z.record(z.string(), z.unknown()),
      /** sample payload the schema can be generated from, kept as typed */
      example: z.string().optional(),
      /** payload property whose value is the session ID, for subscribers that require sessions */
      sessionIdField: z.string().optional()
    })
  )
})

export type Topology = z.infer<typeof TopologySchema>
export type Topic = Topology['topics'][number]
export type Subscription = Topology['subscriptions'][number]
export type Message = Topology['messages'][number]
export type Rule = Subscription['rules'][number]
export type ElementKind = 'topic' | 'subscription' | 'message'

export type Positions = Record<string, { x: number; y: number }>

/** What Save writes and Load reads. */
export const DesignFileSchema = z.object({
  format: z.literal('hyperbus-topology'),
  topology: TopologySchema,
  layout: z.record(z.string(), z.object({ x: z.number(), y: z.number() }))
})
export type DesignFile = z.infer<typeof DesignFileSchema>

export const emptyTopology = (): Topology => ({
  schemaVersion: 1,
  name: 'Untitled topology',
  topics: [],
  subscriptions: [],
  messages: []
})

export const serializeDesign = (topology: Topology, layout: Positions): string =>
  `${JSON.stringify({ format: 'hyperbus-topology', topology, layout } satisfies DesignFile, null, 2)}\n`

export function parseDesign(text: string): DesignFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new Error(`Not valid JSON: ${(err as Error).message}`, { cause: err })
  }
  const parsed = DesignFileSchema.safeParse(raw)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw new Error(`Not a topology file: ${first?.path.join('.') || 'root'}: ${first?.message ?? 'invalid'}`)
  }
  return parsed.data
}

/** Messages sent to a topic: what it publishes, plus subjects its subscribers' rules ask for. */
export function messagesOfTopic(t: Topology, topicId: string): Message[] {
  const ids = new Set(t.topics.find((x) => x.id === topicId)?.messageIds)
  const subjects = new Set(
    t.subscriptions
      .filter((s) => s.topicId === topicId)
      .flatMap((s) => s.rules.flatMap((r) => (r.type === 'correlation' && r.subject ? [r.subject] : [])))
  )
  return t.messages.filter((m) => ids.has(m.id) || subjects.has(m.name))
}

/** Whether a message with this subject can reach the subscription. SQL rules cannot be evaluated here. */
export function mayReceive(sub: Subscription, subject: string): boolean {
  return sub.rules.length === 0 || sub.rules.some((r) => r.type === 'sql' || !r.subject || r.subject === subject)
}

/** True when a subscriber that requires sessions can receive this message, so it must be sent with a session ID. */
export const needsSession = (t: Topology, message: Message): boolean =>
  t.topics.some(
    (topic) =>
      topic.messageIds.includes(message.id) &&
      t.subscriptions.some((s) => s.topicId === topic.id && s.requiresSession && mayReceive(s, message.name))
  )
