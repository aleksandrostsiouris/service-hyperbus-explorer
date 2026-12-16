import { BrowserWindow, ipcMain, nativeTheme } from 'electron'
import type { output } from 'zod'
import { IpcSchemas, PROGRESS_EVENT, type IpcChannel, type IpcResponses } from '@shared/ipc'
import type { ActivityCategory, EntityDto, EntityRef, Result } from '@shared/types'
import { activityHistory, clearActivity, logActivity } from '../activity'
import { signIn, signOut } from '../azure/auth'
import { discoverNamespaces } from '../azure/discovery'
import { toAppError } from '../azure/errors'
import { listEntities } from '../azure/entities'
import { getEntityProperties } from '../azure/properties'
import { getTopology } from '../azure/topology'
import { peekPage, sendMessages, settleMessages } from '../azure/messages'
import { closeClients, getClients } from '../azure/pool'
import { evictConnectionReceivers } from '../azure/receiver-cache'
import { openReceive, releaseSession, renewSession, settleSession } from '../azure/receive-sessions'
import { accountStore } from '../store/accounts'
import { connectionStore } from '../store/connections'
import { checkBicep, exportCSharp, openDesign, saveFile } from './files'

type Handlers = {
  [C in IpcChannel]: (input: output<(typeof IpcSchemas)[C]>) => Promise<IpcResponses[C]> | IpcResponses[C]
}

const label = (ref: EntityRef): string => (ref.kind === 'queue' ? ref.name : `${ref.topic}/${ref.name}`)
const countEntities = (list: EntityDto[]): number => list.reduce((n, e) => n + 1 + (e.children ? countEntities(e.children) : 0), 0)
const connName = (id: string): string => connectionStore.list().find((c) => c.id === id)?.name ?? 'connection'

const operations = new Map<string, AbortController>()
const lastListed = new Map<string, number>()

const handlers: Handlers = {
  'app:set-theme': (theme) => {
    nativeTheme.themeSource = theme
  },
  'activity:history': () => activityHistory(),
  'activity:clear': () => clearActivity(),
  'connections:list': () => connectionStore.list(),
  'connections:add': async ({ name, connectionString, managementPort }) => {
    const info = connectionStore.add(name, connectionString, managementPort)
    try {
      // Validate by actually talking to the namespace; roll back on failure.
      await listEntities(info.id)
    } catch (err) {
      evictConnectionReceivers(info.id)
      await closeClients(info.id)
      connectionStore.remove(info.id)
      throw err
    }
    return info
  },
  'connections:add-entra': async ({ accountId, name, namespace }) => {
    const fqdn = namespace.includes('.') ? namespace : `${namespace}.servicebus.windows.net`
    const info = connectionStore.addEntra(name, fqdn, accountId)
    try {
      await listEntities(info.id) // validate access (Reader + data roles) before keeping it
    } catch (err) {
      evictConnectionReceivers(info.id)
      await closeClients(info.id)
      connectionStore.remove(info.id)
      throw err
    }
    return info
  },
  'auth:accounts': () => accountStore.list(),
  'auth:sign-in': ({ copyLink }) => signIn(copyLink),
  'auth:sign-out': ({ accountId }) => signOut(accountId),
  'discovery:namespaces': ({ accountId }) => discoverNamespaces(accountId),
  'connections:remove': async ({ id }) => {
    evictConnectionReceivers(id)
    await closeClients(id)
    connectionStore.remove(id)
  },
  'entities:list': ({ connectionId }) => listEntities(connectionId),
  'entities:topology': ({ connectionId }) => getTopology(connectionId),
  'entities:properties': ({ connectionId, entity }) => getEntityProperties(connectionId, entity),
  'messages:peek': ({ connectionId, entity, subQueue, fromSequenceNumber, count }) =>
    peekPage(connectionId, entity, subQueue, fromSequenceNumber, count),
  'messages:send': async ({ connectionId, target, message, copies, scheduledEnqueueTimeUtc }) => {
    getClients(connectionId)
    return { sent: await sendMessages(connectionId, target, message, copies, scheduledEnqueueTimeUtc) }
  },
  'receive:open': ({ connectionId, entity, subQueue, mode, count, sequenceNumbers }) =>
    openReceive(connectionId, entity, subQueue, mode, count, sequenceNumbers),
  'receive:settle': ({ sessionId, op, sequenceNumbers, reason, description }) =>
    settleSession(sessionId, op, sequenceNumbers, reason, description),
  'receive:renew': ({ sessionId }) => renewSession(sessionId),
  'receive:release': ({ sessionId }) => releaseSession(sessionId),
  'file:save': ({ kind, suggestedName, content }) => saveFile(kind, suggestedName, content),
  'design:open': () => openDesign(),
  'csharp:export': ({ asyncapi, namespace }) => exportCSharp(asyncapi, namespace),
  'tools:bicep': () => checkBicep(),
  'ops:cancel': ({ operationId }) => {
    operations.get(operationId)?.abort()
  },
  'messages:settle': async ({ connectionId, entity, subQueue, op, sequenceNumbers, all, operationId, expectedTotal }) => {
    const controller = new AbortController()
    if (operationId) operations.set(operationId, controller)
    let lastEmit = 0
    const total = all ? (expectedTotal ?? null) : (sequenceNumbers?.length ?? null)
    try {
      return await settleMessages(connectionId, entity, subQueue, op, sequenceNumbers, all, {
        signal: controller.signal,
        total,
        onProgress: (p) => {
          if (!operationId) return
          const nowMs = Date.now()
          if (!p.finished && nowMs - lastEmit < 100) return // throttle to ~10 updates/second
          lastEmit = nowMs
          for (const win of BrowserWindow.getAllWindows()) win.webContents.send(PROGRESS_EVENT, { ...p, operationId })
        }
      })
    } finally {
      if (operationId) operations.delete(operationId)
    }
  }
}

