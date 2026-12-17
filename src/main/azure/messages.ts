import { type ServiceBusClient, type ServiceBusMessage, type ServiceBusReceivedMessage, type ServiceBusReceiver } from '@azure/service-bus'
import Long from 'long'
import type { EntityRef, MessageDto, PeekPage, SendMessageInput, SettleResult, SubQueue } from '@shared/types'
import { logActivity } from '../activity'
import type { OperationProgress } from '@shared/types'
import { mapBody } from './body'
import { withPeekReceiver } from './receiver-cache'
import { appError } from './errors'
import { getClients } from './pool'

const DLQ_PROPS = ['DeadLetterReason', 'DeadLetterErrorDescription']
const MAX_PEEK_ROUNDS = 12

export function createReceiver(
  client: ServiceBusClient,
  ref: EntityRef,
  deadLetter: boolean,
  receiveMode: 'peekLock' | 'receiveAndDelete' = 'peekLock'
): ServiceBusReceiver {
  const opts = { receiveMode, ...(deadLetter ? { subQueueType: 'deadLetter' as const } : {}) }
  return ref.kind === 'queue' ? client.createReceiver(ref.name, opts) : client.createReceiver(ref.topic, ref.name, opts)
}

export function mapMessage(m: ServiceBusReceivedMessage): MessageDto {
  const { body, bodyKind, size } = mapBody(m.body)
  const props: Record<string, string> = {}
  for (const [k, v] of Object.entries(m.applicationProperties ?? {})) {
    if (!DLQ_PROPS.includes(k)) props[k] = String(v)
  }
  return {
    sequenceNumber: (m.sequenceNumber ?? Long.ZERO).toString(),
    messageId: m.messageId === undefined ? '' : String(m.messageId),
    subject: m.subject ?? '',
    enqueuedTime: (m.enqueuedTimeUtc ?? new Date(0)).toISOString(),
    deliveryCount: m.deliveryCount ?? 0,
    sizeBytes: size,
    contentType: m.contentType ?? '',
    body,
    bodyKind,
    correlationId: m.correlationId === undefined ? '' : String(m.correlationId),
    state: m.state ?? 'active',
    properties: props,
    ...(m.deadLetterReason ? { deadLetterReason: m.deadLetterReason } : {}),
    ...(m.deadLetterErrorDescription ? { deadLetterDescription: m.deadLetterErrorDescription } : {}),
    ...(m.scheduledEnqueueTimeUtc ? { scheduledEnqueueTime: m.scheduledEnqueueTimeUtc.toISOString() } : {}),
    ...(m.lockedUntilUtc ? { lockedUntil: m.lockedUntilUtc.toISOString() } : {})
  }
}

function matchesSub(state: string | undefined, sub: SubQueue): boolean {
  if (sub === 'deadletter') return true
  return (state ?? 'active') === sub
}

/** Page through a sub-queue by sequence number. Deferred/scheduled are filtered from the main peek. */
export async function peekPage(
  connectionId: string,
  ref: EntityRef,
  sub: SubQueue,
  fromSequenceNumber: string | undefined,
  count: number
): Promise<PeekPage> {
  const { client } = getClients(connectionId)
  const dl = sub === 'deadletter'
  const entityKey = `${ref.kind === 'queue' ? ref.name : `${ref.topic}/${ref.name}`}|${dl ? 'dlq' : 'main'}`
  return withPeekReceiver(
    connectionId,
    entityKey,
    () => createReceiver(client, ref, dl),
    async (receiver) => {
      const out: MessageDto[] = []
      // Always pass an explicit start: the emulator keeps a shared server-side peek cursor otherwise.
      let cursor: string | undefined = fromSequenceNumber ?? '0'
      let exhausted = false
      for (let round = 0; round < MAX_PEEK_ROUNDS && out.length < count; round++) {
        const batch = await receiver.peekMessages(count, { fromSequenceNumber: Long.fromString(cursor ?? '0') })
        if (batch.length === 0) {
          exhausted = true
          break
        }
        let full = false
        for (const m of batch) {
          if (!matchesSub(m.state, sub)) {
            cursor = (m.sequenceNumber ?? Long.ZERO).add(1).toString()
            continue
          }
          if (out.length >= count) {
            full = true
            break
          }
          out.push(mapMessage(m))
          // advance only past what we actually returned, so nothing is skipped between pages
          cursor = (m.sequenceNumber ?? Long.ZERO).add(1).toString()
        }
        if (full) break
        if (batch.length < count) {
          exhausted = true
          break
        }
      }
      return { messages: out, nextSequenceNumber: exhausted ? null : (cursor ?? null) }
    }
  )
}

/** Approximate count via a bounded peek, used where runtime counts are unavailable (emulator). */
export async function approximateCount(connectionId: string, ref: EntityRef, sub: SubQueue, cap = 250): Promise<number> {
  const page = await peekPage(connectionId, ref, sub, undefined, cap)
  return page.messages.length
}

