import { z } from 'zod'
import type {
  AccountInfo,
  ActivityEntry,
  DiscoveredNamespace,
  EntityPropertiesDto,
  OperationProgress,
  ConnectionInfo,
  EntityDto,
  PeekPage,
  ReceiveSession,
  Result,
  SettleResult,
  TopologyDto
} from './types'

/** Single source of truth for IPC channels. Requests are validated in main with these schemas. */
export const ThemeSchema = z.enum(['light', 'dark'])
export type Theme = z.infer<typeof ThemeSchema>

const SubQueueSchema = z.enum(['active', 'deadletter', 'deferred', 'scheduled'])

const EntityRefSchema = z.union([
  z.object({ kind: z.literal('queue'), name: z.string().min(1) }),
  z.object({ kind: z.literal('subscription'), topic: z.string().min(1), name: z.string().min(1) })
])

const ConnectionIdSchema = z.object({ connectionId: z.string().min(1) })

export const IpcSchemas = {
  'app:set-theme': ThemeSchema,
  'activity:history': z.undefined(),
  'activity:clear': z.undefined(),
  'connections:list': z.undefined(),
  'connections:add': z.object({
    name: z.string().trim().min(1).max(80),
    connectionString: z.string().trim().min(10),
    managementPort: z.number().int().min(1).max(65535).optional()
  }),
  'connections:remove': z.object({ id: z.string().min(1) }),
  'connections:add-entra': z.object({
    accountId: z.string().min(1),
    name: z.string().trim().min(1).max(80),
    namespace: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9][a-z0-9-]{4,48}[a-z0-9](\.servicebus\.(windows\.net|usgovcloudapi\.net|chinacloudapi\.cn|cloudapi\.de))?$/,
        'Enter a namespace like contoso or contoso.servicebus.windows.net'
      )
  }),
  'auth:accounts': z.undefined(),
  'auth:sign-in': z.object({ copyLink: z.boolean() }),
  'auth:sign-out': z.object({ accountId: z.string().min(1) }),
  'discovery:namespaces': z.object({ accountId: z.string().min(1) }),
  'entities:list': ConnectionIdSchema,
  'entities:topology': ConnectionIdSchema,
  'entities:properties': ConnectionIdSchema.extend({ entity: EntityRefSchema }),
  'messages:peek': ConnectionIdSchema.extend({
    entity: EntityRefSchema,
    subQueue: SubQueueSchema,
    fromSequenceNumber: z.string().regex(/^\d+$/).optional(),
    count: z.number().int().min(1).max(500)
  }),
  'messages:send': ConnectionIdSchema.extend({
    target: z.object({ kind: z.enum(['queue', 'topic']), name: z.string().min(1) }),
    message: z.object({
      body: z.string(),
      contentType: z.string().optional(),
      subject: z.string().optional(),
      messageId: z.string().optional(),
      correlationId: z.string().optional(),
      sessionId: z.string().optional(),
      properties: z.record(z.string(), z.string()).optional()
    }),
    copies: z.number().int().min(1).max(1000).default(1),
    scheduledEnqueueTimeUtc: z.string().datetime().optional()
  }),
  'receive:open': ConnectionIdSchema.extend({
    entity: EntityRefSchema,
    subQueue: z.enum(['active', 'deadletter', 'deferred']),
    mode: z.enum(['peekLock', 'receiveAndDelete']),
    count: z.number().int().min(1).max(100),
    /** required for the deferred sub-queue */
    sequenceNumbers: z.array(z.string().regex(/^\d+$/)).max(100).optional()
  }),
  'receive:settle': z.object({
    sessionId: z.string().min(1),
    op: z.enum(['complete', 'abandon', 'defer', 'deadletter']),
    sequenceNumbers: z.array(z.string().regex(/^\d+$/)).min(1).max(100),
    reason: z.string().max(200).optional(),
    description: z.string().max(1000).optional()
  }),
  'receive:renew': z.object({ sessionId: z.string().min(1) }),
  'receive:release': z.object({ sessionId: z.string().min(1) }),
  'messages:settle': ConnectionIdSchema.extend({
    entity: EntityRefSchema,
    subQueue: z.enum(['active', 'deadletter']),
    op: z.enum(['resubmit', 'delete']),
    /** specific messages; omit together with all=true to target everything */
    sequenceNumbers: z.array(z.string().regex(/^\d+$/)).max(1000).optional(),
    all: z.boolean().optional(),
    /** lets the renderer follow progress and cancel */
    operationId: z.string().min(1).optional(),
    expectedTotal: z.number().int().min(0).optional()
  }),
  'ops:cancel': z.object({ operationId: z.string().min(1) }),
  'file:save': z.object({
    kind: z.enum(['design', 'asyncapi', 'bicep', 'emulator']),
    suggestedName: z.string().min(1).max(200),
    content: z.string().max(10 * 1024 * 1024)
  }),
  'design:open': z.undefined(),
  'csharp:export': z.object({
    asyncapi: z.string().max(10 * 1024 * 1024),
    namespace: z.string().regex(/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/, 'Use a namespace like Contoso.Contracts')
  }),
  'tools:bicep': z.undefined()
} as const

export type IpcChannel = keyof typeof IpcSchemas

/** Request type per channel is the *input* of its schema; response types are listed here. */
export interface IpcResponses {
  'app:set-theme': void
  'activity:history': ActivityEntry[]
  'activity:clear': void
  'connections:list': ConnectionInfo[]
  'connections:add': ConnectionInfo
  'connections:remove': void
  'connections:add-entra': ConnectionInfo
  'auth:accounts': AccountInfo[]
  'auth:sign-in': AccountInfo
  'auth:sign-out': void
  'discovery:namespaces': DiscoveredNamespace[]
  'entities:list': EntityDto[]
  'entities:topology': TopologyDto
  'entities:properties': EntityPropertiesDto
  'messages:peek': PeekPage
  'messages:send': { sent: number }
  'messages:settle': SettleResult
  'ops:cancel': void
  /** null when the user cancels the dialog */
  'file:save': { name: string } | null
  'design:open': { name: string; content: string } | null
  'csharp:export': { directory: string; files: string[] } | null
  'tools:bicep': { version: string | null }
  'receive:open': ReceiveSession
  'receive:settle': SettleResult
  'receive:renew': { lockedUntil: string | null }
  'receive:release': void
}

export type IpcRequest<C extends IpcChannel> = z.input<(typeof IpcSchemas)[C]>

export const ACTIVITY_EVENT = 'activity:event'
export const PROGRESS_EVENT = 'op:progress'

export interface AppApi {
  platform: NodeJS.Platform
  /** Subscribe to live activity entries pushed from main. Returns an unsubscribe function. */
  onActivity(listener: (entry: ActivityEntry) => void): () => void
  /** The mouse or keyboard "back" button, as reported by the window. */
  onBack(listener: () => void): () => void
  /** Subscribe to progress of bulk operations. */
  onProgress(listener: (progress: OperationProgress) => void): () => void
  invoke<C extends IpcChannel>(channel: C, request: IpcRequest<C>): Promise<Result<IpcResponses[C]>>
}
