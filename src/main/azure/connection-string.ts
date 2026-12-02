import { appError } from './errors'

/** Extract the endpoint host and emulator flag from a connection string. Never returns the key. */
export function parseEndpoint(connectionString: string): { endpoint: string; emulator: boolean } {
  const parts = Object.fromEntries(
    connectionString
      .split(';')
      .filter(Boolean)
      .map((p) => {
        const i = p.indexOf('=')
        return [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()]
      })
  ) as Record<string, string>
  const raw = parts['endpoint']
  if (!raw) throw appError('invalid-connection-string', 'The connection string has no Endpoint=…', false)
  return {
    endpoint: raw.replace(/^sb:\/\//i, '').replace(/\/$/, ''),
    emulator: (parts['usedevelopmentemulator'] ?? '').toLowerCase() === 'true'
  }
}
