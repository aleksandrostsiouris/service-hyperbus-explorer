import { BrowserWindow } from 'electron'
import { ACTIVITY_EVENT } from '@shared/ipc'
import type { ActivityCategory, ActivityEntry, ActivityLevel } from '@shared/types'

const MAX = 1000
let buffer: ActivityEntry[] = []
let nextId = 1

/** Record and broadcast a console line. Callers must never pass message bodies or secrets. */
export function logActivity(level: ActivityLevel, category: ActivityCategory, message: string, durationMs?: number): void {
  const entry: ActivityEntry = {
    id: nextId++,
    time: new Date().toISOString(),
    level,
    category,
    message: message.slice(0, 500),
    ...(durationMs !== undefined ? { durationMs } : {})
  }
  buffer.push(entry)
  if (buffer.length > MAX) buffer = buffer.slice(-MAX)
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(ACTIVITY_EVENT, entry)
}

export const activityHistory = (): ActivityEntry[] => buffer
export const clearActivity = (): void => {
  buffer = []
}
