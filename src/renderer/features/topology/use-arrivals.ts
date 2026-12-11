import { useEffect, useState } from 'react'
import { flattenEntities } from '@renderer/hooks/use-data'
import type { EntityDto } from '@renderer/lib/types'

const SHOW_MS = 5_000
const NONE: ReadonlyMap<string, number> = new Map()

const totals = (list: EntityDto[]): Map<string, number> =>
  new Map(flattenEntities(list).map((e) => [e.id, e.counts.active + e.counts.deadletter]))

/**
 * Entity id → messages that arrived since the previous poll, kept for a few seconds. Topics hold
 * no messages, so they report the largest increase among their subscriptions. A message consumed
 * between two polls never shows up in the counts.
 */
export function useArrivals(entities: EntityDto[] | undefined): ReadonlyMap<string, number> {
  const [previous, setPrevious] = useState(entities)
  const [arrivals, setArrivals] = useState(NONE)

  // adjust state while rendering when a new poll result comes in
  if (entities !== previous) {
    setPrevious(entities)
    if (entities && previous) {
      const before = totals(previous)
      const now = totals(entities)
      const grown = new Map<string, number>()
      for (const [id, total] of now) {
        const delta = total - (before.get(id) ?? total)
        if (delta > 0) grown.set(id, delta)
      }
      for (const topic of entities) {
        const most = Math.max(0, ...(topic.children ?? []).map((s) => grown.get(s.id) ?? 0))
        if (most > 0) grown.set(topic.id, most)
      }
      if (grown.size) setArrivals(new Map([...arrivals, ...grown]))
    }
  }

  useEffect(() => {
    if (!arrivals.size) return
    const timer = setTimeout(() => setArrivals(NONE), SHOW_MS)
    return () => clearTimeout(timer)
  }, [arrivals])

  return arrivals
}
