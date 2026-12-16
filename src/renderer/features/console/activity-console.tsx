import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Eraser, TerminalSquare, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import type { ActivityLevel } from '@renderer/lib/types'
import { cn } from '@renderer/lib/utils'
import { useActivity } from '@renderer/stores/activity-store'
import { useOps } from '@renderer/stores/ops-store'

const LEVELS: { id: ActivityLevel; label: string; color: string }[] = [
  { id: 'info', label: 'Info', color: 'text-muted-foreground' },
  { id: 'success', label: 'Success', color: 'text-ok' },
  { id: 'warn', label: 'Warning', color: 'text-amber-600 dark:text-amber-400' },
  { id: 'error', label: 'Error', color: 'text-danger' }
]
const COLOR = Object.fromEntries(LEVELS.map((l) => [l.id, l.color])) as Record<ActivityLevel, string>

const clock = (iso: string): string => {
  const d = new Date(iso)
  return `${d.toTimeString().slice(0, 8)}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

/** Subscribes to main-process activity for the lifetime of the app. */
export function useActivityFeed(): void {
  useEffect(() => {
    void useActivity.getState().hydrate()
    const offActivity = window.api.onActivity((entry) => useActivity.getState().add(entry))
    const offProgress = window.api.onProgress((p) => useOps.getState().update(p))
    return () => {
      offActivity()
      offProgress()
    }
  }, [])
}

export function ActivityConsole(): ReactNode {
  const { entries, open, height, levels, setOpen, setHeight, clear, toggleLevel } = useActivity()
  const visible = useMemo(() => entries.filter((e) => levels[e.level]), [entries, levels])
  const parentRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const virt = useVirtualizer({ count: visible.length, getScrollElement: () => parentRef.current, estimateSize: () => 20, overscan: 20 })

  useEffect(() => {
    if (open && stick.current && visible.length > 0) virt.scrollToIndex(visible.length - 1, { align: 'end' })
  }, [visible.length, open, virt])

  if (!open) return null

  const startResize = (e: React.PointerEvent): void => {
    const startY = e.clientY
    const startH = height
    const move = (ev: PointerEvent): void => setHeight(startH + (startY - ev.clientY))
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <section
      className="flex shrink-0 animate-in flex-col border-t border-border bg-background duration-150 fade-in slide-in-from-bottom-2"
      style={{ height }}
      aria-label="Activity console"
    >
      <div onPointerDown={startResize} className="h-1 shrink-0 cursor-row-resize hover:bg-azure/40" />
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-2 text-xs pb-1">
        <TerminalSquare size={14} className="text-azure" />
        <span className="font-semibold">Activity</span>
        <span className="text-muted-foreground">
          {visible.length} of {entries.length}
        </span>
        <div className="mx-1 h-4 w-px bg-border" />
        {LEVELS.map((l) => (
          <button
            key={l.id}
            onClick={() => toggleLevel(l.id)}
            className={cn(
              'rounded-md px-2 py-0.5 transition-colors',
              levels[l.id] ? 'bg-accent text-foreground' : 'text-muted-foreground/60 line-through'
            )}
          >
            {l.label}
          </button>
        ))}
        <div className="flex-1" />
        <Button variant="ghost" size="xs" onClick={clear}>
          <Eraser /> Clear
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Close console" onClick={() => setOpen(false)}>
          <X />
        </Button>
      </div>
      <div
        ref={parentRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="min-h-0 flex-1 overflow-auto font-mono text-[11.5px] select-text"
      >
        {visible.length === 0 ? (
          <div className="p-3 text-muted-foreground">No activity yet. Operations against Service Bus appear here.</div>
        ) : (
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((v) => {
              const e = visible[v.index]
              if (!e) return null
              return (
                <div
                  key={e.id}
                  className="absolute left-0 flex w-full items-center gap-3 px-3 hover:bg-accent/60"
                  style={{ top: v.start, height: v.size }}
                >
                  <span className="shrink-0 text-muted-foreground">{clock(e.time)}</span>
                  <span className={cn('w-14 shrink-0 uppercase', COLOR[e.level])}>{e.level}</span>
                  <span className="w-20 shrink-0 text-muted-foreground">{e.category}</span>
                  <span className={cn('min-w-0 flex-1 truncate', e.level === 'error' && 'text-danger')} title={e.message}>
                    {e.message}
                  </span>
                  {e.durationMs !== undefined && <span className="shrink-0 text-muted-foreground tabular-nums">{e.durationMs} ms</span>}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
