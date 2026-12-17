import type { Subscription, Topology } from './model'
import { durationSeconds } from './validate'

/** The emulator refuses longer lifetimes than this. */
const MAX_TTL = 'PT1H'

export interface EmulatorConfig {
  content: string
  /** what could not be carried over exactly */
  notes: string[]
}

function rule(sub: Subscription['rules'][number]): Record<string, unknown> {
  if (sub.type === 'sql') return { Name: sub.name, Properties: { FilterType: 'Sql', SqlFilter: { SqlExpression: sub.expression } } }
  return {
    Name: sub.name,
    Properties: {
      FilterType: 'Correlation',
      CorrelationFilter: {
        // the message name is its subject, which Service Bus calls the label
        ...(sub.subject ? { Label: sub.subject } : {}),
        ...(sub.properties && Object.keys(sub.properties).length ? { Properties: sub.properties } : {})
      }
    }
  }
}

/** A `Config.json` for the Service Bus emulator (docker compose), from the designed topology. */
export function toEmulatorConfig(t: Topology, namespace = 'sbemulatorns'): EmulatorConfig {
  const notes: string[] = []
  const ttl = (owner: string, value: string): string => {
    const seconds = durationSeconds(value)
    if (seconds !== null && seconds <= 3600) return value
    notes.push(`${owner}: time to live ${value} is capped to ${MAX_TTL} by the emulator`)
    return MAX_TTL
  }

  const topics = t.topics.map((topic) => {
    const topicTtl = ttl(`Publisher "${topic.name}"`, topic.defaultMessageTimeToLive)
    return {
      Name: topic.name,
      Properties: {
        DefaultMessageTimeToLive: topicTtl,
        DuplicateDetectionHistoryTimeWindow: 'PT20S',
        RequiresDuplicateDetection: topic.duplicateDetection
      },
      Subscriptions: t.subscriptions
        .filter((s) => s.topicId === topic.id)
        .map((s) => ({
          Name: s.name,
          Properties: {
            DeadLetteringOnMessageExpiration: s.deadLetterOnExpiry,
            DefaultMessageTimeToLive: topicTtl,
            LockDuration: s.lockDuration,
            MaxDeliveryCount: s.maxDeliveryCount,
            ForwardDeadLetteredMessagesTo: '',
            ForwardTo: '',
            RequiresSession: s.requiresSession
          },
          ...(s.rules.length ? { Rules: s.rules.map(rule) } : {})
        }))
    }
  })

  const config = { UserConfig: { Namespaces: [{ Name: namespace, Queues: [], Topics: topics }], Logging: { Type: 'File' } } }
  return { content: `${JSON.stringify(config, null, 2)}\n`, notes }
}
