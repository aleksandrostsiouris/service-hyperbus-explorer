import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  type VisibilityState
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertCircle,
  Columns3,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Download,
  Eraser,
  Filter,
  Inbox,
  Lock,
  RefreshCw,
  RotateCcw,
  Send,
  SkipForward,
  Skull,
  Trash2,
  Undo2
} from 'lucide-react'
import { Button, MessageBar } from '@renderer/components/ui/glass'
import { ConfirmDialog } from '@renderer/components/ui/modal'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Spinner } from '@renderer/components/ui/spinner'
import { DeadLetterDialog, ReceiveDialog } from '@renderer/features/receive/receive-dialogs'
import { flatMessages, useActiveTab, useMessages, usePrefetchMessages } from '@renderer/hooks/use-data'
import { ApiError, call } from '@renderer/lib/api'
import type { MessageDto, SettleOp, SubQueue } from '@renderer/lib/types'
import { cn } from '@renderer/lib/utils'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { useOps } from '@renderer/stores/ops-store'
import { useSettings } from '@renderer/stores/settings-store'
import { useUi } from '@renderer/stores/ui-store'

const SUBS: { id: SubQueue; label: string }[] = [
  { id: 'active', label: 'Active messages' },
  { id: 'deadletter', label: 'Dead-letter' },
  { id: 'deferred', label: 'Deferred' },
  { id: 'scheduled', label: 'Scheduled' }
]

const time = (iso: string): string => new Date(iso).toISOString().replace('T', ' ').slice(0, 19)

function CmdBtn({
  icon: Icon,
  children,
  danger,
  busy,
  ...rest
}: {
  icon: typeof Send
  children: ReactNode
  danger?: boolean
  /** replaces the icon with a spinner while the action runs */
  busy?: boolean
} & React.ButtonHTMLAttributes<HTMLButtonElement>): ReactNode {
  return (
    <button
      className={cn(
        'squircle no-drag flex h-8 items-center gap-1.5 px-2.5 text-fg transition-[color,background-color,transform] duration-100 hover:bg-[var(--glass-hover)] active:scale-[0.97] disabled:opacity-40 disabled:hover:bg-transparent',
        danger && 'text-danger'
      )}
      {...rest}
    >
      {busy ? (
        <Spinner className={cn('size-[15px]', !danger && 'text-azure')} />
      ) : (
        <Icon size={15} strokeWidth={1.6} className={cn(!danger && 'text-azure')} />
      )}
      {children}
    </button>
  )
}

/** Placeholder rows shown while messages load. */
function TableSkeleton({ rows = 10 }: { rows?: number }): ReactNode {
  return (
    <div aria-busy="true" aria-label="Loading messages" className="space-y-0 px-5 pt-1">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-9 items-center gap-4 border-b border-[var(--surface-line)]/60">
          <Skeleton className="size-3.5 rounded-sm" />
          <Skeleton className="h-3 w-14" />
          <Skeleton className="h-3 w-56" />
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-3 w-32" />
          <div className="flex-1" />
          <Skeleton className="h-3 w-8" />
          <Skeleton className="h-3 w-10" />
        </div>
      ))}
    </div>
  )
}

type Pending = { kind: 'resubmit' | 'delete' | 'purge' } | null

