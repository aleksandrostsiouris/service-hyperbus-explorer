import type { ReactNode } from 'react'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { COLUMN, NODE_HEIGHT, NODE_WIDTH, ROW } from './layout'

// A stand-in graph: one topic feeding two subscriptions, with queues stacked below.
const CARDS = [
  { column: 0, row: 0, name: 96 },
  { column: 1, row: 0, name: 64 },
  { column: 1, row: 1, name: 80 },
  { column: 0, row: 1, name: 104 },
  { column: 0, row: 2, name: 56 },
  { column: 0, row: 3, name: 76 }
]
const WIDTH = COLUMN + NODE_WIDTH
const HEIGHT = 3 * ROW + NODE_HEIGHT

/** Lines from the placeholder topic to its two subscriptions. */
const edge = (row: number): string => {
  const y = NODE_HEIGHT / 2
  const middle = (NODE_WIDTH + COLUMN) / 2
  return `M ${NODE_WIDTH} ${y} C ${middle} ${y}, ${middle} ${row * ROW + y}, ${COLUMN} ${row * ROW + y}`
}

export function GraphCanvasSkeleton(): ReactNode {
  return (
    <div aria-busy="true" aria-label="Loading topology" className="flex h-full items-center justify-center overflow-hidden">
      <div className="relative shrink-0" style={{ width: WIDTH, height: HEIGHT }}>
        <svg aria-hidden="true" className="absolute inset-0 animate-pulse" width={WIDTH} height={HEIGHT} fill="none">
          {[0, 1].map((row) => (
            <path key={row} d={edge(row)} stroke="var(--surface-line)" strokeWidth={1.5} />
          ))}
        </svg>
        {CARDS.map((c, i) => (
          <div
            key={i}
            className="squircle absolute flex items-center gap-2.5 rounded-xl border bg-[var(--surface)] px-3"
            style={{ left: c.column * COLUMN, top: c.row * ROW, width: NODE_WIDTH, height: NODE_HEIGHT }}
          >
            <Skeleton className="size-5 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-3" style={{ width: c.name }} />
              <Skeleton className="h-2.5 w-12" />
            </div>
            <Skeleton className="h-3 w-4" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Whole-view placeholder while the graph code itself is loading. */
export function GraphSkeleton(): ReactNode {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-[var(--surface-line)] px-5 py-3">
        <div className="text-xl font-semibold">Topology</div>
        <Skeleton className="mt-1 h-3 w-80" />
      </div>
      <div className="min-h-0 flex-1">
        <GraphCanvasSkeleton />
      </div>
    </div>
  )
}
