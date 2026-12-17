import { Choice } from '@renderer/components/choice'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Send } from 'lucide-react'
import { Button, MessageBar } from '@renderer/components/ui/glass'
import { Input } from '@renderer/components/ui/input'
import { Switch } from '@renderer/components/ui/switch'
import { Textarea } from '@renderer/components/ui/textarea'
import { DateTimePicker } from '@renderer/components/date-time-picker'
import { Field, Modal } from '@renderer/components/ui/modal'
import { useActiveTab } from '@renderer/hooks/use-data'
import { ApiError, call } from '@renderer/lib/api'
import type { SendDraft } from '@renderer/lib/types'
import { useUi } from '@renderer/stores/ui-store'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { useDesigner } from '@renderer/stores/designer-store'
import { messagesOfTopic, type Message } from '@shared/topology/model'
import { template } from '@shared/topology/schema-tools'
import { expandBody } from '@shared/topology/placeholders'

const JsonEditor = lazy(() => import('@renderer/components/json-editor'))

function parseProps(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const i = line.indexOf('=')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

export interface SendTarget {
  kind: 'queue' | 'topic'
  name: string
}

/**
 * Fields and buttons shared by the dialog and the graph's side pane. It mounts only while one of
 * them is open, so clone-to-send drafts seed fresh state each time.
 */
export function SendForm({
  draft,
  target,
  entityId,
  closeOnSent
}: {
  draft: SendDraft | null
  target: SendTarget
  /** entity shown as busy while sending */
  entityId: string | undefined
  closeOnSent: boolean
}): ReactNode {
  const setOpen = useUi((s) => s.setSendOpen)
  const notify = useUi((s) => s.notify)
  const connectionId = useUi((s) => s.connectionId)
  const qc = useQueryClient()

  const [body, setBody] = useState(draft?.body ?? '{\n  "hello": "service bus"\n}')
  const [contentType, setContentType] = useState(draft?.contentType ?? 'application/json')
  const [subject, setSubject] = useState(draft?.subject ?? '')
  const [messageId, setMessageId] = useState('')
  const [correlationId, setCorrelationId] = useState(draft?.correlationId ?? '')
  const [sessionId, setSessionId] = useState('')
  const [props, setProps] = useState(
    draft
      ? Object.entries(draft.properties)
          .map(([k, v]) => `${k}=${v}`)
          .join('\n')
      : ''
  )
  const [copies, setCopies] = useState('1')
  const [scheduled, setScheduled] = useState(false)
  const [when, setWhen] = useState('')

  // message contracts from the Topology Designer, for templates, completion and validation
  const design = useDesigner((s) => s.topology)
  const topic = target.kind === 'topic' ? design.topics.find((t) => t.name.toLowerCase() === target.name.toLowerCase()) : undefined
  const contracts = topic ? messagesOfTopic(design, topic.id) : []
  const contract = contracts.find((m) => m.name === subject)

  const applyContract = (message: Message): void => {
    setSubject(message.name)
    setContentType('application/json')
    setBody(message.example?.trim() ? expandBody(message.example) : JSON.stringify(template(message.payloadSchema), null, 2))
    // application properties that rules filter on for this subject
    const wanted = design.subscriptions
      .filter((s) => s.topicId === topic?.id)
      .flatMap((s) => s.rules)
      .flatMap((r) => (r.type === 'correlation' && r.subject === message.name ? Object.entries(r.properties ?? {}) : []))
    if (wanted.length)
      setProps(
        Object.entries(Object.fromEntries(wanted))
          .map(([k, v]) => `${k}=${v}`)
          .join('\n')
      )
  }

  const send = useMutation({
    mutationKey: ['entity-op', entityId],
    mutationFn: () => {
      // {uuid} and friends become real values; every copy of one send shares them
      const expanded = contentType.includes('json') ? expandBody(body) : body
      // a message designed with a session ID field takes it from the payload unless one is typed
      let session = sessionId.trim()
      if (!session && contract?.sessionIdField) {
        try {
          const found = (JSON.parse(expanded) as Record<string, unknown>)[contract.sessionIdField]
          if (found !== undefined && found !== null) session = String(found)
        } catch {
          // not JSON: send without
        }
      }
      return call('messages:send', {
        connectionId: connectionId as string,
        target,
        message: {
          body: expanded,
          ...(contentType ? { contentType } : {}),
          ...(subject ? { subject } : {}),
          ...(messageId ? { messageId } : {}),
          ...(correlationId ? { correlationId } : {}),
          ...(session ? { sessionId: session } : {}),
          properties: parseProps(props)
        },
        copies: Math.max(1, Number(copies) || 1),
        ...(scheduled && when ? { scheduledEnqueueTimeUtc: new Date(when).toISOString() } : {})
      })
    },
    onSuccess: async (res) => {
      notify(`${scheduled ? 'Scheduled' : 'Sent'} ${res.sent} message(s) to ${target.name}`)
      if (closeOnSent) setOpen(false)
      await qc.invalidateQueries({ queryKey: ['messages'] })
      await qc.invalidateQueries({ queryKey: ['entities'] })
    }
  })

  const error = send.error instanceof ApiError ? send.error.detail.message : send.error ? 'Unexpected error' : null

  return (
    <>
      <div className="mt-4 space-y-3">
        {contracts.length > 0 && (
          <Field label="Message from design" hint="Fills subject and body from the Topology Designer.">
            <Choice
              label="Message from design"
              value={contract?.id ?? ''}
              onChange={(id) => {
                const message = contracts.find((m) => m.id === id)
                if (message) applyContract(message)
              }}
              options={[{ value: '', label: 'Free-form' }, ...contracts.map((m) => ({ value: m.id, label: m.name }))]}
            />
          </Field>
        )}
        <Field
          label="Body"
          {...(contract ? { hint: 'Ctrl+Space suggests fields. Schema problems are underlined but do not block sending.' } : {})}
        >
          {contract ? (
            <Suspense fallback={<Skeleton className="h-36 w-full" />}>
              <JsonEditor label="Message body" placeholders value={body} onChange={setBody} schema={contract.payloadSchema} />
            </Suspense>
          ) : (
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={7}
              spellCheck={false}
              className="text-xs resize-none font-mono text-[11.5px] leading-5"
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Content type">
            <Input className="text-xs" value={contentType} onChange={(e) => setContentType(e.target.value)} />
          </Field>
          <Field label="Subject">
            <Input className="text-xs" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="OrderCreated" />
          </Field>
          <Field label="Message ID">
            <Input className="text-xs" value={messageId} onChange={(e) => setMessageId(e.target.value)} placeholder="auto-generated" />
          </Field>
          <Field label="Correlation ID">
            <Input className="text-xs" value={correlationId} onChange={(e) => setCorrelationId(e.target.value)} />
          </Field>
          <Field label="Session ID">
            <Input
              className="text-xs"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              placeholder={contract?.sessionIdField ? `from ${contract.sessionIdField}` : 'only for sessions'}
            />
          </Field>
        </div>
        <Field label="Custom properties" hint="One key=value per line.">
          <Textarea
            className="text-xs resize-none font-mono text-[11.5px]"
            rows={2}
            value={props}
            onChange={(e) => setProps(e.target.value)}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs">
            Copies
            <Input className="text-xs w-16" value={copies} onChange={(e) => setCopies(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-xs">
            <Switch checked={scheduled} onCheckedChange={setScheduled} />
            Schedule enqueue time
          </label>
          {scheduled && <DateTimePicker value={when} onChange={setWhen} />}
        </div>
        {error && (
          <MessageBar tone="error" icon={<AlertCircle size={15} />}>
            {error}
          </MessageBar>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        {closeOnSent && <Button onClick={() => setOpen(false)}>Cancel</Button>}
        <Button variant="primary" loading={send.isPending} disabled={scheduled && !when} onClick={() => send.mutate()}>
          {!send.isPending && <Send size={14} />} {send.isPending ? 'Sending…' : scheduled ? 'Schedule' : 'Send'}
        </Button>
      </div>
    </>
  )
}

export function SendDialog(): ReactNode {
  const open = useUi((s) => s.sendOpen)
  const draft = useUi((s) => s.sendDraft)
  // on the topology graph the same form lives in a side pane instead
  const graphOpen = useUi((s) => s.graphOpen)
  return open && !graphOpen ? <EntitySendDialog draft={draft} /> : null
}

function EntitySendDialog({ draft }: { draft: SendDraft | null }): ReactNode {
  const setOpen = useUi((s) => s.setSendOpen)
  const { entity } = useActiveTab()
  const target: SendTarget | null =
    entity?.ref?.kind === 'subscription'
      ? { kind: 'topic', name: entity.ref.topic }
      : entity?.ref
        ? { kind: 'queue', name: entity.ref.name }
        : null
  if (!target) return null
  return (
    <Modal title="Send message" subtitle={`to ${target.name}${target.kind === 'topic' ? ' (topic)' : ''}`} onClose={() => setOpen(false)}>
      <SendForm draft={draft} target={target} entityId={entity?.id} closeOnSent />
    </Modal>
  )
}
