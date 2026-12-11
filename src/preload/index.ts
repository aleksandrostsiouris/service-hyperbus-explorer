import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { ActivityEntry, OperationProgress } from '@shared/types'
import type { AppApi } from '@shared/ipc'

const api: AppApi = {
  platform: process.platform,
  invoke: (channel, request) => ipcRenderer.invoke(channel, request),
  onActivity: (listener) => {
    const handler = (_e: IpcRendererEvent, entry: ActivityEntry): void => listener(entry)
    ipcRenderer.on('activity:event', handler)
    return () => ipcRenderer.removeListener('activity:event', handler)
  },
  onBack: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on('nav:back', handler)
    return () => ipcRenderer.removeListener('nav:back', handler)
  },
  onProgress: (listener) => {
    const handler = (_e: IpcRendererEvent, p: OperationProgress): void => listener(p)
    ipcRenderer.on('op:progress', handler)
    return () => ipcRenderer.removeListener('op:progress', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)
