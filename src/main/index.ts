import { join } from 'node:path'
import { app, dialog, ipcMain, net, shell, type BrowserWindow } from 'electron'
import type * as z from 'zod'
import { channels, eventChannel, events } from '../shared/ipc'
import { registerConnectors } from './connectors/register'
import { createCrawler } from './core/crawl/crawler'
import { createSourcesService } from './core/crawl/sources-service'
import { ConnectorRegistry } from './core/registry'
import { createArticlesRepo } from './db/articles-repo'
import { openDatabase } from './db/connection'
import { createCrawlRunsRepo } from './db/crawl-runs-repo'
import { migrate } from './db/migrate'
import { migrations } from './db/migrations'
import { createSourcesRepo } from './db/sources-repo'
import { registerHandlers } from './ipc/router'
import { createUs1Handlers } from './ipc/us1-handlers'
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
  registerConnectors(registry, (url, init) => net.fetch(url, init))
  const rss = registry.get('source', 'rss')
  if (!rss) throw new Error('Thiếu connector nguồn rss')

  const sources = createSourcesRepo(db)
  const articles = createArticlesRepo(db)
  const runs = createCrawlRunsRepo(db)
  // Khôi phục trạng thái dở dang của lần chạy đã bị ngắt.
  runs.interruptRunning(Date.now())
  const crawler = createCrawler({
    sources,
    articles,
    runs,
    connector: rss,
    logger,
    onProgress: (progress) => emit('onCrawlProgress', progress),
    onArticlesChanged: (ids) => emit('onArticlesChanged', { ids }),
  })

  // Khi phát triển, giao diện đến từ dev server của Vite để có hot reload.
  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  if (!devUrl) serveApp(join(import.meta.dirname, '../renderer'))

  const handlers = createUs1Handlers({
    sources: createSourcesService(sources, rss),
    articles,
    runs,
    crawler,
    openExternal: (url) => shell.openExternal(url),
  })
  registerHandlers(ipcMain, channels, handlers, {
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

/** Cửa sổ đã đóng thì bỏ qua: giao diện tự đọc lại trạng thái khi mở. */
function emit<Name extends keyof typeof events>(
  name: Name,
  data: z.output<(typeof events)[Name]>,
): void {
  mainWindow?.webContents.send(eventChannel(name), data)
}

function focusMainWindow(): void {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}
