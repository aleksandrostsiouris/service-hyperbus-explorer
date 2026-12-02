import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import type { ConnectionInfo } from '@shared/types'
import { parseEndpoint } from '../azure/connection-string'
import { appError } from '../azure/errors'

interface StoredConnection {
  id: string
  name: string
  endpoint: string
  kind: 'connectionString' | 'entra'
  emulator: boolean
  managementPort?: number
  /** entra: the signed-in account used for this namespace */
  accountId?: string
  /** connectionString: the connection string encrypted with Electron safeStorage, base64 */
  secret?: string
}

const file = (): string => join(app.getPath('userData'), 'connections.json')

function load(): StoredConnection[] {
  try {
    if (!existsSync(file())) return []
    // files written before Entra support have no `kind`
    return (JSON.parse(readFileSync(file(), 'utf8')) as StoredConnection[]).map((c) => ({ ...c, kind: c.kind ?? 'connectionString' }))
  } catch {
    return []
  }
}

function save(list: StoredConnection[]): void {
  writeFileSync(file(), JSON.stringify(list, null, 2), 'utf8')
}

const toInfo = (c: StoredConnection): ConnectionInfo => ({
  id: c.id,
  name: c.name,
  endpoint: c.endpoint,
  kind: c.kind,
  emulator: c.emulator,
  ...(c.accountId ? { accountId: c.accountId } : {})
})

export type ConnectionSecret =
  | { kind: 'connectionString'; connectionString: string; emulator: boolean; managementPort: number }
  | { kind: 'entra'; fqdn: string; accountId: string }

export const connectionStore = {
  list(): ConnectionInfo[] {
    return load().map(toInfo)
  },

  add(name: string, connectionString: string, managementPort?: number): ConnectionInfo {
    if (!safeStorage.isEncryptionAvailable()) {
      throw appError(
        'encryption-unavailable',
        'Secure storage is not available on this system, so the connection string cannot be saved.',
        false
      )
    }
    const { endpoint, emulator } = parseEndpoint(connectionString)
    const stored: StoredConnection = {
      id: randomUUID(),
      name,
      endpoint,
      kind: 'connectionString',
      emulator,
      ...(managementPort ? { managementPort } : {}),
      secret: safeStorage.encryptString(connectionString).toString('base64')
    }
    save([...load(), stored])
    return toInfo(stored)
  },

  /** A namespace reached with a signed-in Entra account. Holds no secret at all. */
  addEntra(name: string, fqdn: string, accountId: string): ConnectionInfo {
    const stored: StoredConnection = { id: randomUUID(), name, endpoint: fqdn, kind: 'entra', emulator: false, accountId }
    save([...load(), stored])
    return toInfo(stored)
  },

  remove(id: string): void {
    save(load().filter((c) => c.id !== id))
  },

  /** Decrypts on demand; secrets never leave the main process. */
  getSecret(id: string): ConnectionSecret {
    const c = load().find((x) => x.id === id)
    if (!c) throw appError('connection-not-found', 'That connection no longer exists.', false)
    if (c.kind === 'entra') return { kind: 'entra', fqdn: c.endpoint, accountId: c.accountId ?? '' }
    return {
      kind: 'connectionString',
      connectionString: safeStorage.decryptString(Buffer.from(c.secret ?? '', 'base64')),
      emulator: c.emulator,
      managementPort: c.managementPort ?? 5300
    }
  }
}
