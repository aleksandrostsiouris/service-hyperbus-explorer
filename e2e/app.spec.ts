import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

/** Launches the built app (run `bun run build` first, or use `bun run test:e2e`) with a throwaway profile. */
async function launch(): Promise<ElectronApplication> {
  const userData = mkdtempSync(join(tmpdir(), 'bus-explorer-e2e-'))
  return electron.launch({ args: ['.', `--user-data-dir=${userData}`] })
}

test('first run asks for a connection and offers both sign-in methods', async () => {
  const app = await launch()
  const win = await app.firstWindow()
  await expect(win.getByText('Connect to a Service Bus namespace')).toBeVisible()

  await win.getByRole('button', { name: 'Add connection' }).click()
  await expect(win.getByRole('tab', { name: 'Microsoft Entra ID' })).toBeVisible()
  await win.getByRole('tab', { name: 'Connection string' }).click()
  await expect(win.getByText('Stored encrypted with your OS keychain')).toBeVisible()

  await win.keyboard.press('Escape')
  await expect(win.getByRole('dialog')).toHaveCount(0)
  await app.close()
})

test('command palette opens with Ctrl+K and the activity console toggles', async () => {
  const app = await launch()
  const win = await app.firstWindow()
  await expect(win.getByText('Connect to a Service Bus namespace')).toBeVisible() // wait for React to mount
  await win.keyboard.press('Control+k')
  await expect(win.getByPlaceholder('Go to entity or run a command…')).toBeVisible()
  await win.keyboard.press('Escape')
  await win.keyboard.press('Control+`')
  await expect(win.getByLabel('Activity console')).toBeVisible()
  await app.close()
})

test('connects to the local emulator and browses a queue', async () => {
  const up = await fetch('http://localhost:5300/health').then((r) => r.ok).catch(() => false)
  test.skip(!up, 'Service Bus emulator is not running (docker compose up -d)')

  const app = await launch()
  const win = await app.firstWindow()
  await win.getByRole('button', { name: 'Add connection' }).click()
  await win.getByRole('tab', { name: 'Connection string' }).click()
  await win.getByText('Use the local emulator from docker-compose').click()
  await win.getByRole('button', { name: 'Connect' }).click()

  await expect(win.getByRole('treeitem', { name: /orders/ })).toBeVisible({ timeout: 30_000 })
  await win.getByRole('treeitem', { name: /orders/ }).click()
  await expect(win.getByText('Service Bus Explorer', { exact: false }).first()).toBeVisible()
  await win.keyboard.press('Control+`')
  await expect(win.getByLabel('Activity console').getByText(/Listed \d+ entities/).first()).toBeVisible()
  await app.close()
})
