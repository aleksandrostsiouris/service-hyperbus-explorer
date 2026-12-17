import { Choice } from '@renderer/components/choice'
import { lazy, Suspense, useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Inbox, Plus, Trash2, Wand2 } from 'lucide-react'
import { needsSession, type Message, type Rule, type Subscription, type Topic, type Topology } from '@shared/topology/model'
import { schemaProblems } from '@shared/topology/json-schema'
import { inferSchema } from '@shared/topology/schema-tools'
import { parseExample, PRIMITIVES } from '@shared/topology/placeholders'
import { DurationField } from '@renderer/components/duration-field'
import { Button } from '@renderer/components/ui/glass'
import { Input } from '@renderer/components/ui/input'
import { Field } from '@renderer/components/ui/modal'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Switch } from '@renderer/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Textarea } from '@renderer/components/ui/textarea'
import { useDesigner } from '@renderer/stores/designer-store'
import { addElement, addSubjectRules, nameTaken, remove } from './actions'

const JsonEditor = lazy(() => import('@renderer/components/json-editor'))

/** Actions in the properties panel use shadcn's default (solid accent) button. */
const ActionButton = (props: ComponentProps<typeof Button>): ReactNode => <Button variant="primary" size="sm" {...props} />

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

/** A labelled on/off switch. */
function Check({
  label,
  checked,
  onChange,
  hint
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  hint?: string
}): ReactNode {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="min-w-0 text-xs">
        {label}
        {hint && <div className="text-[11px] text-muted">{hint}</div>}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

/** A titled block, set apart by a rule above it. */
function Section({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <section className="mt-5 space-y-2 border-t pt-4">
      <div className="text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</div>
      {children}
    </section>
  )
}

/** Messages as a toggle group: on means chosen. */
function MessageToggles({
  label,
  messages,
  value,
  onChange
}: {
  label: string
  messages: Message[]
  value: string[]
  onChange: (ids: string[]) => void
}): ReactNode {
  return (
    <ToggleGroup
      type="multiple"
      variant="outline"
      size="sm"
      spacing={1}
      aria-label={label}
      className="w-full flex-wrap justify-start"
      value={value}
      onValueChange={onChange}
    >
      {messages.map((m) => (
        <ToggleGroupItem
          key={m.id}
          value={m.id}
          className="text-xs data-[state=on]:border-azure/60 data-[state=on]:bg-azure/15 data-[state=on]:text-azure"
        >
          {m.name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function EventChecks({ topic }: { topic: Topic }): ReactNode {
  const messages = useDesigner((s) => s.topology.messages)
  if (!messages.length) {
    return (
      <ActionButton size="sm" onClick={() => addElement('message')}>
        <Plus size={13} /> Define a message
      </ActionButton>
    )
  }
  return (
    <MessageToggles
      label="Messages this publisher sends"
      messages={messages}
      value={topic.messageIds}
      onChange={(ids) =>
        edit('', (t) => {
          const x = t.topics.find((o) => o.id === topic.id)
          if (x) x.messageIds = ids
        })
      }
    />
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
      <Field label="Default time to live" hint="How long a message stays before it expires.">
        <DurationField
          label="Default time to live"
          units={['d', 'h', 'm', 's']}
          value={topic.defaultMessageTimeToLive}
          onChange={(v) => set('defaultMessageTimeToLive', v)}
        />
      </Field>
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
      <Section title="Publishes">
        <EventChecks topic={topic} />
      </Section>
      <Section title="Subscribers">
        {subs.length === 0 && <div className="text-[11px] text-muted">No subscribers yet.</div>}
        <div className="space-y-1">
          {subs.map((s) => (
            <button
              key={s.id}
              className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs hover:bg-[var(--glass-hover)]"
              onClick={() => useDesigner.getState().select({ kind: 'subscription', id: s.id })}
            >
              <span className="flex size-5 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-500">
                <Inbox size={12} />
              </span>
              {s.name}
            </button>
          ))}
        </div>
        <ActionButton size="sm" onClick={() => addElement('subscription', { topicId: topic.id })}>
          <Plus size={13} /> Add subscriber
        </ActionButton>
      </Section>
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
      <Choice
        label="Filter type"
        value={rule.type}
        onChange={(type) =>
          update('type', (r) => (type === 'sql' ? { name: r.name, type: 'sql', expression: '' } : { name: r.name, type: 'correlation' }))
        }
        options={[
          { value: 'correlation', label: 'Correlation filter' },
          { value: 'sql', label: 'SQL filter (advanced)' }
        ]}
      />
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

/** The name is only stored while no other subscriber of the same publisher has it. */
function SubscriberName({ sub }: { sub: Subscription }): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const [text, setText] = useState(sub.name)
  const [seen, setSeen] = useState(sub.name)
  // undo/redo and load change the name underneath
  if (seen !== sub.name) {
    setSeen(sub.name)
    setText(sub.name)
  }
  const taken = sub.topicId !== '' && nameTaken(topology, sub.topicId, text, sub.id)
  return (
    <div className="space-y-1">
      <TextField
        label="Name"
        value={text}
        onChange={(name) => {
          setText(name)
          if (sub.topicId && nameTaken(topology, sub.topicId, name, sub.id)) return
          setSeen(name)
          edit(`${sub.id}.name`, (t) => {
            const s = t.subscriptions.find((x) => x.id === sub.id)
            if (s) s.name = name
          })
        }}
      />
      {taken && (
        <div role="alert" className="text-[11px] text-danger">
          This publisher already has a subscriber named “{text.trim()}”.
        </div>
      )}
    </div>
  )
}

function SubscriptionForm({ sub }: { sub: Subscription }): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const { topics, messages } = topology
  const set = <K extends keyof Subscription>(field: K, value: Subscription[K]): void =>
    edit(`${sub.id}.${field}`, (t) => {
      const s = t.subscriptions.find((x) => x.id === sub.id)
      if (s) s[field] = value
    })
  const subscribed = messages.filter((m) => sub.rules.some((r) => r.type === 'correlation' && r.subject === m.name))
  return (
    <>
      <Field label="Publisher">
        <Choice
          label="Publisher"
          value={sub.topicId}
          onChange={(id) => set('topicId', id)}
          options={[
            { value: '', label: 'Not connected' },
            // a publisher that already has a subscriber with this name cannot take this one
            ...topics
              .filter((t) => t.id === sub.topicId || !nameTaken(topology, t.id, sub.name, sub.id))
              .map((t) => ({ value: t.id, label: t.name }))
          ]}
        />
      </Field>
      <SubscriberName sub={sub} />
      <Field label="Lock duration" hint="Between 1 second and 5 minutes.">
        <DurationField label="Lock duration" units={['m', 's']} value={sub.lockDuration} onChange={(v) => set('lockDuration', v)} />
      </Field>
      <TextField
        label="Max deliveries"
        value={String(sub.maxDeliveryCount)}
        onChange={(v) => set('maxDeliveryCount', Number(v.replace(/\D/g, '')))}
      />
      <Check
        label="Requires sessions"
        hint="Every message needs a session ID, chosen on the message."
        checked={sub.requiresSession}
        onChange={(v) => set('requiresSession', v)}
      />
      <Check label="Dead-letter on expiry" checked={sub.deadLetterOnExpiry} onChange={(v) => set('deadLetterOnExpiry', v)} />

      {messages.length > 0 && (
        <Section title="Select Events">
          <MessageToggles
            label="Events this subscriber receives"
            messages={messages}
            value={subscribed.map((m) => m.id)}
            onChange={(ids) => {
              const chosen = messages.filter((m) => ids.includes(m.id)).map((m) => m.name)
              // switching one off drops its subject rules; switching one on adds one
              const dropped = subscribed.filter((m) => !chosen.includes(m.name)).map((m) => m.name)
              if (dropped.length)
                edit('', (t) => {
                  const x = t.subscriptions.find((o) => o.id === sub.id)
                  if (x) x.rules = x.rules.filter((r) => !(r.type === 'correlation' && r.subject && dropped.includes(r.subject)))
                })
              addSubjectRules(
                sub.id,
                chosen.filter((n) => !subscribed.some((m) => m.name === n))
              )
            }}
          />
        </Section>
      )}
      <Section title="Events (Rules), any one matches">
        {sub.rules.length === 0 && <div className="text-[11px] text-muted">No rules: receives every event from the publisher.</div>}
        {sub.rules.map((rule, i) => (
          <RuleCard key={i} sub={sub} rule={rule} index={i} />
        ))}
        <ActionButton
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
        </ActionButton>
      </Section>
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
    <Section title="Example payload">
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
      <ActionButton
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
      </ActionButton>
    </Section>
  )
}

function SessionField({ message }: { message: Message }): ReactNode {
  const topology = useDesigner((s) => s.topology)
  const properties = message.payloadSchema['properties']
  const fields = typeof properties === 'object' && properties ? Object.keys(properties) : []
  const missing = !message.sessionIdField && needsSession(topology, message)
  return (
    <Section title="Session">
      <Field
        label="Session Id"
        hint="The payload property sent as the session ID. Needed when a subscriber that receives this message requires sessions."
      >
        <Choice
          label="Session Id"
          value={message.sessionIdField ?? ''}
          onChange={(field) =>
            edit('', (t) => {
              const m = t.messages.find((x) => x.id === message.id)
              if (!m) return
              if (field) m.sessionIdField = field
              else delete m.sessionIdField
            })
          }
          options={[
            { value: '', label: 'None' },
            ...(message.sessionIdField && !fields.includes(message.sessionIdField)
              ? [{ value: message.sessionIdField, label: message.sessionIdField }]
              : []),
            ...fields.map((f) => ({ value: f, label: f }))
          ]}
        />
      </Field>
      {missing && (
        <div role="alert" className="text-[11px] text-danger">
          A subscriber that requires sessions receives this message, so pick the field that holds the session ID.
        </div>
      )}
    </Section>
  )
}

function MessageForm({ message }: { message: Message }): ReactNode {
  const topology = useDesigner((x) => x.topology)
  // a message a session subscriber receives must have one, so it comes first
  const sessionFirst = needsSession(topology, message)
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
        label="Name (Subject)"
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
      {sessionFirst && <SessionField message={message} />}
      <ExampleField message={message} />
      <Section title="Payload JSON Schema">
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
      </Section>
      {!sessionFirst && <SessionField message={message} />}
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
