import type { TopologyDto, TopologyLink } from '@shared/types'
import { emulatorQueues } from './entities'
import { getClients } from './pool'

interface Forwarding {
  forwardTo?: string
  forwardDeadLetteredMessagesTo?: string
}

/** Azure returns forwarding targets as full URLs (sb://ns/entity); the graph needs the entity name. */
export const targetName = (target: string): string => target.replace(/^[a-z]+:\/\/[^/]+\//i, '').replace(/\/$/, '')

/**
 * How entities are wired together: auto-forwarding and subscription filters.
 * Entities and their counts come from the entity list, so this reads settings only.
 */
export async function getTopology(connectionId: string): Promise<TopologyDto> {
  const { admin, emulator, managementBase } = getClients(connectionId)
  const queues: ({ name: string } & Forwarding)[] = []
  const subscriptions: ({ id: string } & Forwarding)[] = []
  const filters: Record<string, string[]> = {}
  const topics: string[] = []
  let partial = false

  if (emulator) {
    for (const { name } of await emulatorQueues(managementBase)) {
      try {
        queues.push({ ...(await admin.getQueue(name)), name })
      } catch {
        partial = true // the emulator does not serve every settings call
      }
    }
  } else {
    for await (const q of admin.listQueues()) queues.push(q)
  }

  for await (const t of admin.listTopics()) {
    topics.push(t.name)
    for await (const s of admin.listSubscriptions(t.name)) {
      const id = `s/${t.name}/${s.subscriptionName}`
      subscriptions.push({ id, forwardTo: s.forwardTo, forwardDeadLetteredMessagesTo: s.forwardDeadLetteredMessagesTo })
      try {
        const found: string[] = []
        for await (const rule of admin.listRules(t.name, s.subscriptionName)) {
          const f = rule.filter as { sqlExpression?: string; correlationId?: string } | undefined
          if (f?.sqlExpression === '1=1') continue // the default "everything" rule
          found.push(f?.sqlExpression ?? (f?.correlationId ? `CorrelationId = ${f.correlationId}` : rule.name))
        }
        if (found.length) filters[id] = found
      } catch {
        partial = true
      }
    }
  }

  const queueNames = new Set(queues.map((q) => q.name.toLowerCase()))
  const topicNames = new Set(topics.map((t) => t.toLowerCase()))
  const idOf = (target: string): string | null => {
    const name = targetName(target)
    if (topicNames.has(name.toLowerCase())) return `t/${topics.find((t) => t.toLowerCase() === name.toLowerCase())}`
    // emulator queues whose settings could not be read are still valid targets
    return queueNames.has(name.toLowerCase()) || emulator ? `q/${name}` : null
  }

  const links: TopologyLink[] = []
  const add = (from: string, entity: Forwarding): void => {
    for (const [target, kind] of [
      [entity.forwardTo, 'forward'],
      [entity.forwardDeadLetteredMessagesTo, 'forward-deadletter']
    ] as const) {
      const to = target ? idOf(target) : null
      if (to) links.push({ from, to, kind })
    }
  }
  for (const q of queues) add(`q/${q.name}`, q)
  for (const s of subscriptions) add(s.id, s)

  return { links, filters, partial }
}
