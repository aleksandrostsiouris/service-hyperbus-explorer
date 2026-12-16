import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Plus, Trash2, Wand2 } from 'lucide-react'
import type { Message, Rule, Subscription, Topic, Topology } from '@shared/topology/model'
import { schemaProblems } from '@shared/topology/json-schema'
import { inferSchema } from '@shared/topology/schema-tools'
import { parseExample, PRIMITIVES } from '@shared/topology/placeholders'
import { Button } from '@renderer/components/ui/glass'
import { Input } from '@renderer/components/ui/input'
import { Field } from '@renderer/components/ui/modal'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Textarea } from '@renderer/components/ui/textarea'
import { useDesigner } from '@renderer/stores/designer-store'
import { addElement, addSubjectRules, remove } from './actions'

const JsonEditor = lazy(() => import('@renderer/components/json-editor'))

const SELECT = 'h-8 w-full rounded-lg border bg-background px-2 text-xs'

function edit(key: string, apply: (t: Topology) => void): void {
  useDesigner.getState().change(apply, key)
}

function TextField({
  label,
  value,
  onChange,
  hint,
  placeholder
}: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: string
  placeholder?: string
}): ReactNode {
  return (
    <Field label={label} {...(hint ? { hint } : {})}>
      <Input aria-label={label} className="text-xs" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }): ReactNode {
  return (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--azure)]" />
      {label}
    </label>
  )
}

function EventChecks({ topic }: { topic: Topic }): ReactNode {
  const messages = useDesigner((s) => s.topology.messages)
  if (!messages.length) {
    return (
      <Button size="sm" onClick={() => addElement('message')}>
        <Plus size={13} /> Define a message
      </Button>
    )
  }
  return (
    <div className="space-y-1">
      {messages.map((m) => (
        <Check
          key={m.id}
          label={m.name}
          checked={topic.messageIds.includes(m.id)}
          onChange={(on) =>
            edit('', (t) => {
              const x = t.topics.find((o) => o.id === topic.id)
              if (x) x.messageIds = on ? [...x.messageIds, m.id] : x.messageIds.filter((id) => id !== m.id)
            })
          }
        />
      ))}
    </div>
  )
}

function TopicForm({ topic }: { topic: Topic }): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const set = (field: 'name' | 'defaultMessageTimeToLive', value: string): void =>
    edit(`${topic.id}.${field}`, (t) => {
      const x = t.topics.find((o) => o.id === topic.id)
      if (x) x[field] = value
    })
  const subs = topology.subscriptions.filter((s) => s.topicId === topic.id)
  return (
    <>
      <TextField label="Name" value={topic.name} onChange={(v) => set('name', v)} />
      <TextField
        label="Default time to live"
        value={topic.defaultMessageTimeToLive}
        onChange={(v) => set('defaultMessageTimeToLive', v)}
        hint="ISO 8601, for example P14D or PT1H."
      />
      <Check
        label="Duplicate detection"
        checked={topic.duplicateDetection}
        onChange={(v) =>
          edit('', (t) => {
            const x = t.topics.find((o) => o.id === topic.id)
            if (x) x.duplicateDetection = v
          })
        }
      />
      <div className="text-xs font-semibold">Publishes</div>
      <EventChecks topic={topic} />
      <div className="text-xs font-semibold">Subscribers</div>
      {subs.map((s) => (
        <button
          key={s.id}
          className="block text-xs text-azure"
          onClick={() => useDesigner.getState().select({ kind: 'subscription', id: s.id })}
        >
          {s.name}
        </button>
      ))}
      <Button size="sm" onClick={() => addElement('subscription', { topicId: topic.id })}>
        <Plus size={13} /> Add subscriber
      </Button>
    </>
  )
}

