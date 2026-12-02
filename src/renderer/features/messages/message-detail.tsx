import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { AlertCircle, Copy, CopyPlus } from 'lucide-react'
import { Button, MessageBar } from '@renderer/components/ui/glass'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { flatMessages, useActiveTab, useMessages } from '@renderer/hooks/use-data'
import type { MessageDto } from '@renderer/lib/types'
import { cn } from '@renderer/lib/utils'
import { useUi } from '@renderer/stores/ui-store'

// CodeMirror is loaded on first use so it never weighs on startup.
const CodeViewer = lazy(() => import('@renderer/components/code-viewer'))

type DetailTab = 'body' | 'system' | 'app'

const MAX_BODY_CHARS = 200_000

function toHex(base64: string): string {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const lines: string[] = []
  for (let i = 0; i < Math.min(bytes.length, 64 * 1024); i += 16) {
    const chunk = bytes.slice(i, i + 16)
    const hex = [...chunk].map((b) => b.toString(16).padStart(2, '0')).join(' ')
    const ascii = [...chunk].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')
    lines.push(`${i.toString(16).padStart(8, '0')}  ${hex.padEnd(47)}  ${ascii}`)
  }
  if (bytes.length > 64 * 1024) lines.push(`… ${bytes.length - 64 * 1024} more bytes not shown`)
  return lines.join('\n')
}

function KV({ k, v, mono = true, copy }: { k: string; v: string; mono?: boolean; copy?: () => void }): ReactNode {
  return (
    <div className="group grid grid-cols-[120px_1fr] gap-2 border-b border-[var(--surface-line)]/70 py-2 text-xs">
      <div className="text-muted-foreground">{k}</div>
      <div className="flex items-start gap-1">
        <div className={cn('min-w-0 flex-1 break-all select-text', mono && 'font-mono text-[11.5px]')}>{v || '—'}</div>
        {copy && v && (
          <button
            title="Copy"
            aria-label={`Copy ${k}`}
            className="rounded-md p-0.5 opacity-0 group-hover:opacity-100 hover:bg-accent"
            onClick={copy}
          >
            <Copy size={12} />
          </button>
        )}
      </div>
    </div>
  )
}

