import { schemaProblems } from './json-schema'
import { mayReceive, needsSession, type Topology } from './model'

export interface Issue {
  level: 'error' | 'warning'
  message: string
  /** element to select when the issue is clicked */
  targetId?: string
}

/** Azure limits, from the Service Bus quotas page. */
export const LIMITS = { subscriptions: 2000, sqlFilters: 2000, correlationFilters: 100_000, sqlLength: 1024 }

const TOPIC_NAME = /^[A-Za-z0-9]([A-Za-z0-9._\-/]{0,258}[A-Za-z0-9])?$/
const CHILD_NAME = /^[A-Za-z0-9]([A-Za-z0-9._-]{0,48}[A-Za-z0-9])?$/

const DURATION = /^P(?!$)(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?!$)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/

/** Seconds in an ISO 8601 duration, or null when it is not one. Months and years are approximate. */
export function durationSeconds(value: string): number | null {
  const m = DURATION.exec(value)
  if (!m) return null
  const unit = [31_536_000, 2_592_000, 604_800, 86_400, 3600, 60, 1]
  return unit.reduce((sum, u, i) => sum + Number(m[i + 1] ?? 0) * u, 0)
}

export function validate(t: Topology): Issue[] {
  const issues: Issue[] = []
  const error = (message: string, targetId?: string): void => {
    issues.push({ level: 'error', message, ...(targetId ? { targetId } : {}) })
  }
  const warning = (message: string, targetId?: string): void => {
    issues.push({ level: 'warning', message, ...(targetId ? { targetId } : {}) })
  }

  // Service Bus entity names are case-insensitive
  const names = (kind: string, items: { name: string; id?: string }[], pattern: RegExp | null, rule: string, owner?: string): void => {
    const seen = new Set<string>()
    for (const item of items) {
      const id = item.id ?? owner
      const name = item.name.trim()
      if (!name) {
        error(`${kind} has no name`, id)
        continue
      }
      if (seen.has(name.toLowerCase())) error(`Duplicate ${kind.toLowerCase()} name "${name}"`, id)
      seen.add(name.toLowerCase())
      if (pattern && !pattern.test(item.name)) error(`${kind} "${item.name}": ${rule}`, id)
    }
  }
  const childRule = 'use 1-50 letters, numbers, ".", "-" or "_", starting and ending with a letter or number'
  names('Publisher', t.topics, TOPIC_NAME, 'use 1-260 letters, numbers, ".", "-", "_" or "/", starting and ending with a letter or number')
  names('Message', t.messages, null, '')

  const topicIds = new Set(t.topics.map((x) => x.id))
  for (const sub of t.subscriptions) {
    if (!topicIds.has(sub.topicId)) error(`Subscriber "${sub.name}" is not connected to a publisher`, sub.id)
  }

  for (const topic of t.topics) {
    const subs = t.subscriptions.filter((s) => s.topicId === topic.id)
    names('Subscriber', subs, CHILD_NAME, childRule)
    const ttl = durationSeconds(topic.defaultMessageTimeToLive)
    if (ttl === null || ttl <= 0) error(`Publisher "${topic.name}": time to live must be an ISO 8601 duration, for example P14D`, topic.id)
    const rules = subs.flatMap((s) => s.rules)
    if (subs.length > LIMITS.subscriptions) error(`Publisher "${topic.name}" has more than 2,000 subscribers`, topic.id)
    if (rules.filter((r) => r.type === 'sql').length > LIMITS.sqlFilters)
      error(`Publisher "${topic.name}" has more than 2,000 SQL filters`, topic.id)
    if (rules.filter((r) => r.type === 'correlation').length > LIMITS.correlationFilters)
      error(`Publisher "${topic.name}" has more than 100,000 correlation filters`, topic.id)
  }

  for (const sub of t.subscriptions) {
    // orphans have no topic to scope their name, so check the name alone
    if (!topicIds.has(sub.topicId)) names('Subscriber', [sub], CHILD_NAME, childRule)
    const lock = durationSeconds(sub.lockDuration)
    if (lock === null || lock <= 0 || lock > 300) error(`Subscriber "${sub.name}": lock duration must be between PT1S and PT5M`, sub.id)
    if (!Number.isInteger(sub.maxDeliveryCount) || sub.maxDeliveryCount < 1)
      error(`Subscriber "${sub.name}": max delivery count must be a whole number of at least 1`, sub.id)
    names('Event rule', sub.rules, CHILD_NAME, childRule, sub.id)
    for (const rule of sub.rules) {
      if (rule.type === 'sql') {
        if (!rule.expression.trim()) error(`Event rule "${rule.name}" on "${sub.name}" is empty`, sub.id)
        if (rule.expression.length > LIMITS.sqlLength)
          error(`Event rule "${rule.name}" on "${sub.name}": SQL expression is over 1,024 characters`, sub.id)
      } else {
        const keys = Object.keys(rule.properties ?? {})
        if (!rule.subject && keys.length === 0) error(`Event rule "${rule.name}" on "${sub.name}" is empty`, sub.id)
        if (keys.some((k) => !k.trim())) error(`Event rule "${rule.name}" on "${sub.name}" has a property with no name`, sub.id)
      }
    }
    if (sub.rules.length === 0) warning(`Subscriber "${sub.name}" has no rules, so it receives everything`, sub.id)
  }

  for (const message of t.messages) {
    const problem = schemaProblems(message.payloadSchema)[0]
    if (problem) error(`Message "${message.name}": invalid JSON Schema (${problem})`, message.id)
    if (!message.sessionIdField && needsSession(t, message))
      error(`Message "${message.name}" reaches a subscriber that requires sessions, so it needs a session ID`, message.id)
    const properties = message.payloadSchema['properties']
    if (message.sessionIdField && typeof properties === 'object' && properties && !(message.sessionIdField in properties))
      warning(`Message "${message.name}": session ID field "${message.sessionIdField}" is not in the payload schema`, message.id)
  }

  for (const topic of t.topics) {
    const sent = new Set(topic.messageIds)
    const sentNames = new Set(t.messages.filter((m) => sent.has(m.id)).map((m) => m.name))
    const subs = t.subscriptions.filter((s) => s.topicId === topic.id)
    for (const sub of subs) {
      for (const rule of sub.rules) {
        if (rule.type === 'correlation' && rule.subject && !sentNames.has(rule.subject))
          warning(`Event rule "${rule.name}" on "${sub.name}": "${topic.name}" does not publish "${rule.subject}"`, sub.id)
      }
    }
    for (const name of sentNames) {
      if (!subs.some((s) => mayReceive(s, name)))
        warning(`"${name}" published by "${topic.name}" is not received by any subscriber`, topic.id)
    }
  }
  return issues
}
