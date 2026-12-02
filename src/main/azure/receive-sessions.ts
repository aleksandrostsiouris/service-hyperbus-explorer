import { randomUUID } from 'node:crypto'
import type { ServiceBusReceivedMessage, ServiceBusReceiver } from '@azure/service-bus'
import Long from 'long'
import type { EntityRef, ReceiveMode, ReceiveSession, SettleOp, SettleResult } from '@shared/types'
import { logActivity } from '../activity'
import { appError } from './errors'
import { createReceiver, mapMessage } from './messages'
import { getClients } from './pool'

/**
 * A receive session holds peek-locked messages in the main process so the renderer can
 * settle them one by one. Locks are released (abandoned) if the session is released, expires
 * or the app quits, so a message is never silently lost.
 */
interface Session {
  receiver: ServiceBusReceiver
  held: Map<string, ServiceBusReceivedMessage>
  label: string
  timer: ReturnType<typeof setTimeout>
}

const sessions = new Map<string, Session>()
const MAX_LIFETIME_MS = 10 * 60 * 1000

const seqOf = (m: ServiceBusReceivedMessage): string => (m.sequenceNumber ?? Long.ZERO).toString()

export async function openReceive(
  connectionId: string,
  ref: EntityRef,
  sub: 'active' | 'deadletter' | 'deferred',
  mode: ReceiveMode,
  count: number,
  sequenceNumbers: string[] | undefined
): Promise<ReceiveSession> {
  if (sub === 'deferred' && (!sequenceNumbers || sequenceNumbers.length === 0)) {
    throw appError('invalid-request', 'Select the deferred messages to receive.', false)
  }
  if (sub === 'deferred' && mode === 'receiveAndDelete') {
    throw appError('unsupported', 'Deferred messages can only be received with a peek-lock.', false)
  }
  const { client } = getClients(connectionId)
  const receiver = createReceiver(client, ref, sub === 'deadletter', mode)
  const label = ref.kind === 'queue' ? ref.name : `${ref.topic}/${ref.name}`

  try {
    const received =
      sub === 'deferred'
        ? await receiver.receiveDeferredMessages((sequenceNumbers ?? []).map((s) => Long.fromString(s)))
        : await receiver.receiveMessages(count, { maxWaitTimeInMs: 3000 })

    if (mode === 'receiveAndDelete') {
      await receiver.close()
      logActivity('warn', 'settle', `Receive-and-delete on ${label} [${sub}]: ${received.length} message(s) removed`)
      return { sessionId: null, mode, messages: received.map(mapMessage) }
    }

    const sessionId = randomUUID()
    const timer = setTimeout(() => void releaseSession(sessionId, 'session time limit reached'), MAX_LIFETIME_MS)
    sessions.set(sessionId, { receiver, held: new Map(received.map((m) => [seqOf(m), m])), label, timer })
    logActivity('info', 'settle', `Locked ${received.length} message(s) from ${label} [${sub}] (peek-lock)`)
    return { sessionId, mode, messages: received.map(mapMessage) }
  } catch (err) {
    await receiver.close().catch(() => undefined)
    throw err
  }
}

function getSession(sessionId: string): Session {
  const s = sessions.get(sessionId)
  if (!s) throw appError('session-expired', 'This receive session ended. Locked messages were released back to the entity.', false)
  return s
}

const PAST: Record<SettleOp, string> = { complete: 'completed', abandon: 'abandoned', defer: 'deferred', deadletter: 'dead-lettered' }

export async function settleSession(
  sessionId: string,
  op: SettleOp,
  sequenceNumbers: string[],
  reason: string | undefined,
  description: string | undefined
): Promise<SettleResult> {
  const s = getSession(sessionId)
  const result: SettleResult = { processed: 0, failed: [] }
  for (const seq of sequenceNumbers) {
    const m = s.held.get(seq)
    if (!m) {
      result.failed.push({ sequenceNumber: seq, error: 'Not held by this session (lock lost or already settled).' })
      continue
    }
    try {
      if (op === 'complete') await s.receiver.completeMessage(m)
      else if (op === 'abandon') await s.receiver.abandonMessage(m)
      else if (op === 'defer') await s.receiver.deferMessage(m)
      else
        await s.receiver.deadLetterMessage(m, {
          deadLetterReason: reason ?? 'ManuallyDeadLettered',
          deadLetterErrorDescription: description ?? 'Dead-lettered from HyperBus Explorer'
        })
      s.held.delete(seq)
      result.processed++
      logActivity('info', 'settle', `#${seq} ${PAST[op]} on ${s.label}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 200) : 'failed'
      result.failed.push({ sequenceNumber: seq, error: msg })
      logActivity('warn', 'settle', `#${seq} ${op} failed: ${msg}`)
    }
  }
  if (s.held.size === 0) await releaseSession(sessionId, 'all messages settled')
  return result
}

export async function renewSession(sessionId: string): Promise<{ lockedUntil: string | null }> {
  const s = getSession(sessionId)
  let earliest: Date | null = null
  for (const m of s.held.values()) {
    const until = await s.receiver.renewMessageLock(m)
    if (!earliest || until < earliest) earliest = until
  }
  logActivity('info', 'settle', `Renewed ${s.held.size} lock(s) on ${s.label}`)
  return { lockedUntil: earliest ? earliest.toISOString() : null }
}

export async function releaseSession(sessionId: string, why = 'released'): Promise<void> {
  const s = sessions.get(sessionId)
  if (!s) return
  sessions.delete(sessionId)
  clearTimeout(s.timer)
  const left = s.held.size
  for (const m of s.held.values()) await s.receiver.abandonMessage(m).catch(() => undefined)
  await s.receiver.close().catch(() => undefined)
  if (left > 0) logActivity('info', 'settle', `Released ${left} lock(s) on ${s.label} (${why})`)
}

export async function releaseAllSessions(): Promise<void> {
  await Promise.allSettled([...sessions.keys()].map((id) => releaseSession(id, 'app closing')))
}
