import { infiniteQueryOptions, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { call } from '@renderer/lib/api'
import type { EntityDto, MessageDto, SubQueue } from '@renderer/lib/types'
import { useSettings } from '@renderer/stores/settings-store'
import { useUi } from '@renderer/stores/ui-store'

export function useConnections() {
  return useQuery({ queryKey: ['connections'], queryFn: () => call('connections:list', undefined) })
}

export function useEntities() {
  const connectionId = useUi((s) => s.connectionId)
  const live = useUi((s) => s.graphOpen)
  return useQuery({
    queryKey: ['entities', connectionId],
    queryFn: () => call('entities:list', { connectionId: connectionId as string }),
    enabled: !!connectionId,
    // the topology graph highlights arrivals, so it polls faster while open
    refetchInterval: live ? 3_000 : 20_000
  })
}

export function flattenEntities(list: EntityDto[]): EntityDto[] {
  return list.flatMap((e) => [e, ...(e.children ? flattenEntities(e.children) : [])])
}

export function useEntity(id: string | undefined): EntityDto | undefined {
  const { data } = useEntities()
  return id && data ? flattenEntities(data).find((e) => e.id === id) : undefined
}

/** Active tab + its resolved entity. */
export function useActiveTab(): { entity: EntityDto | undefined; subQueue: SubQueue; hasTab: boolean } {
  const tab = useUi((s) => s.tabs[s.activeTab])
  const entity = useEntity(tab?.entityId)
  return { entity, subQueue: tab?.subQueue ?? 'active', hasTab: !!tab }
}

/** One definition shared by the live query and prefetching, so a prefetched page is a cache hit. */
function messagesOptions(connectionId: string | null, entity: EntityDto | undefined, subQueue: SubQueue, pageSize: number) {
  const ref = entity?.ref
  return infiniteQueryOptions({
    queryKey: ['messages', connectionId, entity?.id, subQueue, pageSize],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      call('messages:peek', {
        connectionId: connectionId as string,
        entity: ref as NonNullable<typeof ref>,
        subQueue,
        ...(pageParam ? { fromSequenceNumber: pageParam } : {}),
        count: pageSize
      }),
    getNextPageParam: (last) => last.nextSequenceNumber ?? undefined,
    staleTime: 15_000
  })
}

export function useMessages(entity: EntityDto | undefined, subQueue: SubQueue) {
  const connectionId = useUi((s) => s.connectionId)
  const pageSize = useSettings((s) => s.pageSize)
  return useInfiniteQuery({ ...messagesOptions(connectionId, entity, subQueue, pageSize), enabled: !!connectionId && !!entity?.ref })
}

/** Warm the cache for a sub-queue before the user opens it (hover, or right after the active page loads). */
export function usePrefetchMessages(): (entity: EntityDto | undefined, subQueue: SubQueue) => void {
  const qc = useQueryClient()
  const connectionId = useUi((s) => s.connectionId)
  const pageSize = useSettings((s) => s.pageSize)
  return (entity, subQueue) => {
    if (!connectionId || !entity?.ref) return
    void qc.prefetchInfiniteQuery(messagesOptions(connectionId, entity, subQueue, pageSize))
  }
}

export function flatMessages(data: { pages: { messages: MessageDto[] }[] } | undefined): MessageDto[] {
  return data ? data.pages.flatMap((p) => p.messages) : []
}
