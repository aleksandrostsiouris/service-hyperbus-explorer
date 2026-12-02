import { useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AlertCircle, ShieldAlert } from 'lucide-react'
import { Button, MessageBar } from '@renderer/components/ui/glass'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import { Field, Modal } from '@renderer/components/ui/modal'
import { useActiveTab } from '@renderer/hooks/use-data'
import { ApiError, call } from '@renderer/lib/api'
import type { ReceiveMode } from '@renderer/lib/types'
import { cn } from '@renderer/lib/utils'
import { useUi } from '@renderer/stores/ui-store'

/** Explicit receive-mode picker. Receive-and-delete is destructive and needs the entity name typed. */
export function ReceiveDialog({ onClose, deferredSeqs }: { onClose: () => void; deferredSeqs?: string[] }): ReactNode {
  const { entity, subQueue } = useActiveTab()
  const connectionId = useUi((s) => s.connectionId)
  const startReceive = useUi((s) => s.startReceive)
  const [mode, setMode] = useState<ReceiveMode>('peekLock')
  const [count, setCount] = useState('10')
  const [typed, setTyped] = useState('')
  const deferred = subQueue === 'deferred'

  const open = useMutation({
    mutationKey: ['entity-op', entity?.id],
    mutationFn: () =>
      call('receive:open', {
        connectionId: connectionId as string,
        entity: (entity?.ref ?? { kind: 'queue', name: '' }) as NonNullable<typeof entity>['ref'] & object,
        subQueue: subQueue === 'scheduled' ? 'active' : subQueue,
        mode,
        count: Math.min(100, Math.max(1, Number(count) || 1)),
        ...(deferred ? { sequenceNumbers: deferredSeqs ?? [] } : {})
      }),
    onSuccess: (res) => {
      if (entity) startReceive({ sessionId: res.sessionId, mode: res.mode, entityId: entity.id, subQueue, messages: res.messages })
      onClose()
    }
  })

  if (!entity) return null
  const destructive = mode === 'receiveAndDelete'
  const canGo = !destructive || typed === entity.name
  const error = open.error instanceof ApiError ? open.error.detail.message : open.error ? 'Unexpected error' : null

  const option = (value: ReceiveMode, title: string, text: string, disabled = false): ReactNode => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => setMode(value)}
      className={cn(
        'w-full rounded-2xl border p-3 text-left transition-colors disabled:opacity-40',
        mode === value ? 'border-azure bg-azure/8' : 'hover:bg-accent'
      )}
    >
      <div className="text-[13px] font-semibold">{title}</div>
      <div className="text-xs text-muted-foreground">{text}</div>
    </button>
  )

  return (
    <Modal title="Receive messages" subtitle={`from ${entity.name} · ${subQueue}`} onClose={onClose} width={520}>
      <div className="mt-4 space-y-3">
        {option(
          'peekLock',
          'Peek-lock (recommended)',
          'Messages are locked and held here. You then complete, abandon, defer or dead-letter each one. Unsettled locks are released when you leave.'
        )}
        {option(
          'receiveAndDelete',
          'Receive and delete',
          'Messages are removed from the entity as soon as they are received. This cannot be undone.',
          deferred
        )}
        {!deferred && (
          <Field label="Number of messages (max 100)">
            <Input className="w-24 text-xs" value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
        )}
        {deferred && (
          <p className="text-xs text-muted-foreground">{deferredSeqs?.length ?? 0} selected deferred message(s) will be received.</p>
        )}
        {destructive && (
          <>
            <MessageBar tone="error" icon={<ShieldAlert size={15} />}>
              <b className="font-semibold">Destructive.</b> Received messages are deleted from <b>{entity.name}</b>.
            </MessageBar>
            <Field label={`Type "${entity.name}" to confirm`}>
              <Input autoFocus className="text-xs" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          </>
        )}
        {error && (
          <MessageBar tone="error" icon={<AlertCircle size={15} />}>
            {error}
          </MessageBar>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant={destructive ? 'danger' : 'primary'}
          loading={open.isPending}
          disabled={!canGo || (deferred && !deferredSeqs?.length)}
          onClick={() => open.mutate()}
        >
          {open.isPending ? 'Receiving…' : destructive ? 'Receive and delete' : 'Receive'}
        </Button>
      </div>
    </Modal>
  )
}

export function DeadLetterDialog({
  count,
  onConfirm,
  onClose,
  busy
}: {
  count: number
  onConfirm: (reason: string, description: string) => void
  onClose: () => void
  busy: boolean
}): ReactNode {
  const [reason, setReason] = useState('ManuallyDeadLettered')
  const [description, setDescription] = useState('')
  return (
    <Modal title="Dead-letter messages" subtitle={`${count} selected`} onClose={onClose} width={480}>
      <div className="mt-4 space-y-3">
        <Field label="Reason">
          <Input className="text-xs" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="Description">
          <Textarea className="resize-none text-xs" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" loading={busy} disabled={!reason.trim()} onClick={() => onConfirm(reason.trim(), description.trim())}>
          {busy ? 'Working…' : 'Dead-letter'}
        </Button>
      </div>
    </Modal>
  )
}
