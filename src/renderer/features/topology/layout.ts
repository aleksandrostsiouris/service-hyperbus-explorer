import type { EntityDto } from '@renderer/lib/types'
import type { TopologyLink } from '@shared/types'

export const NODE_WIDTH = 220
export const NODE_HEIGHT = 64
export const COLUMN = NODE_WIDTH + 130
export const ROW = NODE_HEIGHT + 22

export interface GraphEdge {
  from: string
  to: string
  kind: 'subscription' | TopologyLink['kind']
}

/** Topic → subscription membership plus forwarding links. */
export function graphEdges(entities: EntityDto[], links: TopologyLink[]): GraphEdge[] {
  const subscriptions: GraphEdge[] = entities.flatMap((t) =>
    (t.children ?? []).map((s) => ({ from: t.id, to: s.id, kind: 'subscription' as const }))
  )
  return [...subscriptions, ...links]
}

/** Everything connected to `start`, in either direction. */
export function connectedTo(start: string, edges: GraphEdge[]): Set<string> {
  const seen = new Set([start])
  for (let grew = true; grew;) {
    grew = false
    for (const e of edges) {
      if (seen.has(e.from) === seen.has(e.to)) continue
      seen.add(e.from).add(e.to)
      grew = true
    }
  }
  return seen
}

/**
 * Left-to-right layers: an entity sits one column right of whatever feeds it. Wired groups come
 * first, unconnected entities are stacked below them.
 */
export function layout(ids: string[], edges: GraphEdge[]): Map<string, { x: number; y: number }> {
  const present = new Set(ids)
  const used = edges.filter((e) => present.has(e.from) && present.has(e.to))
  const depth = new Map(ids.map((id) => [id, 0]))
  // bounded relaxation, so a forwarding cycle cannot loop forever
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false
    for (const e of used) {
      const next = (depth.get(e.from) ?? 0) + 1
      if (next > (depth.get(e.to) ?? 0) && next < ids.length) {
        depth.set(e.to, next)
        changed = true
      }
    }
    if (!changed) break
  }

  const out = new Map<string, { x: number; y: number }>()
  const wired = (id: string): boolean => used.some((e) => e.from === id || e.to === id)
  const nextRow: number[] = []
  const place = (id: string, row: number): void => {
    if (out.has(id)) return
    const column = depth.get(id) ?? 0
    const at = Math.max(row, nextRow[column] ?? 0)
    out.set(id, { x: column * COLUMN, y: at * ROW })
    nextRow[column] = at + 1
    for (const e of used) if (e.from === id) place(e.to, at)
  }
  const roots = ids.filter((id) => (depth.get(id) ?? 0) === 0)
  for (const id of [...roots.filter(wired), ...roots.filter((id) => !wired(id)), ...ids]) place(id, 0)
  return out
}
