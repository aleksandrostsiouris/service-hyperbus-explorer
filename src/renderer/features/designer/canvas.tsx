import '@xyflow/react/dist/style.css'
import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps
} from '@xyflow/react'
import { AlertCircle, Inbox, Send } from 'lucide-react'
import { mayReceive, type ElementKind } from '@shared/topology/model'
import type { Issue } from '@shared/topology/validate'
import { cn } from '@renderer/lib/utils'
import { useDesigner } from '@renderer/stores/designer-store'
import { useUi } from '@renderer/stores/ui-store'
import { addElement, assignMessage, canConnect, connect, NODE_HEIGHT, NODE_WIDTH } from './actions'

export const DRAG_TYPE = 'application/x-hyperbus-designer'
export type DragPayload = { add: ElementKind } | { messageId: string }

const KIND = {
  topic: { icon: Send, label: 'Publisher', color: 'text-blue-500', tint: 'bg-blue-500/10', dot: '!bg-blue-500' },
  subscription: { icon: Inbox, label: 'Subscriber', color: 'text-emerald-500', tint: 'bg-emerald-500/10', dot: '!bg-emerald-500' }
}

type DesignNode = Node<{ kind: keyof typeof KIND; name: string; detail: string; problem: Issue | undefined }, 'design'>

function Card({ data: { kind, name, detail, problem }, selected }: NodeProps<DesignNode>): ReactNode {
  const { icon: Icon, label, color, tint, dot } = KIND[kind]
  return (
    <div
      title={problem?.message ?? name}
      className={cn(
        'squircle rounded-xl border bg-[var(--surface)]',
        problem?.level === 'error' && 'border-danger',
        selected && '!border-azure ring-1 ring-azure'
      )}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
    >
      <div className={cn('squircle flex h-full items-center gap-2.5 rounded-[inherit] px-3', tint)}>
        {kind === 'subscription' && <Handle type="target" position={Position.Left} className={cn('!size-2.5', dot)} />}
        <Icon size={19} strokeWidth={1.4} className={cn('shrink-0', color)} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{name || <span className="text-muted">unnamed</span>}</div>
          <div className="truncate text-[11px] text-muted">{detail || label}</div>
        </div>
        {problem && <AlertCircle size={14} className={problem.level === 'error' ? 'text-danger' : 'text-muted'} />}
        {kind === 'topic' && <Handle type="source" position={Position.Right} className={cn('!size-2.5', dot)} />}
      </div>
    </div>
  )
}

const NODE_TYPES = { design: Card }

function Flow({ issues }: { issues: Issue[] }): ReactNode {
  const theme = useUi((s) => s.theme)
  const topology = useDesigner((s) => s.topology)
  const layout = useDesigner((s) => s.layout)
  const selection = useDesigner((s) => s.selection)
  const { screenToFlowPosition } = useReactFlow()
  const [dragging, setDragging] = useState(false)
  // only frame a design that already has nodes; otherwise the first dropped node would jump to the centre
  const [fitOnMount] = useState(() => Object.keys(useDesigner.getState().layout).length > 0)

  const nodes = useMemo<DesignNode[]>(() => {
    const node = (id: string, kind: keyof typeof KIND, name: string, detail: string): DesignNode => {
      const own = issues.filter((i) => i.targetId === id)
      return {
        id,
        type: 'design',
        position: layout[id] ?? { x: 0, y: 0 },
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        selected: selection?.id === id,
        ariaLabel: `${KIND[kind].label} ${name}`,
        data: { kind, name, detail, problem: own.find((i) => i.level === 'error') ?? own[0] }
      }
    }
    return [
      ...topology.topics.map((t) =>
        node(
          t.id,
          'topic',
          t.name,
          t.messageIds.length ? `may publish ${t.messageIds.length} event${t.messageIds.length > 1 ? 's' : ''}` : 'may publish no events'
        )
      ),
      ...topology.subscriptions.map((s) => {
        const consumed = topology.messages.filter((m) => mayReceive(s, m.name)).length
        return node(
          s.id,
          'subscription',
          s.name,
          consumed ? `may receive ${consumed} event${consumed > 1 ? 's' : ''}` : 'may receive no events'
        )
      })
    ]
  }, [topology, layout, selection, issues])

  const edges = useMemo<Edge[]>(
    () =>
      topology.subscriptions
        .filter((s) => s.topicId)
        .map((s) => {
          const selected = selection?.id === s.id
          const color = selected ? 'var(--azure)' : 'var(--fg-muted)'
          return {
            id: `sub:${s.id}`,
            source: s.topicId,
            target: s.id,
            selected,
            style: { stroke: color, strokeWidth: selected ? 2.5 : 1.5 },
            markerEnd: { type: MarkerType.ArrowClosed, color }
          }
        }),
    [topology, selection]
  )

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDragging(false)
    const raw = e.dataTransfer.getData(DRAG_TYPE)
    if (!raw) return
    const payload = JSON.parse(raw) as DragPayload
    const at = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    const under = nodes.find(
      (n) => at.x >= n.position.x && at.x <= n.position.x + NODE_WIDTH && at.y >= n.position.y && at.y <= n.position.y + NODE_HEIGHT
    )
    if ('messageId' in payload) {
      if (under) assignMessage(payload.messageId, under.id)
      return
    }
    const position = { x: at.x - NODE_WIDTH / 2, y: at.y - NODE_HEIGHT / 2 }
    if (payload.add === 'message') {
      const id = addElement('message')
      if (under) assignMessage(id, under.id)
      return
    }
    // a subscription dropped on a topic joins it
    const topic = payload.add === 'subscription' && under?.data.kind === 'topic' ? under.id : undefined
    addElement(payload.add, topic ? { topicId: topic } : { position })
  }

  return (
    <div
      className={cn('h-full', dragging && 'bg-[var(--glass-select)]')}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <ReactFlow
        className="!bg-[var(--bg)]"
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        forceColorMode={theme}
        proOptions={{ hideAttribution: true }}
        minZoom={0.2}
        fitView={fitOnMount}
        defaultViewport={{ x: 40, y: 40, zoom: 1 }}
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        // deleting goes through the model (see designer-view), not React Flow
        deleteKeyCode={null}
        isValidConnection={(c) => canConnect(topology, c.source, c.target)}
        onConnect={(c) => connect(c.source, c.target)}
        onNodeDragStart={() => useDesigner.getState().checkpoint()}
        onNodesChange={(changes) => {
          const { move, select } = useDesigner.getState()
          for (const c of changes) {
            if (c.type === 'position' && c.position) move(c.id, c.position)
            if (c.type === 'select' && c.selected) {
              const kind = nodes.find((n) => n.id === c.id)?.data.kind
              if (kind) select({ kind, id: c.id })
            }
          }
        }}
        onEdgeClick={(_, edge) => useDesigner.getState().select({ kind: 'subscription', id: edge.target })}
        onPaneClick={() => useDesigner.getState().select(null)}
      >
        <Background gap={20} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}

export function Canvas({ issues }: { issues: Issue[] }): ReactNode {
  const epoch = useDesigner((s) => s.epoch)
  return (
    <ReactFlowProvider key={epoch}>
      <Flow issues={issues} />
    </ReactFlowProvider>
  )
}
