import { ServiceBusAdministrationClient, ServiceBusClient } from '@azure/service-bus'
import { connectionStore } from '../store/connections'
import { getCredential } from './auth'

interface Entry {
  client: ServiceBusClient
  admin: ServiceBusAdministrationClient
  emulator: boolean
  managementBase: string
}

const pool = new Map<string, Entry>()

function adminConnectionString(cs: string, managementPort: number): string {
  // The emulator serves management over HTTP on its own port.
  return cs.replace(/Endpoint=sb:\/\/([^:;/]+)(:\d+)?/i, `Endpoint=sb://$1:${managementPort}`)
}

export function getClients(connectionId: string): Entry {
  const existing = pool.get(connectionId)
  if (existing) return existing
  const secret = connectionStore.getSecret(connectionId)

  let entry: Entry
  if (secret.kind === 'entra') {
    const credential = getCredential(secret.accountId)
    entry = {
      client: new ServiceBusClient(secret.fqdn, credential),
      admin: new ServiceBusAdministrationClient(secret.fqdn, credential),
      emulator: false,
      managementBase: ''
    }
  } else {
    const adminCs = secret.emulator ? adminConnectionString(secret.connectionString, secret.managementPort) : secret.connectionString
    const host = /Endpoint=sb:\/\/([^:;/]+)/i.exec(adminCs)?.[1] ?? 'localhost'
    entry = {
      client: new ServiceBusClient(secret.connectionString),
      admin: new ServiceBusAdministrationClient(adminCs),
      emulator: secret.emulator,
      managementBase: `http://${host}:${secret.managementPort}`
    }
  }
  pool.set(connectionId, entry)
  return entry
}

export async function closeClients(connectionId: string): Promise<void> {
  const e = pool.get(connectionId)
  pool.delete(connectionId)
  if (e) await e.client.close()
}

export async function closeAll(): Promise<void> {
  await Promise.allSettled([...pool.keys()].map((id) => closeClients(id)))
}
