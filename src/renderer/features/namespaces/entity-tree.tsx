import { useMemo, useState, type ReactNode } from 'react'
import { useIsFetching, useIsMutating } from '@tanstack/react-query'
import { ChevronRight, Inbox, Layers, Radio, Search, Workflow } from 'lucide-react'
import { Badge } from '@renderer/components/ui/glass'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Spinner } from '@renderer/components/ui/spinner'
import { useConnections, useEntities, usePrefetchMessages } from '@renderer/hooks/use-data'
import type { EntityDto } from '@renderer/lib/types'
import { cn } from '@renderer/lib/utils'
import { useUi } from '@renderer/stores/ui-store'

const KIND_ICON = { queue: Inbox, topic: Radio, subscription: Layers }

function matches(e: EntityDto, q: string): boolean {
  return e.name.toLowerCase().includes(q) || (e.children?.some((c) => matches(c, q)) ?? false)
}

function Row({ entity, depth, q }: { entity: EntityDto; depth: number; q: string }): ReactNode {
  const [open, setOpen] = useState(true)
  const activeEntity = useUi((s) => s.tabs[s.activeTab]?.entityId)
  const openEntity = useUi((s) => s.openEntity)
  const prefetch = usePrefetchMessages()
  const Icon = KIND_ICON[entity.kind]
  const hasChildren = entity.kind === 'topic'
  const graphOpen = useUi((s) => s.graphOpen)
  const selected = !graphOpen && activeEntity === entity.id
  const connectionId = useUi((s) => s.connectionId)
  // Spinner while this entity is loading/refreshing messages or running an action (send, receive, settle, purge).
  const fetching = useIsFetching({ queryKey: ['messages', connectionId, entity.id] })
  const acting = useIsMutating({ mutationKey: ['entity-op', entity.id] })
  const busy = fetching + acting > 0

  return (
    <>
      <div
        role="treeitem"
        aria-selected={selected}
        onMouseEnter={() => entity.kind !== 'topic' && prefetch(entity, 'active')}
        tabIndex={0}
        onClick={() => (hasChildren ? setOpen((o) => !o) : openEntity(entity.id))}
        onKeyDown={(e) => e.key === 'Enter' && (hasChildren ? setOpen((o) => !o) : openEntity(entity.id))}
        className={cn(
          'squircle relative mx-2 flex h-8 cursor-default items-center gap-1.5 pr-2 hover:bg-[var(--glass-hover)]',
          selected && 'bg-[var(--glass-select)] hover:bg-[var(--glass-select)]'
        )}
        style={{ paddingLeft: 8 + depth * 28, ['--r' as string]: '10px' }}
      >
        {selected && <span className="bar-in absolute inset-y-2 left-0 w-[3px] rounded-full bg-azure" />}
        <ChevronRight
          size={12}
          className={cn('shrink-0 text-muted transition-transform', open && 'rotate-90', !hasChildren && 'invisible')}
        />
        {busy ? (
          <Spinner aria-label="Working" className="size-[15px] shrink-0 text-azure" />
        ) : (
          <Icon size={15} className={cn('shrink-0', selected ? 'text-azure' : 'text-muted')} strokeWidth={1.5} />
        )}
        <span className="min-w-0 flex-1 truncate">{entity.name}</span>
        {entity.kind !== 'topic' && (
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {entity.counts.deadletter > 0 && (
              <Badge tone="danger" title="Dead-letter messages">
                {entity.counts.deadletter}
              </Badge>
            )}
            <span className="min-w-[2ch] text-right text-xs text-muted tabular-nums">
              {entity.counts.active > 0 ? entity.counts.active.toLocaleString() : ''}
            </span>
          </span>
        )}
      </div>
      {hasChildren &&
        open &&
        entity.children?.filter((c) => !q || matches(c, q)).map((c) => <Row key={c.id} entity={c} depth={depth + 1} q={q} />)}
    </>
  )
}

