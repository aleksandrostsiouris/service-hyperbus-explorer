import type { ElementKind, Positions, Rule, Topology } from '@shared/topology/model'
import { useDesigner, type Selection } from '@renderer/stores/designer-store'

export const NODE_WIDTH = 220
export const NODE_HEIGHT = 60
const COLUMN = 360
const ROW = 88
const COLUMN_OF = { topic: 0, subscription: 1 }

const newId = (): string => crypto.randomUUID().slice(0, 8)

function freeName(taken: { name: string }[], base: string): string {
  const used = new Set(taken.map((x) => x.name.toLowerCase()))
  for (let i = 1; ; i++) if (!used.has(`${base}-${i}`.toLowerCase())) return `${base}-${i}`
}

/** Below the lowest node of the same column, so new nodes never stack on each other. */
function nextSlot(t: Topology, layout: Positions, kind: keyof typeof COLUMN_OF): { x: number; y: number } {
  const x = COLUMN_OF[kind] * COLUMN
  const items = kind === 'topic' ? t.topics : t.subscriptions
  const ys = items.map((i) => layout[i.id]?.y ?? -ROW)
  return { x, y: items.length ? Math.max(...ys) + ROW : 0 }
}

export function addElement(kind: ElementKind, options: { position?: { x: number; y: number }; topicId?: string } = {}): string {
  const id = newId()
  useDesigner.getState().change((t, layout) => {
    if (kind === 'message') {
      t.messages.push({
        id,
        name: freeName(t.messages, 'Message'),
        payloadSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
      })
      return
    }
    layout[id] = options.position ?? nextSlot(t, layout, kind)
    if (kind === 'topic')
      t.topics.push({
        id,
        name: freeName(t.topics, 'publisher'),
        defaultMessageTimeToLive: 'P14D',
        duplicateDetection: false,
        messageIds: []
      })
    else
      t.subscriptions.push({
        id,
        topicId: options.topicId ?? '',
        name: freeName(t.subscriptions, 'subscriber'),
        maxDeliveryCount: 10,
        lockDuration: 'PT1M',
        requiresSession: true,
        deadLetterOnExpiry: true,
        rules: []
      })
  })
  useDesigner.getState().select({ kind, id })
  return id
}

/** Subscriber names are unique per publisher, ignoring case like Service Bus does. */
export const nameTaken = (t: Topology, topicId: string, name: string, exceptId: string): boolean =>
  t.subscriptions.some((s) => s.topicId === topicId && s.id !== exceptId && s.name.trim().toLowerCase() === name.trim().toLowerCase())

/** The only connection is Publisher → Subscriber (topic → subscription underneath). */
export function canConnect(t: Topology, source: string, target: string): boolean {
  const sub = t.subscriptions.find((s) => s.id === target)
  return t.topics.some((x) => x.id === source) && !!sub && !nameTaken(t, source, sub.name, sub.id)
}

export function connect(source: string, target: string): void {
  const { topology, change } = useDesigner.getState()
  if (!canConnect(topology, source, target)) return
  change((t) => {
    const sub = t.subscriptions.find((s) => s.id === target)
    if (sub) sub.topicId = source
  })
}

export function remove(selection: Selection): void {
  if (!selection) return
  useDesigner.getState().change((t, layout) => {
    const { id } = selection
    delete layout[id]
    t.topics = t.topics.filter((x) => x.id !== id)
    t.subscriptions = t.subscriptions.filter((x) => x.id !== id)
    t.messages = t.messages.filter((x) => x.id !== id)
    for (const topic of t.topics) topic.messageIds = topic.messageIds.filter((m) => m !== id)
    // subscriptions of a deleted topic stay, unconnected, so their rules are not lost
    for (const s of t.subscriptions) if (s.topicId === id) s.topicId = ''
  })
  useDesigner.getState().select(null)
}

/** One correlation rule per subject that does not have one yet. */
export function addSubjectRules(subscriptionId: string, subjects: string[]): void {
  useDesigner.getState().change((t) => {
    const sub = t.subscriptions.find((s) => s.id === subscriptionId)
    if (!sub) return
    for (const subject of subjects) {
      if (sub.rules.some((r) => r.type === 'correlation' && r.subject === subject)) continue
      const base = subject.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 45) || 'rule'
      let name = base
      for (let i = 2; sub.rules.some((r) => r.name.toLowerCase() === name.toLowerCase()); i++) name = `${base}-${i}`
      sub.rules.push({ name, type: 'correlation', subject } satisfies Rule)
    }
  })
}

/** A message dropped on a publisher is published; on a subscriber it becomes an event rule. */
export function assignMessage(messageId: string, nodeId: string): boolean {
  const { topology, change } = useDesigner.getState()
  const message = topology.messages.find((m) => m.id === messageId)
  if (!message) return false
  if (topology.subscriptions.some((s) => s.id === nodeId)) {
    addSubjectRules(nodeId, [message.name])
    return true
  }
  if (!topology.topics.some((x) => x.id === nodeId)) return false
  change((t) => {
    const topic = t.topics.find((x) => x.id === nodeId)
    if (topic && !topic.messageIds.includes(messageId)) topic.messageIds.push(messageId)
  })
  return true
}

export function autoLayout(): void {
  useDesigner.getState().change((t, layout) => {
    const place = (id: string, column: number, row: number): void => {
      layout[id] = { x: column * COLUMN, y: row * ROW }
    }
    // subscriptions grouped by topic, each topic centred on its group
    let row = 0
    for (const topic of t.topics) {
      const subs = t.subscriptions.filter((s) => s.topicId === topic.id)
      subs.forEach((s, i) => place(s.id, 1, row + i))
      place(topic.id, 0, row + Math.max(0, subs.length - 1) / 2)
      row += Math.max(1, subs.length)
    }
    t.subscriptions.filter((s) => !t.topics.some((x) => x.id === s.topicId)).forEach((s, i) => place(s.id, 1, row + i))
  })
  useDesigner.getState().refit()
}
