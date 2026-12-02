import type { ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Plus, Server, Trash2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { useConnections } from '@renderer/hooks/use-data'
import { call } from '@renderer/lib/api'
import { useUi } from '@renderer/stores/ui-store'

export function ConnectionMenu(): ReactNode {
  const { data: connections = [], isLoading } = useConnections()
  const connectionId = useUi((s) => s.connectionId)
  const setConnection = useUi((s) => s.setConnection)
  const setConnectOpen = useUi((s) => s.setConnectOpen)
  const qc = useQueryClient()
  const current = connections.find((c) => c.id === connectionId)

  const remove = useMutation({
    mutationFn: (id: string) => call('connections:remove', { id }),
    onSuccess: async (_d, id) => {
      await qc.invalidateQueries({ queryKey: ['connections'] })
      if (id === connectionId) setConnection(null)
    }
  })

  if (isLoading) return <Skeleton className="h-7 w-32 rounded-xl bg-white/15" />

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="no-drag flex h-7 items-center gap-2 rounded-xl bg-white/12 px-2.5 text-xs text-white transition-colors outline-none hover:bg-white/18 focus-visible:ring-2 focus-visible:ring-white/60">
          <Server size={13} />
          <span className="max-w-48 truncate">{current ? current.name : 'No connection'}</span>
          <ChevronDown size={12} className="opacity-70" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 rounded-2xl p-1.5">
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Connections</DropdownMenuLabel>
        {connections.map((c) => (
          <DropdownMenuItem
            key={c.id}
            onSelect={() => setConnection(c.id)}
            className="group h-10 justify-between rounded-xl data-[highlighted]:bg-accent"
          >
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold">{c.name}</div>
              <div className="truncate text-[11px] text-muted-foreground">{c.endpoint}</div>
            </div>
            <button
              title="Remove connection"
              className="rounded-md p-1 opacity-0 group-hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10"
              onClick={(e) => {
                e.stopPropagation()
                remove.mutate(c.id)
              }}
            >
              <Trash2 size={13} />
            </button>
          </DropdownMenuItem>
        ))}
        {connections.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => setConnectOpen(true)} className="h-9 rounded-xl text-xs text-azure">
          <Plus size={14} /> Add connection…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