/** Collapsible section header ("Queues", "Topics") with an item count. */
function Section({ title, count, children }: { title: string; count: number; children: ReactNode }): ReactNode {
  const [open, setOpen] = useState(true)
  return (
    <div className="mb-1">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 w-full items-center gap-1.5 px-4 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
        aria-expanded={open}
      >
        <ChevronRight size={11} className={cn('transition-transform', open && 'rotate-90')} />
        {title}
        <span className="font-normal tabular-nums">{count}</span>
      </button>
      {open && <div className="animate-in duration-150 fade-in slide-in-from-top-1">{children}</div>}
    </div>
  )
}

function TreeSkeleton(): ReactNode {
  return (
    <div aria-busy="true" aria-label="Loading entities" className="space-y-1 px-4 pt-1">
      <Skeleton className="mb-2 h-3 w-16" />
      {[70, 55, 80, 62].map((w, i) => (
        <div key={i} className="flex h-8 items-center gap-2">
          <Skeleton className="size-4 rounded-md" />
          <Skeleton className="h-3" style={{ width: `${w}%` }} />
        </div>
      ))}
      <Skeleton className="mt-3 mb-2 h-3 w-14" />
      {[60, 48].map((w, i) => (
        <div key={i} className="flex h-8 items-center gap-2">
          <Skeleton className="size-4 rounded-md" />
          <Skeleton className="h-3" style={{ width: `${w}%` }} />
        </div>
      ))}
    </div>
  )
}

export function EntityTree(): ReactNode {
  const [filter, setFilter] = useState('')
  const q = filter.trim().toLowerCase()
  const connectionId = useUi((s) => s.connectionId)
  const { data: connections } = useConnections()
  const graphOpen = useUi((s) => s.graphOpen)
  const setGraphOpen = useUi((s) => s.setGraphOpen)
  const { data, isLoading, error } = useEntities()
  const list = useMemo(() => (data ? (q ? data.filter((e) => matches(e, q)) : data) : []), [data, q])
  const queues = list.filter((e) => e.kind === 'queue')
  const topics = list.filter((e) => e.kind === 'topic')
  const endpoint = connections?.find((c) => c.id === connectionId)?.endpoint

  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pt-3 pb-1">
        <div className="text-[15px] font-semibold">Entities</div>
        <div className="truncate text-xs text-muted">{endpoint ?? 'Not connected'}</div>
      </div>
      <div className="px-3 py-2">
        <div className="squircle flex h-8 items-center gap-2 bg-[var(--surface)] px-2.5 shadow-[inset_0_0_0_1px_var(--surface-line)]">
          <Search size={14} className="text-muted" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by name"
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          />
        </div>
      </div>
      <div className="px-3 pb-2">
        <button
          onClick={() => setGraphOpen(!graphOpen)}
          aria-pressed={graphOpen}
          className={cn(
            'squircle flex h-8 w-full items-center gap-2 px-2.5 text-xs hover:bg-[var(--glass-hover)]',
            graphOpen && 'bg-[var(--glass-select)] font-semibold hover:bg-[var(--glass-select)]'
          )}
        >
          <Workflow size={15} strokeWidth={1.5} className={graphOpen ? 'text-azure' : 'text-muted'} />
          Topology graph
        </button>
      </div>
      <div role="tree" className="flex-1 overflow-auto pb-3">
        {isLoading && <TreeSkeleton />}
        {error && <div className="px-4 py-2 text-xs text-danger">{error.message}</div>}
        {queues.length > 0 && (
          <Section title="Queues" count={queues.length}>
            {queues.map((e) => (
              <Row key={e.id} entity={e} depth={0} q={q} />
            ))}
          </Section>
        )}
        {topics.length > 0 && (
          <Section title="Topics" count={topics.length}>
            {topics.map((e) => (
              <Row key={e.id} entity={e} depth={0} q={q} />
            ))}
          </Section>
        )}
        {data && data.length === 0 && <div className="px-4 py-2 text-xs text-muted">No queues or topics in this namespace.</div>}
        {data && data.length > 0 && list.length === 0 && <div className="px-4 py-2 text-xs text-muted">Nothing matches "{filter}".</div>}
      </div>
    </div>
  )
}
