import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { MessageBar } from '@renderer/components/ui/glass'
import { Modal } from '@renderer/components/ui/modal'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { useActiveTab } from '@renderer/hooks/use-data'
import { ApiError, call } from '@renderer/lib/api'
import { useUi } from '@renderer/stores/ui-store'

export function EntityPropertiesDialog({ onClose }: { onClose: () => void }): ReactNode {
  const { entity } = useActiveTab()
  const connectionId = useUi((s) => s.connectionId)
  const q = useQuery({
    queryKey: ['entity-properties', connectionId, entity?.id],
    enabled: !!connectionId && !!entity?.ref,
    queryFn: () =>
      call('entities:properties', {
        connectionId: connectionId as string,
        entity: entity?.ref as NonNullable<NonNullable<typeof entity>['ref']>
      })
  })

  return (
    <Modal title="Entity properties" subtitle={entity?.name} onClose={onClose} width={560}>
      <div className="mt-3">
        {q.isLoading && (
          <div aria-busy="true" className="space-y-3 py-2">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="grid grid-cols-[210px_1fr] gap-2">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
            ))}
          </div>
        )}
        {q.error && (
          <MessageBar tone="error" icon={<AlertCircle size={15} />}>
            {q.error instanceof ApiError ? q.error.detail.message : 'Could not load properties.'}
          </MessageBar>
        )}
        {q.data && (
          <div className="max-h-[60vh] overflow-auto">
            {q.data.rows.map((r) => (
              <div key={r.label} className="grid grid-cols-[210px_1fr] gap-2 border-b border-border py-2 text-xs last:border-b-0">
                <div className="text-muted-foreground">{r.label}</div>
                <div className="font-mono text-[11.5px] break-all select-text">{r.value}</div>
              </div>
            ))}
            {q.data.rules.length > 0 && (
              <>
                <div className="mt-4 mb-1 text-xs font-semibold">Subscription rules</div>
                {q.data.rules.map((r) => (
                  <div key={r.label} className="grid grid-cols-[210px_1fr] gap-2 border-b border-border py-2 text-xs last:border-b-0">
                    <div className="text-muted-foreground">{r.label}</div>
                    <div className="font-mono text-[11.5px] break-all select-text">{r.value}</div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