export async function sendMessages(
  connectionId: string,
  target: { kind: 'queue' | 'topic'; name: string },
  input: SendMessageInput,
  copies: number,
  scheduledEnqueueTimeUtc?: string
): Promise<number> {
  const { client } = getClients(connectionId)
  const sender = client.createSender(target.name)
  try {
    const make = (i: number): ServiceBusMessage => ({
      body: input.body,
      ...(input.contentType ? { contentType: input.contentType } : {}),
      ...(input.subject ? { subject: input.subject } : {}),
      ...(input.messageId ? { messageId: copies > 1 ? `${input.messageId}-${i + 1}` : input.messageId } : {}),
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.properties && Object.keys(input.properties).length ? { applicationProperties: input.properties } : {})
    })
    const all = Array.from({ length: copies }, (_, i) => make(i))
    if (scheduledEnqueueTimeUtc) {
      await sender.scheduleMessages(all, new Date(scheduledEnqueueTimeUtc))
    } else {
      for (let i = 0; i < all.length; i += 100) await sender.sendMessages(all.slice(i, i + 100))
    }
    return all.length
  } finally {
    await sender.close()
  }
}

/**
 * Resubmit (DLQ → original entity) or delete messages.
 * Safe by design: each message is completed only after the clone was sent; non-targeted
 * messages are held then abandoned, never lost. Locks are held for the duration.
 */
export async function settleMessages(
  connectionId: string,
  ref: EntityRef,
  sub: 'active' | 'deadletter',
  op: 'resubmit' | 'delete',
  sequenceNumbers: string[] | undefined,
  all: boolean | undefined,
  control?: { signal: AbortSignal; onProgress: (p: Omit<OperationProgress, 'operationId'>) => void; total: number | null }
): Promise<SettleResult> {
  if (op === 'resubmit' && sub !== 'deadletter') throw appError('unsupported', 'Only dead-letter messages can be resubmitted.', false)
  if (!all && (!sequenceNumbers || sequenceNumbers.length === 0)) throw appError('invalid-request', 'No messages selected.', false)

  const { client } = getClients(connectionId)
  const receiver = createReceiver(client, ref, sub === 'deadletter')
  const targetName = ref.kind === 'queue' ? ref.name : ref.topic
  const sender = op === 'resubmit' ? client.createSender(targetName) : null
  const wanted = all ? null : new Set(sequenceNumbers)
  const held: ServiceBusReceivedMessage[] = []
  const result: SettleResult = { processed: 0, failed: [] }

  try {
    let remaining = wanted ? wanted.size : Infinity
    for (let round = 0; round < 500 && remaining > 0 && !control?.signal.aborted; round++) {
      const batch = await receiver.receiveMessages(100, { maxWaitTimeInMs: 2000 })
      if (batch.length === 0) break
      for (const m of batch) {
        if (control?.signal.aborted) {
          held.push(m)
          continue
        }
        const seq = (m.sequenceNumber ?? Long.ZERO).toString()
        if (wanted && !wanted.has(seq)) {
          held.push(m)
          continue
        }
        try {
          if (sender) {
            const props: Record<string, string | number | boolean | Date | null> = {}
            for (const [k, v] of Object.entries(m.applicationProperties ?? {})) {
              if (!DLQ_PROPS.includes(k)) props[k] = v as string | number | boolean | Date | null
            }
            await sender.sendMessages({
              body: m.body,
              ...(m.contentType ? { contentType: m.contentType } : {}),
              ...(m.subject ? { subject: m.subject } : {}),
              ...(m.messageId !== undefined ? { messageId: m.messageId } : {}),
              ...(m.correlationId !== undefined ? { correlationId: m.correlationId } : {}),
              applicationProperties: props
            })
          }
          await receiver.completeMessage(m)
          result.processed++
          logActivity('info', 'settle', `#${seq} ${op === 'resubmit' ? 'resubmitted and completed' : 'deleted'}`)
        } catch (err) {
          const reason = err instanceof Error ? err.message.slice(0, 200) : 'failed'
          result.failed.push({ sequenceNumber: seq, error: reason })
          logActivity('warn', 'settle', `#${seq} ${op} failed and was abandoned: ${reason}`)
          await receiver.abandonMessage(m).catch(() => undefined)
        }
        if (wanted) remaining--
        control?.onProgress({
          processed: result.processed,
          failed: result.failed.length,
          total: control.total,
          finished: false,
          cancelled: false
        })
      }
    }
  } finally {
    for (const m of held) await receiver.abandonMessage(m).catch(() => undefined)
    await sender?.close()
    await receiver.close()
  }
  control?.onProgress({
    processed: result.processed,
    failed: result.failed.length,
    total: control.total,
    finished: true,
    cancelled: control.signal.aborted
  })
  return result
}
