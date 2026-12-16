// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Parser } from '@asyncapi/parser'
import { describe, expect, it } from 'vitest'
import { toAsyncApi } from './asyncapi'
import { instanceProblems, schemaProblems } from './json-schema'
import { inferSchema } from './schema-tools'
import { bicepString, toBicep } from './bicep'
import { emptyTopology, parseDesign, serializeDesign, type Rule, type Subscription, type Topology } from './model'
import { validate } from './validate'

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 's1',
  topicId: 't1',
  name: 'erp',
  maxDeliveryCount: 10,
  lockDuration: 'PT1M',
  requiresSession: false,
  deadLetterOnExpiry: true,
  rules: [
    { name: 'OrderCreated', type: 'correlation', subject: 'OrderCreated' },
    { name: 'OrderCancelled', type: 'correlation', subject: 'OrderCancelled' }
  ],
  ...over
})

const crm = (): Topology => ({
  ...emptyTopology(),
  name: 'CRM',
  topics: [{ id: 't1', name: 'crm-events', defaultMessageTimeToLive: 'P14D', duplicateDetection: true, messageIds: ['m1', 'm2'] }],
  subscriptions: [sub()],
  messages: [
    { id: 'm1', name: 'OrderCreated', payloadSchema: { type: 'object', properties: { orderId: { type: 'string' } } } },
    { id: 'm2', name: 'OrderCancelled', payloadSchema: { type: 'object' } }
  ]
})

/** 50 rules and every awkward character the exporters must escape. */
const awkward = (): Topology => {
  const t = crm()
  const rules: Rule[] = Array.from({ length: 48 }, (_, i) => ({ name: `rule-${i}`, type: 'correlation', subject: `Subject${i}` }))
  rules.push(
    { name: 'quotes', type: 'sql', expression: "note = 'it''s ${not} interpolated' AND path = 'a\\b'\nAND 1=1" },
    { name: 'props', type: 'correlation', properties: { "we'ird ${key}": 'tab\there "quoted" # : { }' } }
  )
  t.name = 'Awkward: "names" # {x}\nsecond line'
  t.subscriptions.push(sub({ id: 's2', name: 'all.of_them', rules }))
  return t
}

const errors = (t: Topology): string[] =>
  validate(t)
    .filter((i) => i.level === 'error')
    .map((i) => i.message)
const warnings = (t: Topology): string[] =>
  validate(t)
    .filter((i) => i.level === 'warning')
    .map((i) => i.message)

describe('validate', () => {
  it('accepts the CRM example', () => {
    expect(validate(crm())).toEqual([])
  })

  it('reports missing, duplicate and illegal names', () => {
    const t = crm()
    t.topics.push({ ...t.topics[0]!, id: 't2', name: 'CRM-events' }, { ...t.topics[0]!, id: 't3', name: '' })
    t.subscriptions.push(sub({ id: 's2', name: '-bad-' }), sub({ id: 's3', name: 'x'.repeat(51) }))
    const found = errors(t).join('\n')
    expect(found).toContain('Duplicate publisher name')
    expect(found).toContain('Publisher has no name')
    expect(found).toContain('"-bad-"')
    expect(found).toContain('x'.repeat(51))
  })

  it('reports orphans, empty rules, bad durations and schemas', () => {
    const t = crm()
    t.subscriptions.push(sub({ id: 's2', topicId: '', name: 'lost', lockDuration: 'PT6M', rules: [{ name: 'r', type: 'correlation' }] }))
    t.topics[0]!.defaultMessageTimeToLive = '14 days'
    t.messages[0]!.payloadSchema = { type: 'nonsense' }
    const found = errors(t).join('\n')
    expect(found).toContain('not connected')
    expect(found).toContain('is empty')
    expect(found).toContain('lock duration')
    expect(found).toContain('time to live')
    expect(found).toContain('invalid JSON Schema')
  })

  it('enforces the SQL length limit', () => {
    const t = crm()
    t.subscriptions[0]!.rules = [{ name: 'long', type: 'sql', expression: 'a'.repeat(1025) }]
    expect(errors(t).join()).toContain('1,024')
  })

  it('warns about rules nobody feeds and messages nobody receives', () => {
    const t = crm()
    t.subscriptions[0]!.rules = [{ name: 'other', type: 'correlation', subject: 'Other' }]
    const found = warnings(t).join('\n')
    expect(found).toContain('does not publish "Other"')
    expect(found).toContain('"OrderCreated" published by "crm-events" is not received')
  })
})

