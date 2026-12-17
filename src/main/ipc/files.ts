import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { BrowserWindow, dialog, type FileFilter, type MessageBoxOptions } from 'electron'
import { generateCSharp } from '../codegen/csharp'

const FILTERS: Record<'design' | 'asyncapi' | 'bicep' | 'emulator', FileFilter> = {
  design: { name: 'HyperBus topology', extensions: ['json'] },
  asyncapi: { name: 'AsyncAPI', extensions: ['yaml', 'yml'] },
  bicep: { name: 'Bicep', extensions: ['bicep'] },
  emulator: { name: 'Service Bus emulator config', extensions: ['json'] }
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

/** The user picks the folder; files are generated aside first, so nothing is overwritten unasked. */
export async function exportCSharp(asyncapi: string, namespace: string): Promise<{ directory: string; files: string[] } | null> {
  const win = BrowserWindow.getFocusedWindow()
  const options = { title: 'Folder for the C# classes', properties: ['openDirectory' as const, 'createDirectory' as const] }
  const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
  const directory = result.filePaths[0]
  if (result.canceled || !directory) return null

  const staging = await mkdtemp(join(tmpdir(), 'hyperbus-csharp-'))
  try {
    const files = await generateCSharp(asyncapi, namespace, staging)
    if (!files.length) throw new Error('No classes were generated. Publish at least one message first.')
    const existing = files.filter((file) => existsSync(join(directory, file)))
    if (existing.length) {
      const question: MessageBoxOptions = {
        type: 'warning',
        buttons: ['Cancel', 'Overwrite'],
        defaultId: 0,
        cancelId: 0,
        message: `Overwrite ${existing.length} existing file(s)?`,
        detail: existing.slice(0, 15).join('\n')
      }
      const answer = await (win ? dialog.showMessageBox(win, question) : dialog.showMessageBox(question))
      if (answer.response !== 1) return null
    }
    for (const file of files) await copyFile(join(staging, file), join(directory, file))
    return { directory, files }
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
