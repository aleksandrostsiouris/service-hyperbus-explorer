import { join } from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import windowIcon from '../../build/icon.png?asset'
import { closeAll } from './azure/pool'
import { releaseAllSessions } from './azure/receive-sessions'
import { evictAllReceivers } from './azure/receiver-cache'
import { registerIpc } from './ipc/register'

const isMac = process.platform === 'darwin'

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    title: 'HyperBus Explorer',
    icon: windowIcon,
    backgroundColor: '#1b1a19',
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : { titleBarOverlay: { color: '#1b1a19', symbolColor: '#ffffff', height: 40 } }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.on('app-command', (_e, command) => {
    if (command === 'browser-backward') win.webContents.send('nav:back')
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

void app.whenReady().then(() => {
  registerIpc()

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  evictAllReceivers()
  void releaseAllSessions().then(() => closeAll())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
