import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { call } from '@renderer/lib/api'
import type { EntityDto, MessageDto, SubQueue } from '@renderer/lib/types'
import { useSettings } from '@renderer/stores/settings-store'
import { useUi } from '@renderer/stores/ui-store'

export function useConnections() {
  return useQuery({ queryKey: ['connections'], queryFn: () => call('connections:list', undefined) })
}

export function useEntities() {
  const connectionId = useUi((s) => s.connectionId)
  return useQuery({
    queryKey: ['entities', connectionId],
    queryFn: () => call('entities:list', { connectionId: connectionId as string }),
    enabled: !!connectionId,
    refetchInterval: 20_000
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

export function useMessages(entity: EntityDto | undefined, subQueue: SubQueue) {
  const connectionId = useUi((s) => s.connectionId)
  const pageSize = useSettings((s) => s.pageSize)
  const ref = entity?.ref
  return useInfiniteQuery({
    queryKey: ['messages', connectionId, entity?.id, subQueue, pageSize],
    enabled: !!connectionId && !!ref,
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
    staleTime: 10_000
  })
}

export function flatMessages(data: { pages: { messages: MessageDto[] }[] } | undefined): MessageDto[] {
  return data ? data.pages.flatMap((p) => p.messages) : []
}