export function MessageTable(): ReactNode {
  const { entity, subQueue: sub, hasTab } = useActiveTab()
  const connectionId = useUi((s) => s.connectionId)
  const selectedSeq = useUi((s) => s.selectedSeq)
  const { setSubQueue, selectMessage, setSendOpen, notify } = useUi.getState()
  const qc = useQueryClient()

  const density = useSettings((s) => s.density)
  const hiddenColumns = useSettings((s) => s.hiddenColumns)
  const toggleColumn = useSettings((s) => s.toggleColumn)
  const rowH = density === 'compact' ? 28 : 38
  const columnVisibility = useMemo<VisibilityState>(() => Object.fromEntries(hiddenColumns.map((c) => [c, false])), [hiddenColumns])
  const receive = useUi((s) => s.receive)
  const { removeReceived, updateLocks, releaseReceive } = useUi.getState()
  const inReceive = !!receive && receive.entityId === entity?.id && receive.subQueue === sub

  const q = useMessages(entity, sub)
  const prefetch = usePrefetchMessages()

  // Once the active page is on screen, quietly load the dead-letter page too: it is usually what you open next.
  const prefetchDeadLetter = entity && sub === 'active' && q.isSuccess && entity.counts.deadletter > 0
  useEffect(() => {
    if (prefetchDeadLetter) prefetch(entity, 'deadletter')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefetchDeadLetter, entity?.id])
  const loadedAll = useMemo(() => (inReceive && receive ? receive.messages : flatMessages(q.data)), [q.data, inReceive, receive])
  const [opId, setOpId] = useState<string | null>(null)
  const progress = useOps((s) => (opId ? s.progress[opId] : undefined))
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [deadLetterOpen, setDeadLetterOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!inReceive || receive?.mode !== 'peekLock') return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [inReceive, receive?.mode])

  const [filter, setFilter] = useState('')
  const [sorting, setSorting] = useState<SortingState>([])
  const [selection, setSelection] = useState<RowSelectionState>({})
  const [pending, setPending] = useState<Pending>(null)

  useEffect(() => {
    setFilter('')
    setSelection({})
    setSorting([])
    setPending(null)
  }, [entity?.id, sub])

  const data = useMemo(() => {
    const f = filter.trim().toLowerCase()
    if (!f) return loadedAll
    return loadedAll.filter((m) => `${m.sequenceNumber} ${m.messageId} ${m.subject} ${m.body}`.toLowerCase().includes(f))
  }, [loadedAll, filter])

  const dlq = sub === 'deadletter'
  const columns = useMemo<ColumnDef<MessageDto>[]>(
    () => [
      {
        id: 'select',
        size: 32,
        enableSorting: false,
        header: ({ table }) => (
          <input
            type="checkbox"
            aria-label="Select all loaded"
            checked={table.getIsAllRowsSelected()}
            onChange={table.getToggleAllRowsSelectedHandler()}
            className="accent-[var(--azure)]"
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label="Select row"
            checked={row.getIsSelected()}
            onClick={(e) => e.stopPropagation()}
            onChange={row.getToggleSelectedHandler()}
            className="accent-[var(--azure)]"
          />
        )
      },
      {
        accessorKey: 'sequenceNumber',
        header: 'Seq. number',
        size: 110,
        meta: { mono: true },
        sortingFn: (a, b) => Number(a.original.sequenceNumber) - Number(b.original.sequenceNumber)
      },
      { accessorKey: 'messageId', header: 'Message ID', size: 280, meta: { mono: true } },
      { accessorKey: 'subject', header: 'Subject', size: 140 },
      ...(dlq ? [{ accessorKey: 'deadLetterReason', header: 'Dead-letter reason', size: 200 } as ColumnDef<MessageDto>] : []),
      { accessorKey: 'enqueuedTime', header: 'Enqueued (UTC)', size: 160, cell: (c) => time(c.getValue<string>()) },
      { accessorKey: 'deliveryCount', header: 'Deliveries', size: 90, meta: { align: 'right' } },
      { accessorKey: 'sizeBytes', header: 'Size', size: 72, meta: { align: 'right' }, cell: (c) => `${c.getValue<number>()} B` }
    ],
    [dlq]
  )

  const table = useReactTable({
    data,
    columns,
    state: { sorting, rowSelection: selection, columnVisibility },
    getRowId: (m) => m.sequenceNumber,
    onSortingChange: setSorting,
    onRowSelectionChange: setSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel()
  })

  const rows = table.getRowModel().rows
  const parentRef = useRef<HTMLDivElement>(null)
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => parentRef.current, estimateSize: () => rowH, overscan: 12 })
  const cols = table.getVisibleLeafColumns()
  const grid = cols.map((c) => (c.id === 'select' ? '32px' : `minmax(${c.getSize() * 0.6}px, ${c.getSize()}fr)`)).join(' ')
  const selected = Object.keys(selection)
  const selCount = selected.length

  const settle = useMutation({
    mutationKey: ['entity-op', entity?.id],
    mutationFn: (p: NonNullable<Pending>) => {
      const operationId = crypto.randomUUID()
      setOpId(operationId)
      return call('messages:settle', {
        operationId,
        ...(p.kind === 'purge' ? { expectedTotal: entity?.counts[sub as 'active' | 'deadletter'] ?? 0 } : {}),
        connectionId: connectionId as string,
        entity: (entity as NonNullable<typeof entity>).ref as NonNullable<NonNullable<typeof entity>['ref']>,
        subQueue: sub as 'active' | 'deadletter',
        op: p.kind === 'resubmit' ? 'resubmit' : 'delete',
        ...(p.kind === 'purge' ? { all: true } : { sequenceNumbers: selected })
      })
    },
    onSuccess: async (res, p) => {
      const verb = p.kind === 'resubmit' ? 'Resubmitted' : p.kind === 'purge' ? 'Purged' : 'Deleted'
      const stopped = progress?.cancelled ? ' (cancelled)' : ''
      notify(
        res.failed.length
          ? `${verb} ${res.processed}, ${res.failed.length} failed${stopped}`
          : `${verb} ${res.processed} message(s)${stopped}`
      )
      if (opId) useOps.getState().forget(opId)
      setPending(null)
      setSelection({})
      selectMessage(null)
      await qc.invalidateQueries({ queryKey: ['messages'] })
      await qc.invalidateQueries({ queryKey: ['entities'] })
    },
    onError: (err) => notify(err instanceof ApiError ? err.detail.message : 'Operation failed')
  })

  const settleReceived = useMutation({
    mutationKey: ['entity-op', entity?.id],
    mutationFn: (v: { op: SettleOp; reason?: string; description?: string }) =>
      call('receive:settle', {
        sessionId: receive?.sessionId as string,
        op: v.op,
        sequenceNumbers: selected,
        ...(v.reason ? { reason: v.reason } : {}),
        ...(v.description ? { description: v.description } : {})
      }),
    onSuccess: async (res, v) => {
      const failed = new Set(res.failed.map((f) => f.sequenceNumber))
      removeReceived(selected.filter((s) => !failed.has(s)))
      setSelection({})
      setDeadLetterOpen(false)
      notify(res.failed.length ? `${v.op}: ${res.processed} ok, ${res.failed.length} failed` : `${v.op}: ${res.processed} message(s)`)
      await qc.invalidateQueries({ queryKey: ['entities'] })
      await qc.invalidateQueries({ queryKey: ['messages'] })
    },
    onError: (err) => notify(err instanceof ApiError ? err.detail.message : 'Operation failed')
  })

  const renew = useMutation({
    mutationKey: ['entity-op', entity?.id],
    mutationFn: () => call('receive:renew', { sessionId: receive?.sessionId as string }),
    onSuccess: (r) => {
      updateLocks(r.lockedUntil)
      notify('Locks renewed')
    },
    onError: (err) => notify(err instanceof ApiError ? err.detail.message : 'Could not renew locks')
  })

  if (hasTab && !entity) return <TableSkeleton rows={12} />

  if (!hasTab || !entity) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-muted">
        <Inbox size={30} strokeWidth={1.25} />
        <div className="text-fg">{hasTab ? 'Loading entity…' : 'No entity open'}</div>
        {!hasTab && <div className="text-xs">Select a queue or subscription in the tree to browse its messages.</div>}
      </div>
    )
  }

  const total = sub === 'deferred' ? null : entity.counts[sub]
  const settleable = sub === 'active' || sub === 'deadletter'
  const loadError = q.error instanceof ApiError ? q.error.detail.message : q.error ? 'Failed to load messages.' : null
  const targetName = entity.ref?.kind === 'subscription' ? entity.ref.topic : entity.name

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* command bar */}
      {inReceive && receive ? (
        <>
          <div className="flex items-center gap-0.5 border-b border-[var(--surface-line)] px-3 py-1.5">
            {receive.mode === 'peekLock' ? (
              <>
                <CmdBtn
                  icon={Check}
                  busy={settleReceived.isPending && settleReceived.variables?.op === 'complete'}
                  disabled={selCount === 0 || settleReceived.isPending}
                  onClick={() => settleReceived.mutate({ op: 'complete' })}
                >
                  Complete
                </CmdBtn>
                <CmdBtn
                  icon={RotateCcw}
                  busy={settleReceived.isPending && settleReceived.variables?.op === 'abandon'}
                  disabled={selCount === 0 || settleReceived.isPending}
                  onClick={() => settleReceived.mutate({ op: 'abandon' })}
                >
                  Abandon
                </CmdBtn>
                <CmdBtn
                  icon={SkipForward}
                  busy={settleReceived.isPending && settleReceived.variables?.op === 'defer'}
                  disabled={selCount === 0 || settleReceived.isPending || sub === 'deferred'}
                  onClick={() => settleReceived.mutate({ op: 'defer' })}
                >
                  Defer
                </CmdBtn>
                <CmdBtn
                  icon={Skull}
                  danger
                  disabled={selCount === 0 || settleReceived.isPending || sub === 'deadletter'}
                  onClick={() => setDeadLetterOpen(true)}
                >
                  Dead-letter
                </CmdBtn>
                <span className="mx-1.5 h-5 w-px bg-[var(--surface-line)]" />
                <CmdBtn icon={Clock} busy={renew.isPending} disabled={renew.isPending} onClick={() => renew.mutate()}>
                  Renew locks
                </CmdBtn>
              </>
            ) : null}
            <div className="flex-1" />
            <CmdBtn icon={Undo2} onClick={() => releaseReceive()}>
              {receive.mode === 'peekLock' ? 'Release and exit' : 'Close'}
            </CmdBtn>
          </div>
          <div className="px-3 pt-2">
            <MessageBar tone={receive.mode === 'peekLock' ? 'info' : 'error'} icon={<Lock size={15} />}>
              {receive.mode === 'peekLock' ? (
                <>
                  <b className="font-semibold">Receive mode (peek-lock).</b> {receive.messages.length} message(s) are locked by HyperBus
                  Explorer
                  {(() => {
                    const until = receive.messages[0]?.lockedUntil
                    if (!until) return '.'
                    const s = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000))
                    return s > 0
                      ? ` for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}. Renew or settle them before the lock expires.`
                      : '. The lock expired; renew or release.'
                  })()}
                </>
              ) : (
                <>
                  <b className="font-semibold">Receive-and-delete.</b> These {receive.messages.length} message(s) were removed from{' '}
                  {entity.name}. Copy what you need; closing this view cannot restore them.
                </>
              )}
            </MessageBar>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-0.5 border-b border-[var(--surface-line)] px-3 py-1.5">
          <CmdBtn icon={Send} onClick={() => setSendOpen(true)}>
            Send messages
          </CmdBtn>
          <CmdBtn
            icon={Download}
            disabled={sub === 'scheduled' || (sub === 'deferred' && selCount === 0)}
            title={sub === 'deferred' ? 'Receive the selected deferred messages' : 'Receive messages with an explicit mode'}
            onClick={() => setReceiveOpen(true)}
          >
            Receive messages
          </CmdBtn>
          <span className="mx-1.5 h-5 w-px bg-[var(--surface-line)]" />
          <CmdBtn icon={Undo2} disabled={!dlq || selCount === 0} onClick={() => setPending({ kind: 'resubmit' })}>
            Resubmit
          </CmdBtn>
          <CmdBtn icon={Trash2} danger disabled={!settleable || selCount === 0} onClick={() => setPending({ kind: 'delete' })}>
            Delete
          </CmdBtn>
          <CmdBtn icon={Eraser} danger disabled={!settleable || (total ?? 0) === 0} onClick={() => setPending({ kind: 'purge' })}>
            Purge messages
          </CmdBtn>
          <span className="mx-1.5 h-5 w-px bg-[var(--surface-line)]" />
          <CmdBtn
            icon={RefreshCw}
            busy={q.isFetching}
            onClick={() => {
              void q.refetch()
              void qc.invalidateQueries({ queryKey: ['entities'] })
            }}
          >
            {q.isFetching ? 'Refreshing…' : 'Refresh'}
          </CmdBtn>
        </div>
      )}

      {/* pivots */}
      <div className="flex items-end gap-5 border-b border-[var(--surface-line)] px-5">
        {SUBS.map((s) => {
          const n = s.id === 'deferred' ? null : entity.counts[s.id]
          const on = sub === s.id
          return (
            <button
              key={s.id}
              onClick={() => setSubQueue(s.id)}
              onMouseEnter={() => s.id !== 'deferred' && entity.counts[s.id] > 0 && prefetch(entity, s.id)}
              className={cn(
                'relative flex h-10 items-center gap-1.5 whitespace-nowrap',
                on ? 'font-semibold text-fg' : 'text-muted hover:text-fg'
              )}
            >
              {s.label}
              {n !== null && (
                <span className={cn('text-xs tabular-nums', s.id === 'deadletter' && n > 0 ? 'text-danger' : 'text-muted')}>
                  ({n.toLocaleString()}
                  {entity.approximateCounts && n >= 250 ? '+' : ''})
                </span>
              )}
              {on && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-azure underline-in" />}
            </button>
          )
        })}
        <div className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="mb-1.5 flex h-7 items-center gap-1.5 rounded-xl px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
              <Columns3 size={13} /> Columns
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-2xl">
            <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Visible columns</DropdownMenuLabel>
            {table
              .getAllLeafColumns()
              .filter((c) => c.id !== 'select')
              .map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.id}
                  checked={c.getIsVisible()}
                  onCheckedChange={() => toggleColumn(c.id)}
                  onSelect={(e) => e.preventDefault()}
                >
                  {typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id}
                </DropdownMenuCheckboxItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="squircle mb-1.5 flex h-7 w-60 items-center gap-2 px-2.5 shadow-[inset_0_0_0_1px_var(--surface-line)]">
          <Filter size={13} className="text-muted" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter loaded messages"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted"
          />
        </div>
      </div>

      {loadError && (
        <div className="px-3 pt-2">
          <MessageBar
            tone="error"
            icon={<AlertCircle size={15} />}
            action={
              <Button size="sm" onClick={() => void q.refetch()}>
                Retry
              </Button>
            }
          >
            {loadError}
          </MessageBar>
        </div>
      )}

      {/* header */}
      <div
        className="mt-2 grid items-center border-y border-[var(--surface-line)] px-5 text-xs font-semibold"
        style={{ gridTemplateColumns: grid, height: 32 }}
      >
        {table.getHeaderGroups()[0]?.headers.map((h) => {
          const meta = h.column.columnDef.meta as { align?: string } | undefined
          const dir = h.column.getIsSorted()
          return (
            <div
              key={h.id}
              onClick={h.column.getToggleSortingHandler()}
              className={cn(
                'flex items-center gap-1 truncate pr-2',
                h.column.getCanSort() && 'cursor-default hover:text-azure',
                meta?.align === 'right' && 'justify-end'
              )}
            >
              {flexRender(h.column.columnDef.header, h.getContext())}
              {dir === 'asc' && <ArrowUp size={11} />}
              {dir === 'desc' && <ArrowDown size={11} />}
            </div>
          )
        })}
      </div>

      {/* rows */}
      <div ref={parentRef} className="min-h-0 flex-1 overflow-auto" role="grid" aria-rowcount={total ?? loadedAll.length}>
        {q.isLoading ? (
          <TableSkeleton rows={12} />
        ) : rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-muted">
            <Inbox size={28} strokeWidth={1.25} />
            <div>
              {filter
                ? 'No loaded message matches the filter'
                : `No ${SUBS.find((s) => s.id === sub)?.label.toLowerCase()} in ${entity.name}`}
            </div>
          </div>
        ) : (
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((v) => {
              const row = rows[v.index]
              if (!row) return null
              const on = row.original.sequenceNumber === selectedSeq
              return (
                <div
                  key={row.id}
                  role="row"
                  onClick={() => {
                    selectMessage(row.original.sequenceNumber)
                    // clicking a message reveals the detail pane if it was closed
                    useUi.getState().setDetailOpen(true)
                  }}
                  className={cn(
                    'absolute left-0 grid w-full cursor-default items-center border-b border-[var(--surface-line)]/60 px-5 text-xs hover:bg-[var(--glass-hover)]',
                    on && 'bg-[var(--glass-select)] hover:bg-[var(--glass-select)]'
                  )}
                  style={{ top: v.start, height: v.size, gridTemplateColumns: grid }}
                >
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as { mono?: boolean; align?: string } | undefined
                    return (
                      <div
                        key={cell.id}
                        className={cn(
                          'truncate pr-2',
                          meta?.mono && 'font-mono text-[11.5px]',
                          meta?.align === 'right' && 'pr-0 text-right tabular-nums'
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* footer */}
      <div className="flex h-9 items-center gap-3 border-t border-[var(--surface-line)] px-5 text-xs text-muted">
        <span>
          {selCount > 0 && <b className="mr-2 font-semibold text-fg">{selCount} selected</b>}
          Showing {rows.length.toLocaleString()} loaded{total !== null ? ` of ${total.toLocaleString()}` : ''} messages{' '}
          {inReceive ? '(received)' : '(peek, read-only)'}. Filtering and sorting apply to loaded messages only.
        </span>
        <div className="flex-1" />
        {!inReceive && q.hasNextPage && (
          <Button size="sm" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </Button>
        )}
      </div>

      {receiveOpen && <ReceiveDialog onClose={() => setReceiveOpen(false)} deferredSeqs={selected} />}
      {deadLetterOpen && (
        <DeadLetterDialog
          count={selCount}
          busy={settleReceived.isPending}
          onClose={() => setDeadLetterOpen(false)}
          onConfirm={(reason, description) => settleReceived.mutate({ op: 'deadletter', reason, description })}
        />
      )}
      {pending?.kind === 'resubmit' && (
        <ConfirmDialog
          title="Resubmit messages"
          confirmLabel={`Resubmit ${selCount}`}
          busy={settle.isPending}
          progress={progress}
          onCancel={() => opId && void call('ops:cancel', { operationId: opId })}
          onConfirm={() => settle.mutate(pending)}
          onClose={() => setPending(null)}
        >
          <p>
            {selCount} dead-letter message(s) will be sent to <b>{targetName}</b> and then removed from the dead-letter queue. A message is
            only removed after its copy was sent.
          </p>
          {entity.ref?.kind === 'subscription' && (
            <p className="text-muted">
              Resubmitting from a subscription sends to the topic, so every subscription with a matching rule receives it.
            </p>
          )}
        </ConfirmDialog>
      )}
      {pending?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete messages"
          confirmLabel={`Delete ${selCount}`}
          danger
          busy={settle.isPending}
          progress={progress}
          onCancel={() => opId && void call('ops:cancel', { operationId: opId })}
          onConfirm={() => settle.mutate(pending)}
          onClose={() => setPending(null)}
        >
          <p>
            {selCount} message(s) will be permanently removed from the {dlq ? 'dead-letter queue' : 'queue'} of <b>{entity.name}</b>. This
            cannot be undone.
          </p>
        </ConfirmDialog>
      )}
      {pending?.kind === 'purge' && (
        <ConfirmDialog
          title="Purge messages"
          confirmLabel="Purge all"
          danger
          typeToConfirm={entity.name}
          busy={settle.isPending}
          progress={progress}
          onCancel={() => opId && void call('ops:cancel', { operationId: opId })}
          onConfirm={() => settle.mutate(pending)}
          onClose={() => setPending(null)}
        >
          <p>
            Every {dlq ? 'dead-letter' : 'active'} message in <b>{entity.name}</b> will be permanently deleted. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </div>
  )
}