function BodyView({ msg }: { msg: MessageDto }): ReactNode {
  const [showFull, setShowFull] = useState(false)
  const [binaryView, setBinaryView] = useState<'base64' | 'hex'>('hex')

  const text = msg.bodyKind === 'binary' ? (binaryView === 'hex' ? toHex(msg.body) : msg.body) : msg.body
  const truncated = !showFull && text.length > MAX_BODY_CHARS
  const shown = truncated ? text.slice(0, MAX_BODY_CHARS) : text
  const language = msg.bodyKind === 'json' ? 'json' : msg.bodyKind === 'xml' ? 'xml' : 'text'

  return (
    <div>
      {msg.bodyKind === 'binary' && (
        <div className="mb-2 flex gap-1 text-xs">
          {(['hex', 'base64'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setBinaryView(v)}
              className={cn('rounded-lg px-2 py-0.5', binaryView === v ? 'bg-accent font-semibold' : 'text-muted-foreground')}
            >
              {v === 'hex' ? 'Hex' : 'Base64'}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-[calc(100vh-380px)] min-h-32 overflow-auto rounded-xl bg-[var(--bg)] p-2 shadow-[inset_0_0_0_1px_var(--surface-line)]">
        <Suspense
          fallback={
            <div aria-busy="true" className="space-y-2 p-2">
              {[90, 60, 75, 40, 65].map((w, i) => (
                <Skeleton key={i} className="h-3" style={{ width: `${w}%` }} />
              ))}
            </div>
          }
        >
          <CodeViewer value={shown} language={language} />
        </Suspense>
      </div>
      {truncated && (
        <button className="mt-2 text-xs text-azure hover:underline" onClick={() => setShowFull(true)}>
          Body truncated — show full body ({text.length.toLocaleString()} characters)
        </button>
      )}
    </div>
  )
}

export function MessageDetail(): ReactNode {
  const { entity, subQueue } = useActiveTab()
  const q = useMessages(entity, subQueue)
  const seq = useUi((s) => s.selectedSeq)
  const notify = useUi((s) => s.notify)
  const cloneToSend = useUi((s) => s.cloneToSend)
  const [view, setView] = useState<DetailTab>('body')

  const receive = useUi((s) => s.receive)
  const msg = useMemo(() => {
    const source = receive && receive.entityId === entity?.id && receive.subQueue === subQueue ? receive.messages : flatMessages(q.data)
    return source.find((m) => m.sequenceNumber === seq) ?? null
  }, [q.data, seq, receive, entity?.id, subQueue])

  if (!msg) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 px-8 text-center text-muted-foreground">
        <div className="text-foreground">No message selected</div>
        <div className="text-xs">Select a message in the list to view its body and properties.</div>
      </div>
    )
  }

  const copy = (label: string, text: string) => (): void => {
    void navigator.clipboard.writeText(text)
    notify(`${label} copied`)
  }

  return (
    <div key={msg.sequenceNumber} className="flex h-full min-h-0 animate-in flex-col duration-150 fade-in">
      <div className="px-5 pt-4">
        <div className="flex items-center gap-2">
          <div className="text-base font-semibold">Message details</div>
          <div className="flex-1" />
          <Button size="sm" onClick={copy('Message JSON', JSON.stringify(msg, null, 2))} title="Copy the whole message as JSON">
            <Copy size={12} /> Copy JSON
          </Button>
          <Button
            size="sm"
            onClick={() =>
              cloneToSend({
                body: msg.bodyKind === 'binary' ? '' : msg.body,
                contentType: msg.contentType,
                subject: msg.subject,
                correlationId: msg.correlationId,
                properties: msg.properties
              })
            }
            title="Open the Send dialog pre-filled from this message"
          >
            <CopyPlus size={12} /> Clone to send
          </Button>
        </div>
        <div className="truncate font-mono text-[11px] text-muted-foreground select-text">{msg.messageId}</div>
      </div>

      {msg.deadLetterReason && (
        <div className="mx-4 mt-3">
          <MessageBar tone="error" icon={<AlertCircle size={15} />}>
            <b className="font-semibold">{msg.deadLetterReason}</b>
            {msg.deadLetterDescription && <div className="text-muted-foreground">{msg.deadLetterDescription}</div>}
          </MessageBar>
        </div>
      )}

      <div className="mt-3 flex gap-5 border-b border-[var(--surface-line)] px-5">
        {(
          [
            ['body', 'Message body'],
            ['system', 'System properties'],
            ['app', 'Custom properties']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className={cn(
              'relative h-9 whitespace-nowrap text-xs',
              view === id ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {label}
            {view === id && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-azure underline-in" />}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-5 py-3">
        {view === 'body' && (
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
              <span>
                {msg.contentType || 'no content type'} · {msg.bodyKind} · {msg.sizeBytes.toLocaleString()} B
              </span>
              <div className="flex-1" />
              <Button size="sm" onClick={copy('Body', msg.body)}>
                <Copy size={12} /> Copy body
              </Button>
            </div>
            <BodyView key={msg.sequenceNumber} msg={msg} />
          </div>
        )}
        {view === 'system' && (
          <div>
            <KV k="Sequence number" v={msg.sequenceNumber} copy={copy('Sequence number', msg.sequenceNumber)} />
            <KV k="Message ID" v={msg.messageId} copy={copy('Message ID', msg.messageId)} />
            <KV k="Correlation ID" v={msg.correlationId} copy={copy('Correlation ID', msg.correlationId)} />
            <KV k="Subject" v={msg.subject} mono={false} />
            <KV k="Content type" v={msg.contentType} />
            <KV k="State" v={msg.state} />
            <KV k="Enqueued time" v={msg.enqueuedTime} />
            {msg.scheduledEnqueueTime && <KV k="Scheduled for" v={msg.scheduledEnqueueTime} />}
            {msg.lockedUntil && <KV k="Locked until" v={msg.lockedUntil} />}
            <KV k="Delivery count" v={String(msg.deliveryCount)} />
            <KV k="Size" v={`${msg.sizeBytes} bytes`} />
          </div>
        )}
        {view === 'app' &&
          (Object.keys(msg.properties).length === 0 ? (
            <div className="py-4 text-xs text-muted-foreground">This message has no custom properties.</div>
          ) : (
            <div>
              {Object.entries(msg.properties).map(([k, v]) => (
                <KV key={k} k={k} v={v} copy={copy(k, v)} />
              ))}
            </div>
          ))}
      </div>
    </div>
  )
}
