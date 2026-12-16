import type { ReactNode } from 'react'
import { Inbox, Mail, Plus, Send } from 'lucide-react'
import type { ElementKind } from '@shared/topology/model'
import { cn } from '@renderer/lib/utils'
import { useDesigner } from '@renderer/stores/designer-store'
import { addElement } from './actions'
import { DRAG_TYPE, type DragPayload } from './canvas'

const ITEMS: { kind: ElementKind; label: string; icon: typeof Mail; color: string }[] = [
  { kind: 'topic', label: 'Publisher', icon: Send, color: 'bg-blue-500/10 text-blue-500' },
  { kind: 'subscription', label: 'Subscriber', icon: Inbox, color: 'bg-emerald-500/10 text-emerald-500' },
  { kind: 'message', label: 'Message', icon: Mail, color: 'bg-amber-400/10 text-amber-400' }
]

const drag =
  (payload: DragPayload) =>
  (e: React.DragEvent): void => {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload))
    e.dataTransfer.effectAllowed = 'copy'
  }

export function Palette(): ReactNode {
  const messages = useDesigner((s) => s.topology.messages)
  const selection = useDesigner((s) => s.selection)
  const topicId = selection?.kind === 'topic' ? selection.id : undefined

  return (
    <aside
      aria-label="Palette"
      className="flex w-52 shrink-0 flex-col overflow-y-auto border-r border-[var(--surface-line)] bg-[var(--bg)] p-3"
    >
      <div className="mb-2 text-xs font-semibold">Add</div>
      <div className="space-y-1.5">
        {ITEMS.map(({ kind, label, icon: Icon, color }) => (
          <button
            key={kind}
            draggable
            onDragStart={drag({ add: kind })}
            onClick={() => addElement(kind, kind === 'subscription' && topicId ? { topicId } : {})}
            title={`Drag onto the canvas, or click to add a ${label.toLowerCase()}`}
            className="squircle flex w-full cursor-grab items-center gap-2 rounded-lg border bg-[var(--surface)] px-3 py-2 text-left text-xs hover:border-azure active:cursor-grabbing"
          >
            <span className={cn('squircle flex size-6 items-center justify-center rounded-md', color)}>
              <Icon size={14} strokeWidth={1.6} />
            </span>
            {label}
            <Plus size={13} className="ml-auto text-muted" />
          </button>
        ))}
      </div>
      <div className="mt-4 mb-1 text-xs font-semibold">Messages</div>
      {messages.length === 0 && <div className="text-[11px] text-muted">None yet. Add a message to give it a schema.</div>}
      {messages.map((m) => (
        <button
          key={m.id}
          draggable
          onDragStart={drag({ messageId: m.id })}
          onClick={() => useDesigner.getState().select({ kind: 'message', id: m.id })}
          title="Drag onto a publisher to publish it, or onto a subscriber to add an event rule"
          className={cn(
            'squircle flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--glass-hover)]',
            selection?.kind === 'message' && selection.id === m.id && 'bg-[var(--glass-select)] font-semibold'
          )}
        >
          <span className="squircle flex size-5 shrink-0 items-center justify-center rounded-md bg-amber-400/10 text-amber-400">
            <Mail size={12} />
          </span>
          <span className="truncate">{m.name || 'unnamed'}</span>
        </button>
      ))}
    </aside>
  )
}
