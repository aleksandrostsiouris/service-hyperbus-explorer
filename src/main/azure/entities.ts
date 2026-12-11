import type { EntityCounts, EntityDto, EntityRef } from '@shared/types'
import { approximateCount } from './messages'
import { getClients } from './pool'

const counts = (active: number, deadletter: number, scheduled: number): EntityCounts => ({ active, deadletter, scheduled })

/** Names + approximate active counts from the emulator's raw feed (its list API is not SDK-compatible). */
export async function emulatorQueues(base: string): Promise<{ name: string }[]> {
  const res = await fetch(`${base}/$Resources/Queues`, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`Management endpoint returned ${res.status}`)
  const xml = await res.text()
  return xml
    .split('<entry')
    .slice(1)
    .map((entry) => ({
      name: /<title type="text">([^<]+)<\/title>/.exec(entry)?.[1] ?? ''
    }))
    .filter((q) => q.name)
}

export async function listEntities(connectionId: string): Promise<EntityDto[]> {
  const { admin, emulator, managementBase } = getClients(connectionId)
  const out: EntityDto[] = []

  // Queues
  if (emulator) {
    const queues = await Promise.all(
      (await emulatorQueues(managementBase)).map(async (q): Promise<EntityDto> => {
        const ref: EntityRef = { kind: 'queue', name: q.name }
        const [active, dlq] = await Promise.all([
          approximateCount(connectionId, ref, 'active'),
          approximateCount(connectionId, ref, 'deadletter')
        ])
        return { id: `q/${q.name}`, name: q.name, kind: 'queue', ref, counts: counts(active, dlq, 0), approximateCounts: true }
      })
    )
    out.push(...queues)
  } else {
    for await (const q of admin.listQueuesRuntimeProperties()) {
      out.push({
        id: `q/${q.name}`,
        name: q.name,
        kind: 'queue',
        ref: { kind: 'queue', name: q.name },
        counts: counts(q.activeMessageCount, q.deadLetterMessageCount, q.scheduledMessageCount)
      })
    }
  }

  // Topics and subscriptions
  for await (const t of admin.listTopics()) {
    const children: EntityDto[] = []
    try {
      // The emulator does not maintain runtime counts, so it always takes the approximate path below.
      if (emulator) throw new Error('emulator')
      for await (const s of admin.listSubscriptionsRuntimeProperties(t.name)) {
        children.push({
          id: `s/${t.name}/${s.subscriptionName}`,
          name: s.subscriptionName,
          kind: 'subscription',
          ref: { kind: 'subscription', topic: t.name, name: s.subscriptionName },
          counts: counts(s.activeMessageCount, s.deadLetterMessageCount, 0)
        })
      }
    } catch (err) {
      if (!emulator) throw err
      const names: string[] = []
      for await (const s of admin.listSubscriptions(t.name)) names.push(s.subscriptionName)
      children.push(
        ...(await Promise.all(
          names.map(async (name): Promise<EntityDto> => {
            const ref: EntityRef = { kind: 'subscription', topic: t.name, name }
            const [active, dlq] = await Promise.all([
              approximateCount(connectionId, ref, 'active'),
              approximateCount(connectionId, ref, 'deadletter')
            ])
            return { id: `s/${t.name}/${name}`, name, kind: 'subscription', ref, counts: counts(active, dlq, 0), approximateCounts: true }
          })
        ))
      )
    }
    out.push({ id: `t/${t.name}`, name: t.name, kind: 'topic', counts: counts(0, 0, 0), children })
  }
  return out
}
