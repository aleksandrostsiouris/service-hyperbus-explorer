import type { EntityPropertiesDto, EntityRef } from '@shared/types'
import { getClients } from './pool'

const row = (label: string, value: unknown): { label: string; value: string } => ({
  label,
  value: value === undefined || value === null || value === '' ? '—' : value instanceof Date ? value.toISOString() : String(value)
})

/** Entity settings for the properties dialog. Runtime counters are best-effort (the emulator lacks them). */
export async function getEntityProperties(connectionId: string, ref: EntityRef): Promise<EntityPropertiesDto> {
  const { admin } = getClients(connectionId)
  const rows: { label: string; value: string }[] = []
  const rules: { label: string; value: string }[] = []

  if (ref.kind === 'queue') {
    const q = await admin.getQueue(ref.name)
    rows.push(
      row('Lock duration', q.lockDuration),
      row('Max delivery count', q.maxDeliveryCount),
      row('Default message time to live', q.defaultMessageTimeToLive),
      row('Dead-lettering on expiration', q.deadLetteringOnMessageExpiration),
      row('Requires session', q.requiresSession),
      row('Requires duplicate detection', q.requiresDuplicateDetection),
      row('Duplicate detection window', q.duplicateDetectionHistoryTimeWindow),
      row('Max size (MB)', q.maxSizeInMegabytes),
      row('Partitioning', q.enablePartitioning),
      row('Batched operations', q.enableBatchedOperations),
      row('Auto-delete on idle', q.autoDeleteOnIdle),
      row('Forward to', q.forwardTo),
      row('Forward dead-lettered to', q.forwardDeadLetteredMessagesTo),
      row('Status', q.status)
    )
    try {
      const r = await admin.getQueueRuntimeProperties(ref.name)
      rows.push(
        row('Size (bytes)', r.sizeInBytes),
        row('Total messages', r.totalMessageCount),
        row('Created', r.createdAt),
        row('Last updated', r.modifiedAt),
        row('Last accessed', r.accessedAt)
      )
    } catch {
      /* runtime counters unavailable */
    }
  } else {
    const s = await admin.getSubscription(ref.topic, ref.name)
    rows.push(
      row('Lock duration', s.lockDuration),
      row('Max delivery count', s.maxDeliveryCount),
      row('Default message time to live', s.defaultMessageTimeToLive),
      row('Dead-lettering on expiration', s.deadLetteringOnMessageExpiration),
      row('Dead-lettering on filter errors', s.deadLetteringOnFilterEvaluationExceptions),
      row('Requires session', s.requiresSession),
      row('Batched operations', s.enableBatchedOperations),
      row('Auto-delete on idle', s.autoDeleteOnIdle),
      row('Forward to', s.forwardTo),
      row('Forward dead-lettered to', s.forwardDeadLetteredMessagesTo),
      row('Status', s.status)
    )
    try {
      const r = await admin.getSubscriptionRuntimeProperties(ref.topic, ref.name)
      rows.push(
        row('Total messages', r.totalMessageCount),
        row('Created', r.createdAt),
        row('Last updated', r.modifiedAt),
        row('Last accessed', r.accessedAt)
      )
    } catch {
      /* runtime counters unavailable */
    }
    try {
      for await (const rule of admin.listRules(ref.topic, ref.name)) {
        const f = rule.filter as { sqlExpression?: string; correlationId?: string } | undefined
        rules.push({
          label: rule.name,
          value: f?.sqlExpression ?? (f?.correlationId ? `CorrelationId = ${f.correlationId}` : 'Correlation filter')
        })
      }
    } catch {
      /* rules unavailable */
    }
  }
  return { rows, rules }
}