describe('inferSchema', () => {
  it('produces a valid schema that accepts its own example', () => {
    const example = {
      id: '3f2b6c1a-9d3e-4b7a-8a51-0c2f5e9d1a77',
      at: '2026-12-16T10:00:00Z',
      total: 10,
      lines: [
        { sku: 'A', qty: 1 },
        { sku: 'B', qty: 1.5, note: null }
      ],
      tags: []
    }
    const schema = inferSchema(example)
    expect(schemaProblems(schema)).toEqual([])
    expect(instanceProblems(schema, example)).toEqual([])
    expect(schema).toMatchObject({
      required: ['id', 'at', 'total', 'lines', 'tags'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        at: { format: 'date-time' },
        total: { type: 'integer' },
        lines: { items: { required: ['sku', 'qty'], properties: { qty: { type: 'number' } } } }
      }
    })
  })
})

describe('save and load', () => {
  it('round-trips without loss', () => {
    const layout = { t1: { x: 10.5, y: -3 } }
    const loaded = parseDesign(serializeDesign(awkward(), layout))
    expect(loaded.topology).toEqual(awkward())
    expect(loaded.layout).toEqual(layout)
  })
})

describe('toAsyncApi', () => {
  const check = async (yaml: string): Promise<void> => {
    const { diagnostics } = await new Parser().parse(yaml)
    expect(diagnostics.filter((d) => d.severity === 0)).toEqual([])
  }

  it('matches the snapshot and parses, for the overview and each application', async () => {
    const overview = toAsyncApi(crm(), { mode: 'overview' })
    expect(overview).toMatchSnapshot()
    await check(overview)
    for (const application of ['crm-events', 'erp']) await check(toAsyncApi(crm(), { mode: 'application', application }))
  })

  it('parses with 50 rules and special characters', async () => {
    const out = toAsyncApi(awkward(), { mode: 'overview' })
    expect(out).toMatchSnapshot()
    await check(out)
  })

  it('shows only the application’s side', () => {
    const erp = toAsyncApi(crm(), { mode: 'application', application: 'erp' })
    expect(erp).toContain('action: receive')
    expect(erp).not.toContain('action: send')
  })
})

describe('toBicep', () => {
  it('escapes strings', () => {
    expect(bicepString("a'b\\c${d}\ne")).toBe("'a\\'b\\\\c\\${d}\\ne'")
  })

  it('names the first rule $Default only', () => {
    const out = toBicep(crm(), { existingNamespace: false })
    expect(out.match(/name: '\$Default'/g)).toHaveLength(1)
    expect(out).toContain("name: 'OrderCancelled'")
    expect(out).toMatchSnapshot()
  })

  it('is deterministic with 50 rules and special characters', () => {
    const out = toBicep(awkward(), { existingNamespace: true })
    expect(toBicep(awkward(), { existingNamespace: true })).toBe(out)
    expect(out).toContain('existing = {')
    expect(out).toMatchSnapshot()
  })

  // runs where the Bicep CLI is installed; skipped elsewhere
  const cli = [join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'Bicep CLI', 'bicep.exe')].find((p) => existsSync(p))
  it.runIf(cli)('passes bicep build with no errors or warnings', { timeout: 120_000 }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'bicep-'))
    try {
      for (const [i, t] of [crm(), awkward()].entries()) {
        for (const existingNamespace of [false, true]) {
          const file = join(dir, `t${i}${existingNamespace ? 'e' : ''}.bicep`)
          writeFileSync(file, toBicep(t, { existingNamespace }))
          const output = execFileSync(cli as string, ['build', file, '--stdout'], { stdio: 'pipe' }).toString()
          expect(JSON.parse(output).resources).toBeDefined()
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