const toLines = (properties: Record<string, string> | undefined): string =>
  Object.entries(properties ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')

const fromLines = (text: string): Record<string, string> =>
  Object.fromEntries(
    text
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
  )

function RuleCard({ sub, rule, index }: { sub: Subscription; rule: Rule; index: number }): ReactNode {
  const messages = useDesigner((s) => s.topology.messages)
  const update = (field: string, next: (r: Rule) => Rule): void =>
    edit(`${sub.id}.${index}.${field}`, (t) => {
      const s = t.subscriptions.find((x) => x.id === sub.id)
      const current = s?.rules[index]
      if (s && current) s.rules[index] = next(current)
    })
  return (
    <div className="space-y-2 rounded-lg border p-2">
      <div className="flex items-center gap-2">
        <Input
          aria-label="Rule name"
          className="h-7 text-xs"
          value={rule.name}
          onChange={(e) => update('name', (r) => ({ ...r, name: e.target.value }))}
        />
        <button
          aria-label={`Remove rule ${rule.name}`}
          onClick={() => edit('', (t) => void t.subscriptions.find((x) => x.id === sub.id)?.rules.splice(index, 1))}
        >
          <Trash2 size={13} className="text-muted" />
        </button>
      </div>
      <select
        aria-label="Filter type"
        className={SELECT}
        value={rule.type}
        onChange={(e) =>
          update('type', (r) =>
            e.target.value === 'sql' ? { name: r.name, type: 'sql', expression: '' } : { name: r.name, type: 'correlation' }
          )
        }
      >
        <option value="correlation">Correlation filter</option>
        <option value="sql">SQL filter (advanced)</option>
      </select>
      {rule.type === 'sql' ? (
        <Textarea
          aria-label="SQL expression"
          className="resize-none font-mono text-[11.5px]"
          rows={3}
          spellCheck={false}
          value={rule.expression}
          placeholder="sys.Label = 'OrderCreated'"
          onChange={(e) => update('sql', (r) => ({ ...r, type: 'sql', expression: e.target.value }))}
        />
      ) : (
        <>
          <Input
            aria-label="Subject"
            list="designer-subjects"
            className="h-7 text-xs"
            placeholder="Subject"
            value={rule.subject ?? ''}
            onChange={(e) => update('subject', (r) => ({ ...r, type: 'correlation', subject: e.target.value }))}
          />
          <datalist id="designer-subjects">
            {messages.map((m) => (
              <option key={m.id} value={m.name} />
            ))}
          </datalist>
          <Textarea
            // committed on blur, so half-typed lines are not thrown away; keyed to follow undo
            key={toLines(rule.properties)}
            aria-label="Application properties"
            className="resize-none font-mono text-[11.5px]"
            rows={2}
            spellCheck={false}
            placeholder="property=value (all must match)"
            defaultValue={toLines(rule.properties)}
            onBlur={(e) => {
              const properties = fromLines(e.target.value)
              if (toLines(properties) !== toLines(rule.properties)) update('properties', (r) => ({ ...r, type: 'correlation', properties }))
            }}
          />
        </>
      )}
    </div>
  )
}

function SubscriptionForm({ sub }: { sub: Subscription }): ReactNode {
  const topics = useDesigner((s) => s.topology.topics)
  const messages = useDesigner((s) => s.topology.messages)
  const [picked, setPicked] = useState<string[]>([])
  const set = <K extends keyof Subscription>(field: K, value: Subscription[K]): void =>
    edit(`${sub.id}.${field}`, (t) => {
      const s = t.subscriptions.find((x) => x.id === sub.id)
      if (s) s[field] = value
    })
  const addable = messages.filter((m) => !sub.rules.some((r) => r.type === 'correlation' && r.subject === m.name))
  return (
    <>
      <Field label="Publisher">
        <select aria-label="Publisher" className={SELECT} value={sub.topicId} onChange={(e) => set('topicId', e.target.value)}>
          <option value="">Not connected</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <TextField label="Name" value={sub.name} onChange={(v) => set('name', v)} />
      <div className="grid grid-cols-2 gap-2">
        <TextField label="Lock duration" value={sub.lockDuration} onChange={(v) => set('lockDuration', v)} />
        <TextField
          label="Max deliveries"
          value={String(sub.maxDeliveryCount)}
          onChange={(v) => set('maxDeliveryCount', Number(v.replace(/\D/g, '')))}
        />
      </div>
      <Check label="Requires sessions" checked={sub.requiresSession} onChange={(v) => set('requiresSession', v)} />
      <Check label="Dead-letter on expiry" checked={sub.deadLetterOnExpiry} onChange={(v) => set('deadLetterOnExpiry', v)} />

      <div className="text-xs font-semibold">Events (Rules), any one matches</div>
      {sub.rules.length === 0 && <div className="text-[11px] text-muted">No rules: receives every event from the publisher.</div>}
      {sub.rules.map((rule, i) => (
        <RuleCard key={i} sub={sub} rule={rule} index={i} />
      ))}
      {addable.length > 0 && (
        <div className="space-y-1 rounded-lg border border-dashed p-2">
          <div className="text-[11px] text-muted">Add events</div>
          {addable.map((m) => (
            <Check
              key={m.id}
              label={m.name}
              checked={picked.includes(m.name)}
              onChange={(on) => setPicked(on ? [...picked, m.name] : picked.filter((n) => n !== m.name))}
            />
          ))}
          <Button
            size="sm"
            disabled={!picked.some((n) => addable.some((m) => m.name === n))}
            onClick={() => {
              addSubjectRules(sub.id, picked)
              setPicked([])
            }}
          >
            <Plus size={13} /> Add events
          </Button>
        </div>
      )}
      <Button
        size="sm"
        onClick={() =>
          edit(
            '',
            (t) =>
              void t.subscriptions.find((x) => x.id === sub.id)?.rules.push({ name: `rule-${sub.rules.length + 1}`, type: 'correlation' })
          )
        }
      >
        <Plus size={13} /> Empty rule
      </Button>
    </>
  )
}

function ExampleField({ message }: { message: Message }): ReactNode {
  const example = message.example ?? ''
  let parsed: { value: unknown } | null = null
  let problem: string | null = null
  if (example.trim()) {
    try {
      parsed = { value: parseExample(example) }
    } catch (err) {
      problem = (err as Error).message
    }
  }
  return (
    <>
      <div className="text-xs font-semibold">Example payload</div>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <JsonEditor
          label={`Example of ${message.id}`}
          placeholders
          value={example}
          onChange={(next) => {
            if (next === example) return
            edit(`${message.id}.example`, (t) => {
              const m = t.messages.find((x) => x.id === message.id)
              if (m) m.example = next
            })
          }}
        />
      </Suspense>
      {problem && <div className="text-[11px] break-words text-danger">{problem}</div>}
      <div className="text-[11px] text-muted">
        Type <code>{'{u'}</code> or press Ctrl+Space for{' '}
        {Object.keys(PRIMITIVES)
          .map((name) => `{${name}}`)
          .join(' ')}
      </div>
      <Button
        size="sm"
        disabled={!parsed}
        title="Replaces the schema below (undo with Ctrl+Z)"
        onClick={() =>
          edit('', (t) => {
            const m = t.messages.find((x) => x.id === message.id)
            if (m && parsed) m.payloadSchema = inferSchema(parsed.value)
          })
        }
      >
        <Wand2 size={13} /> Generate schema
      </Button>
    </>
  )
}

function MessageForm({ message }: { message: Message }): ReactNode {
  const stored = JSON.stringify(message.payloadSchema, null, 2)
  const [text, setText] = useState(stored)
  const [seen, setSeen] = useState(stored)
  // undo/redo and load change the model underneath the editor
  if (seen !== stored) {
    setSeen(stored)
    setText(stored)
  }

  let problem: string | null
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) problem = 'The schema must be a JSON object.'
    else problem = schemaProblems(value)[0] ?? null
  } catch (err) {
    problem = (err as Error).message
  }

  return (
    <>
      <TextField
        label="Name (also the subject)"
        value={message.name}
        onChange={(name) =>
          edit(`${message.id}.name`, (t) => {
            const m = t.messages.find((x) => x.id === message.id)
            if (!m) return
            // the name is the subject, so rules follow a rename
            for (const s of t.subscriptions) {
              for (const r of s.rules) if (r.type === 'correlation' && m.name && r.subject === m.name) r.subject = name
            }
            m.name = name
          })
        }
      />
      <ExampleField message={message} />
      <div className="text-xs font-semibold">Payload JSON Schema</div>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <JsonEditor
          label={`Schema of ${message.id}`}
          value={text}
          onChange={(next) => {
            setText(next)
            try {
              const value: unknown = JSON.parse(next)
              if (typeof value !== 'object' || value === null || Array.isArray(value)) return
              if (JSON.stringify(value, null, 2) === stored) return
              // remember what we are about to store, so the editor keeps the user's formatting
              setSeen(JSON.stringify(value, null, 2))
              edit(`${message.id}.schema`, (t) => {
                const m = t.messages.find((x) => x.id === message.id)
                if (m) m.payloadSchema = value as Record<string, unknown>
              })
            } catch {
              // keep typing; the model updates once the text is valid JSON
            }
          }}
        />
      </Suspense>
      {problem && (
        <div role="alert" className="text-[11px] break-words text-danger">
          {problem}
        </div>
      )}
    </>
  )
}

