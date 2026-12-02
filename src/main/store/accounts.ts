import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { AccountInfo } from '@shared/types'

/**
 * Signed-in Entra accounts: identifiers only (username, tenant, home account id), never tokens.
 * Tokens live in the MSAL cache, which is encrypted with Electron safeStorage (see azure/auth.ts).
 */
const file = (): string => join(app.getPath('userData'), 'accounts.json')

function load(): AccountInfo[] {
  try {
    return existsSync(file()) ? (JSON.parse(readFileSync(file(), 'utf8')) as AccountInfo[]) : []
  } catch {
    return []
  }
}

const save = (list: AccountInfo[]): void => writeFileSync(file(), JSON.stringify(list, null, 2), 'utf8')

export const accountStore = {
  list: (): AccountInfo[] => load(),
  upsert(account: AccountInfo): AccountInfo {
    save([...load().filter((a) => a.id !== account.id), account])
    return account
  },
  remove: (id: string): void => save(load().filter((a) => a.id !== id))
}
