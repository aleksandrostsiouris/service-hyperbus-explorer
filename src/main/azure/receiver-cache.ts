import type { ServiceBusReceiver } from '@azure/service-bus'

/**
 * Peek receivers are kept open for a short idle period and reused. Opening a receiver costs
 * link attach + token negotiation and closing it costs a detach, so paying that on every peek
 * (three sequential round trips on a real namespace) made dead-letter views feel slow.
 *
 * Peeks are stateless here (every call passes an explicit fromSequenceNumber), so sharing a
 * receiver between calls is safe. Settling and receiving use their own receivers.
 */
interface Entry {
  receiver: ServiceBusReceiver
  timer: ReturnType<typeof setTimeout>
  inflight: number
}

const IDLE_MS = 30_000
const entries = new Map<string, Entry>()

/** Errors that a fresh receiver cannot fix. */
const FATAL = new Set(['MessagingEntityNotFound', 'MessagingEntityNotFoundError', 'UnauthorizedAccess', 'UnauthorizedError'])

function schedule(key: string, entry: Entry): void {
  clearTimeout(entry.timer)
  entry.timer = setTimeout(() => {
    if (entry.inflight > 0)
      schedule(key, entry) // never close under a running peek
    else evict(key)
  }, IDLE_MS)
}

function evict(key: string): void {
  const entry = entries.get(key)
  if (!entry) return
  entries.delete(key)
  clearTimeout(entry.timer)
  void entry.receiver.close().catch(() => undefined)
}

export function evictConnectionReceivers(connectionId: string): void {
  for (const key of [...entries.keys()]) if (key.startsWith(`${connectionId}|`)) evict(key)
}

export function evictAllReceivers(): void {
  for (const key of [...entries.keys()]) evict(key)
}

/** Run `fn` with a cached receiver for this entity/sub-queue, creating it on first use. */
export async function withPeekReceiver<T>(
  connectionId: string,
  entityKey: string,
  create: () => ServiceBusReceiver,
  fn: (receiver: ServiceBusReceiver) => Promise<T>
): Promise<T> {
  const key = `${connectionId}|${entityKey}`

  const attempt = async (): Promise<T> => {
    let entry = entries.get(key)
    if (!entry) {
      entry = { receiver: create(), timer: setTimeout(() => undefined, 0), inflight: 0 }
      entries.set(key, entry)
    }
    schedule(key, entry)
    entry.inflight++
    try {
      return await fn(entry.receiver)
    } finally {
      entry.inflight--
    }
  }

  try {
    return await attempt()
  } catch (err) {
    // A stale link (idle timeout, network blip) fails once; retry on a fresh receiver.
    evict(key)
    const e = err as { code?: string; name?: string }
    if (FATAL.has(e.code ?? '') || FATAL.has(e.name ?? '')) throw err
    return attempt()
  }
}
