import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AccessToken, GetTokenOptions, TokenCredential } from '@azure/core-auth'
import { InteractionRequiredAuthError, PublicClientApplication, type ICachePlugin } from '@azure/msal-node'
import { app, clipboard, safeStorage, shell } from 'electron'
import type { AccountInfo } from '@shared/types'
import { logActivity } from '../activity'
import { accountStore } from '../store/accounts'
import { appError } from './errors'

export const ARM_SCOPE = 'https://management.azure.com/.default'

/**
 * Public client used for interactive sign-in. This is the well-known Azure developer client
 * that @azure/identity uses by default. Set AZURE_CLIENT_ID to use your own app registration
 * 04b07795-8ddb-461a-bbee-02f9e1bf7b46
 * (redirect URI http://localhost, "mobile and desktop" platform).
 */
const CLIENT_ID = process.env['AZURE_CLIENT_ID'] ?? '7380a2e2-8826-41f8-98b0-82972674b17c'
const AUTHORITY = 'https://login.microsoftonline.com/organizations'

const cacheFile = (): string => join(app.getPath('userData'), 'msal-cache.bin')

/** The MSAL token cache is encrypted with the OS keychain/DPAPI via Electron safeStorage. */
const cachePlugin: ICachePlugin = {
  beforeCacheAccess: async (ctx) => {
    try {
      if (existsSync(cacheFile()) && safeStorage.isEncryptionAvailable()) {
        ctx.tokenCache.deserialize(safeStorage.decryptString(readFileSync(cacheFile())))
      }
    } catch {
      /* unreadable cache: user will simply sign in again */
    }
  },
  afterCacheAccess: async (ctx) => {
    if (ctx.cacheHasChanged && safeStorage.isEncryptionAvailable()) {
      writeFileSync(cacheFile(), safeStorage.encryptString(ctx.tokenCache.serialize()))
    }
  }
}

let pca: PublicClientApplication | null = null
const client = (): PublicClientApplication =>
  (pca ??= new PublicClientApplication({ auth: { clientId: CLIENT_ID, authority: AUTHORITY }, cache: { cachePlugin } }))

class AuthenticationRequiredError extends Error {
  override name = 'AuthenticationRequiredError'
}

/** Opens the system browser for Microsoft sign-in. Only the user's own interactive action grants access. */
export async function signIn(copyLink = false): Promise<AccountInfo> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw appError('encryption-unavailable', 'Secure storage is not available, so a sign-in cannot be kept safely.', false)
  }
  const result = await client().acquireTokenInteractive({
    scopes: [ARM_SCOPE],
    prompt: 'select_account',
    // With copyLink the URL goes to the clipboard instead, so it can be pasted into any browser
    // on this machine (the sign-in redirects back to a local listener that this call keeps open).
    openBrowser: async (url) => {
      if (copyLink) {
        clipboard.writeText(url)
        logActivity('info', 'connection', 'Sign-in link copied to the clipboard')
      } else {
        await shell.openExternal(url)
      }
    },
    successTemplate: '<h3>Signed in. You can close this tab and return to the app.</h3>',
    errorTemplate: '<h3>Sign-in failed. Close this tab and try again from the app.</h3>'
  })
  const account = accountStore.upsert({
    id: result.account?.homeAccountId ?? '',
    username: result.account?.username ?? '',
    tenantId: result.tenantId
  })
  if (!account.id) throw appError('auth-failed', 'Sign-in did not return an account.', true)
  logActivity('success', 'connection', `Signed in as ${account.username}`)
  return account
}

export async function signOut(accountId: string): Promise<void> {
  const accounts = await client().getTokenCache().getAllAccounts()
  const match = accounts.find((a) => a.homeAccountId === accountId)
  if (match) await client().getTokenCache().removeAccount(match)
  accountStore.remove(accountId)
  if (accountStore.list().length === 0 && existsSync(cacheFile())) unlinkSync(cacheFile())
  logActivity('info', 'connection', 'Signed out of an account')
}

/** Silent credential for a signed-in account. Never opens a browser unexpectedly. */
export function getCredential(accountId: string): TokenCredential {
  return {
    async getToken(scopes: string | string[], _options?: GetTokenOptions): Promise<AccessToken> {
      const account = (await client().getTokenCache().getAllAccounts()).find((a) => a.homeAccountId === accountId)
      if (!account) throw new AuthenticationRequiredError('Not signed in')
      try {
        const r = await client().acquireTokenSilent({ account, scopes: Array.isArray(scopes) ? scopes : [scopes] })
        return { token: r.accessToken, expiresOnTimestamp: (r.expiresOn ?? new Date(Date.now() + 5 * 60_000)).getTime() }
      } catch (err) {
        if (err instanceof InteractionRequiredAuthError) throw new AuthenticationRequiredError('Sign-in expired')
        throw err
      }
    }
  }
}