/** Console line for a finished request. Only names, counts and ids: never bodies or secrets. */
function describe(channel: IpcChannel, input: unknown, data: unknown): { category: ActivityCategory; text: string } | null {
  const i = input as Record<string, unknown>
  switch (channel) {
    case 'connections:add':
      return { category: 'connection', text: `Connected to ${(data as { name: string }).name}` }
    case 'connections:add-entra':
      return { category: 'connection', text: `Connected to ${(data as { name: string }).name} with Entra ID` }
    case 'discovery:namespaces':
      return { category: 'connection', text: `Discovered ${(data as unknown[]).length} namespace(s)` }
    case 'connections:remove':
      return { category: 'connection', text: 'Removed a connection' }
    case 'entities:list': {
      // the list is polled: only log when the number of entities changes
      const id = i['connectionId'] as string
      const total = countEntities(data as EntityDto[])
      if (lastListed.get(id) === total) return null
      lastListed.set(id, total)
      return { category: 'entities', text: `Listed ${total} entities on ${connName(id)}` }
    }
    case 'entities:topology': {
      const t = data as IpcResponses['entities:topology']
      return {
        category: 'entities',
        text: `Read topology of ${connName(i['connectionId'] as string)}: ${t.links.length} forwarding link(s)`
      }
    }
    case 'messages:peek': {
      const page = data as IpcResponses['messages:peek']
      const from = i['fromSequenceNumber'] ? ` from #${String(i['fromSequenceNumber'])}` : ''
      return {
        category: 'peek',
        text: `Peek ${label(i['entity'] as EntityRef)} [${String(i['subQueue'])}]${from} → ${page.messages.length} message(s)`
      }
    }
    case 'messages:send': {
      const t = i['target'] as { kind: string; name: string }
      const when = i['scheduledEnqueueTimeUtc'] ? ` scheduled for ${String(i['scheduledEnqueueTimeUtc'])}` : ''
      return { category: 'send', text: `Sent ${(data as { sent: number }).sent} message(s) to ${t.kind} ${t.name}${when}` }
    }
    case 'messages:settle': {
      const r = data as IpcResponses['messages:settle']
      const scope = i['all'] ? 'all' : `${(i['sequenceNumbers'] as string[] | undefined)?.length ?? 0} selected`
      return {
        category: 'settle',
        text: `${String(i['op'])} ${scope} in ${label(i['entity'] as EntityRef)} [${String(i['subQueue'])}] → ${r.processed} ok, ${r.failed.length} failed`
      }
    }
    default:
      return null
  }
}

const categoryOf = (channel: IpcChannel): ActivityCategory =>
  channel.startsWith('connections') || channel.startsWith('auth') || channel.startsWith('discovery')
    ? 'connection'
    : channel.startsWith('entities')
      ? 'entities'
      : channel === 'messages:peek'
        ? 'peek'
        : channel === 'messages:send'
          ? 'send'
          : channel === 'messages:settle' || channel.startsWith('receive')
            ? 'settle'
            : 'system'

export function registerIpc(): void {
  for (const channel of Object.keys(IpcSchemas) as IpcChannel[]) {
    ipcMain.handle(channel, async (_event, raw: unknown): Promise<Result<unknown>> => {
      const started = Date.now()
      try {
        const input = IpcSchemas[channel].parse(raw)
        const handler = handlers[channel] as (i: unknown) => Promise<unknown> | unknown
        const data = await handler(input)
        const line = describe(channel, input, data)
        if (line) {
          const failed = channel === 'messages:settle' && (data as IpcResponses['messages:settle']).failed.length > 0
          logActivity(failed ? 'warn' : 'success', line.category, line.text, Date.now() - started)
        }
        return { ok: true, data }
      } catch (err) {
        const appErr = toAppError(err)
        if (!channel.startsWith('activity') && channel !== 'app:set-theme' && channel !== 'auth:accounts') {
          logActivity('error', categoryOf(channel), `${channel} failed: ${appErr.message}`, Date.now() - started)
        }
        return { ok: false, error: appErr }
      }
    })
  }
}
