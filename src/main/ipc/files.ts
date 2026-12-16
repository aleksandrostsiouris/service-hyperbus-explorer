import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { BrowserWindow, dialog, type FileFilter } from 'electron'

const FILTERS: Record<'design' | 'asyncapi' | 'bicep', FileFilter> = {
  design: { name: 'HyperBus topology', extensions: ['json'] },
  asyncapi: { name: 'AsyncAPI', extensions: ['yaml', 'yml'] },
  bicep: { name: 'Bicep', extensions: ['bicep'] }
}

const MAX_DESIGN_BYTES = 10 * 1024 * 1024

/** The path is always chosen by the user in a native dialog, never by the renderer. */
export async function saveFile(kind: keyof typeof FILTERS, suggestedName: string, content: string): Promise<{ name: string } | null> {
  const options = { defaultPath: basename(suggestedName), filters: [FILTERS[kind]] }
  const win = BrowserWindow.getFocusedWindow()
  const result = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options))
  if (result.canceled || !result.filePath) return null
  await writeFile(result.filePath, content, 'utf8')
  return { name: basename(result.filePath) }
}

export async function openDesign(): Promise<{ name: string; content: string } | null> {
  const options = { properties: ['openFile' as const], filters: [FILTERS.design] }
  const win = BrowserWindow.getFocusedWindow()
  const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
  const path = result.filePaths[0]
  if (result.canceled || !path) return null
  if ((await stat(path)).size > MAX_DESIGN_BYTES) throw new Error('The file is over 10 MB')
  return { name: basename(path), content: await readFile(path, 'utf8') }
}

/** PATH first, then the places winget and the Azure CLI install to (PATH is stale until restart). */
export async function checkBicep(): Promise<{ version: string | null }> {
  const exe = process.platform === 'win32' ? 'bicep.exe' : 'bicep'
  const known = [
    join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'Bicep CLI', exe),
    join(process.env['ProgramFiles'] ?? '', 'Bicep CLI', exe),
    join(homedir(), '.azure', 'bin', exe)
  ].filter((p) => existsSync(p))
  for (const candidate of ['bicep', ...known]) {
    try {
      const { stdout } = await promisify(execFile)(candidate, ['--version'], { timeout: 20_000, windowsHide: true })
      return { version: /\d+\.\d+\.\d+/.exec(stdout)?.[0] ?? stdout.trim() }
    } catch {
      // try the next location
    }
  }
  return { version: null }
}
