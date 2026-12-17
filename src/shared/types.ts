/** Plain serializable DTOs shared by main, preload and renderer. Never SDK objects. */

export type SubQueue = 'active' | 'deadletter' | 'deferred' | 'scheduled'

export interface AppError {
  code: string
  message: string
  retryable: boolean
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError }

export interface ConnectionInfo {
  id: string
  name: string
  endpoint: string
  kind: 'connectionString' | 'entra'
  emulator: boolean
  /** entra connections: the account they use */
  accountId?: string
}

/** Addressable entity that holds messages. */
export type EntityRef = { kind: 'queue'; name: string } | { kind: 'subscription'; topic: string; name: string }

export interface EntityCounts {
  active: number
  deadletter: number
  scheduled: number
}

export type EntityKind = 'queue' | 'topic' | 'subscription'

export interface EntityDto {
  id: string
  name: string
  kind: EntityKind
  ref?: EntityRef
  counts: EntityCounts
  /** true when counts could not be read exactly (e.g. emulator without runtime counts) */
  approximateCounts?: boolean
  children?: EntityDto[]
}

export type BodyKind = 'json' | 'xml' | 'text' | 'binary'

export interface MessageDto {
  sequenceNumber: string
  messageId: string
  subject: string
  enqueuedTime: string
  deliveryCount: number
  sizeBytes: number
  contentType: string
  /** pretty-printed JSON, text, or base64 for binary */
  body: string
  bodyKind: BodyKind
  correlationId: string
  state: string
  properties: Record<string, string>
  deadLetterReason?: string
  deadLetterDescription?: string
  scheduledEnqueueTime?: string
  /** set for messages held under a peek-lock */
  lockedUntil?: string
}

/** Pre-fill for the Send dialog (clone-to-send). */
export interface SendDraft {
  body: string
  contentType: string
  subject: string
  correlationId: string
  properties: Record<string, string>
}

export interface PeekPage {
  messages: MessageDto[]
  /** cursor for the next page; null when exhausted */
  nextSequenceNumber: string | null
}

export interface SendMessageInput {
  body: string
  contentType?: string
  subject?: string
  messageId?: string
  correlationId?: string
  sessionId?: string
  properties?: Record<string, string>
}

export interface SettleResult {
  processed: number
  failed: { sequenceNumber: string; error: string }[]
}

export type ActivityLevel = 'info' | 'success' | 'warn' | 'error'
export type ActivityCategory = 'connection' | 'entities' | 'peek' | 'send' | 'settle' | 'system'

/** One line in the activity console. Never contains message bodies or secrets. */
export interface ActivityEntry {
  id: number
  time: string
  level: ActivityLevel
  category: ActivityCategory
  message: string
  durationMs?: number
}

export type ReceiveMode = 'peekLock' | 'receiveAndDelete'
export type SettleOp = 'complete' | 'abandon' | 'defer' | 'deadletter'

export interface ReceiveSession {
  /** null for receive-and-delete: nothing is held */
  sessionId: string | null
  mode: ReceiveMode
  messages: MessageDto[]
}

/** Progress of a long-running bulk operation, pushed from main. */
export interface OperationProgress {
  operationId: string
  processed: number
  failed: number
  total: number | null
  finished: boolean
  cancelled: boolean
}

export interface EntityPropertiesDto {
  rows: { label: string; value: string }[]
  rules: { label: string; value: string }[]
}

/** A signed-in Microsoft Entra account. Holds identifiers only, never tokens. */
export interface AccountInfo {
  id: string
  username: string
  tenantId: string
}

export interface DiscoveredNamespace {
  subscriptionId: string
  subscriptionName: string
  name: string
  fqdn: string
  resourceGroup: string
  location: string
  sku: string
}

export interface TopologyLink {
  /** entity ids as in EntityDto */
  from: string
  to: string
  kind: 'forward' | 'forward-deadletter'
}

/** Wiring between entities. Service Bus does not know which applications publish or consume. */
export interface TopologyDto {
  links: TopologyLink[]
  /** subscription id → filter expressions (the default "everything" rule is omitted) */
  filters: Record<string, string[]>
  /** some settings could not be read, so links or filters may be missing */
  partial: boolean
}
