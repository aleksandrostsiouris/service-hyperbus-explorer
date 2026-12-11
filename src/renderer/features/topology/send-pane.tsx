import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { SendForm } from '@renderer/features/send/send-dialog'
import { useEntities } from '@renderer/hooks/use-data'
import { useUi } from '@renderer/stores/ui-store'

/** Send to any queue or topic while watching the graph. Stays open so arrivals can be followed. */
export function SendPane(): ReactNode {
  const setOpen = useUi((s) => s.setSendOpen)
  const draft = useUi((s) => s.sendDraft)
  const scope = useUi((s) => s.graphScope)
  const { data } = useEntities()
  const [picked, setPicked] = useState('')

  const targets = data ?? []
  // an explicit choice wins, then whatever the graph is narrowed to
  const entity = targets.find((e) => e.id === (picked || scope)) ?? targets[0]

  return (
    <aside aria-label="Send message" className="flex h-full animate-in flex-col duration-200 fade-in slide-in-from-right-4">
      <div className="flex items-center gap-2 border-b border-[var(--surface-line)] px-4 py-3">
        <div className="text-[15px] font-semibold">Send message</div>
        <div className="flex-1" />
        <button
          aria-label="Close send pane"
          onClick={() => setOpen(false)}
          className="squircle flex size-7 items-center justify-center rounded-lg hover:bg-[var(--glass-hover)]"
        >
          <X size={15} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-3">
        {entity ? (
          <>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold">To</span>
              <select
                value={entity.id}
                onChange={(e) => setPicked(e.target.value)}
                className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
              >
                {(['queue', 'topic'] as const).map((kind) => (
                  <optgroup key={kind} label={kind === 'queue' ? 'Queues' : 'Topics'}>
                    {targets
                      .filter((e) => e.kind === kind)
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <SendForm
              draft={draft}
              target={{ kind: entity.kind === 'topic' ? 'topic' : 'queue', name: entity.name }}
              entityId={entity.id}
              closeOnSent={false}
            />
          </>
        ) : (
          <div className="text-xs text-muted">No queues or topics to send to.</div>
        )}
      </div>
    </aside>
  )
}