export function Properties(): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const selection = useDesigner((s) => s.selection)

  let title = 'Topology'
  let form: ReactNode = (
    <>
      <TextField label="Name" value={topology.name} onChange={(name) => edit('topology.name', (t) => void (t.name = name))} />
      <p className="text-[11px] text-muted">
        Connect publisher → subscriber by dragging between the dots, or pick the publisher in a subscriber’s properties.
      </p>
    </>
  )

  if (selection) {
    const { id } = selection
    const topic = topology.topics.find((x) => x.id === id)
    const sub = topology.subscriptions.find((x) => x.id === id)
    const message = topology.messages.find((x) => x.id === id)
    if (topic) [title, form] = ['Publisher', <TopicForm key={id} topic={topic} />]
    else if (sub) [title, form] = ['Subscriber', <SubscriptionForm key={id} sub={sub} />]
    else if (message) [title, form] = ['Message', <MessageForm key={id} message={message} />]
  }

  return (
    <aside aria-label="Properties" className="flex w-80 shrink-0 flex-col border-l border-[var(--surface-line)] bg-[var(--surface)]">
      <div className="flex items-center gap-2 border-b border-[var(--surface-line)] px-4 py-2.5">
        <div className="text-[13px] font-semibold">{title}</div>
        <div className="flex-1" />
        {selection && (
          <button
            title="Delete (Del)"
            aria-label="Delete"
            onClick={() => remove(selection)}
            className="squircle flex size-7 items-center justify-center rounded-lg hover:bg-[var(--glass-hover)]"
          >
            <Trash2 size={14} className="text-danger" />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-4">{form}</div>
    </aside>
  )
}
