import { join } from 'node:path'
import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { channels } from '../shared/ipc'
import { registerConnectors } from './connectors/register'
import { ConnectorRegistry } from './core/registry'
import { openDatabase } from './db/connection'
import { migrate } from './db/migrate'
import { migrations } from './db/migrations'
import { registerHandlers } from './ipc/router'
import { createLogger, type Logger } from './logging'
import { APP_ORIGIN, APP_URL, registerAppScheme, serveApp } from './security/app-protocol'
import { createUiWindow } from './security/windows'

let mainWindow: BrowserWindow | null = null

registerAppScheme()

// Khóa single-instance bảo đảm chỉ một tiến trình ghi dữ liệu.
if (app.requestSingleInstanceLock()) {
  const logger = createLogger(join(app.getPath('userData'), 'logs', 'main.log'))
  app.on('second-instance', focusMainWindow)
  app.on('window-all-closed', () => app.quit())
  start(logger).catch((error: unknown) => {
    logger.error('Không khởi động được', {
      error: error instanceof Error ? error : String(error),
    })
    dialog.showErrorBox('SignalDesk', 'Không khởi động được ứng dụng. Xem log để biết chi tiết.')
    app.exit(1)
  })
} else {
  app.quit()
}

async function start(logger: Logger): Promise<void> {
  await app.whenReady()

  const db = openDatabase(join(app.getPath('userData'), 'signaldesk.db'))
  app.on('will-quit', () => db.close())
  migrate(db, migrations)

  const registry = new ConnectorRegistry()
  registerConnectors(registry)

  // Khi phát triển, giao diện đến từ dev server của Vite để có hot reload.
  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  if (!devUrl) serveApp(join(import.meta.dirname, '../renderer'))

  registerHandlers(ipcMain, channels, {}, {
    allowedOrigin: devUrl ? new URL(devUrl).origin : APP_ORIGIN,
    logger,
  })

  mainWindow = createUiWindow({
    preloadPath: join(import.meta.dirname, '../preload/index.cjs'),
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  await mainWindow.loadURL(devUrl ?? APP_URL)
}

function focusMainWindow(): void {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}
