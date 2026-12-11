import '@xyflow/react/dist/style.css'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance
} from '@xyflow/react'
import { AlertCircle, Filter, Inbox, Layers, Radio, Send } from 'lucide-react'
import { Badge, Button, MessageBar } from '@renderer/components/ui/glass'
import { flattenEntities, useEntities } from '@renderer/hooks/use-data'
import { call } from '@renderer/lib/api'
import type { EntityDto } from '@renderer/lib/types'
import { cn } from '@renderer/lib/utils'
import { useUi } from '@renderer/stores/ui-store'
import { GraphCanvasSkeleton } from './graph-skeleton'
import { useArrivals } from './use-arrivals'
import { connectedTo, graphEdges, layout, NODE_HEIGHT, NODE_WIDTH } from './layout'

const KIND = {
  queue: { icon: Inbox, label: 'Queue' },
  topic: { icon: Radio, label: 'Topic' },
  subscription: { icon: Layers, label: 'Subscription' }
}

type EntityNode = Node<{ entity: EntityDto; filters: string[]; arrived: number }, 'entity'>

function EntityCard({ data: { entity, filters, arrived } }: NodeProps<EntityNode>): ReactNode {
  const { icon: Icon, label } = KIND[entity.kind]
  const dead = entity.counts.deadletter
  return (
    <div
      title={filters.length ? `Filter: ${filters.join(' · ')}` : entity.name}
      className={cn(
        'squircle relative flex items-center gap-2.5 rounded-xl border bg-[var(--surface)] px-3',
        entity.kind !== 'topic' && 'cursor-pointer hover:border-azure',
        dead > 0 && 'border-danger',
        arrived > 0 && '!border-azure bg-[var(--glass-select)]'
      )}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
    >
      <Handle type="target" position={Position.Left} className="!opacity-0" />
      {arrived > 0 && (
        <>
          <span aria-hidden="true" className="arrival-ring pointer-events-none absolute -inset-1 rounded-2xl border-2 border-azure" />
          <span role="status" className="absolute -top-2.5 right-3 rounded-full bg-azure px-2 text-[11px] font-semibold text-white">
            +{arrived} new
          </span>
        </>
      )}
      <Icon size={20} strokeWidth={1.4} className="shrink-0 text-azure" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-semibold">{entity.name}</div>
        <div className="flex items-center gap-1 text-[11px] text-muted">
          {label}
          {filters.length > 0 && <Filter size={10} aria-label="Filtered" />}
        </div>
      </div>
      {entity.kind !== 'topic' && (
        <div className="flex shrink-0 flex-col items-end gap-0.5 text-[11px] tabular-nums">
          <span className="text-muted">{entity.counts.active.toLocaleString()}</span>
          {dead > 0 && (
            <Badge tone="danger" title="Dead-letter messages">
              {dead}
            </Badge>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!opacity-0" />
    </div>
  )
}

const NODE_TYPES = { entity: EntityCard }
const FIT = { padding: 0.2, maxZoom: 1.1 }

/** How the namespace is wired: topics to subscriptions, and auto-forwarding between entities. */
export default function TopologyGraph(): ReactNode {
  const connectionId = useUi((s) => s.connectionId)
  const theme = useUi((s) => s.theme)
  const openEntity = useUi((s) => s.openEntity)
  const sendOpen = useUi((s) => s.sendOpen)
  const setSendOpen = useUi((s) => s.setSendOpen)
  const scope = useUi((s) => s.graphScope)
  const setScope = useUi((s) => s.setGraphScope)
  const entities = useEntities()
  const topology = useQuery({
    queryKey: ['topology', connectionId],
    enabled: !!connectionId,
    queryFn: () => call('entities:topology', { connectionId: connectionId as string })
  })

  const arrivals = useArrivals(entities.data)

  // keep the whole graph in view when the canvas changes size (send pane, console, window)
  const canvas = useRef<HTMLDivElement>(null)
  const flow = useRef<ReactFlowInstance<EntityNode, Edge> | null>(null)
  useEffect(() => {
    if (!canvas.current) return
    const observer = new ResizeObserver(() => void flow.current?.fitView(FIT))
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [])

  const graph = useMemo(() => {
    if (!entities.data || !topology.data) return null
    const all = flattenEntities(entities.data)
    const edges = graphEdges(entities.data, topology.data.links)
    const visible = scope ? connectedTo(scope, edges) : null
    const shown = visible ? all.filter((e) => visible.has(e.id)) : all
    const at = layout(
      shown.map((e) => e.id),
      edges
    )
    const nodes: EntityNode[] = shown.map((entity) => ({
      id: entity.id,
      type: 'entity',
      position: at.get(entity.id) ?? { x: 0, y: 0 },
      data: { entity, filters: topology.data.filters[entity.id] ?? [], arrived: arrivals.get(entity.id) ?? 0 }
    }))
    const flowEdges: Edge[] = edges
      .filter((e) => at.has(e.from) && at.has(e.to))
      .map((e) => {
        const fresh = e.kind === 'subscription' && arrivals.has(e.to)
        const color = e.kind === 'forward-deadletter' ? 'var(--danger)' : e.kind === 'forward' || fresh ? 'var(--azure)' : 'var(--fg-muted)'
        return {
          id: `${e.kind}:${e.from}>${e.to}`,
          source: e.from,
          target: e.to,
          label: e.kind === 'forward' ? 'forwards to' : e.kind === 'forward-deadletter' ? 'dead letters to' : undefined,
          style: { stroke: color, strokeWidth: fresh ? 3 : 1.5, ...(e.kind !== 'subscription' && { strokeDasharray: '6 4' }) },
          markerEnd: { type: MarkerType.ArrowClosed, color }
        }
      })
    return { nodes, edges: flowEdges }
  }, [entities.data, topology.data, scope, arrivals])

  const error = entities.error ?? topology.error

  return (
    <div className="flex h-full min-h-0 animate-in flex-col duration-150 fade-in">
      <div className="flex items-center gap-3 border-b border-[var(--surface-line)] px-5 py-3">
        <div>
          <div className="text-xl font-semibold">Topology</div>
          <div className="text-xs text-muted">Topics, subscriptions and auto-forwarding. Solid: subscription. Dashed: forwarding.</div>
        </div>
        <div className="flex-1" />
        <select
          aria-label="Show"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          className="h-8 rounded-lg border bg-background px-2 text-xs"
        >
          <option value="">Whole namespace</option>
          {entities.data
            ?.filter((e) => e.kind !== 'subscription')
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </select>
        <Button variant={sendOpen ? undefined : 'primary'} aria-pressed={sendOpen} onClick={() => setSendOpen(!sendOpen)}>
          <Send size={14} /> Send message
        </Button>
      </div>
      {error && (
        <MessageBar tone="error" icon={<AlertCircle size={15} />}>
          {error.message}
        </MessageBar>
      )}
      {topology.data?.partial && (
        <div className="px-5 py-1 text-xs text-muted">Some settings could not be read, so links or filters may be missing.</div>
      )}
      <div ref={canvas} className="min-h-0 flex-1">
        {graph ? (
          <ReactFlow
            key={scope}
            nodes={graph.nodes}
            edges={graph.edges}
            nodeTypes={NODE_TYPES}
            forceColorMode={theme}
            proOptions={{ hideAttribution: true }}
            fitView
            fitViewOptions={FIT}
            onInit={(instance) => {
              flow.current = instance
            }}
            minZoom={0.2}
            nodesDraggable={false}
            nodesConnectable={false}
            onlyRenderVisibleElements
            onNodeClick={(_, node) => node.data.entity.kind !== 'topic' && openEntity(node.id)}
          >
            <Background gap={20} />
            <Controls showInteractive={false} />
          </ReactFlow>
        ) : (
          !error && <GraphCanvasSkeleton />
        )}
      </div>
    </div>
  )
}
