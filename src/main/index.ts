import { join } from 'node:path'
import {
  app,
  dialog,
  ipcMain,
  net,
  safeStorage,
  shell,
  type BrowserWindow,
} from 'electron'
import type * as z from 'zod'
import { channels, eventChannel, events } from '../shared/ipc'
import { registerConnectors } from './connectors/register'
import { createContentService } from './core/content/content-service'
import { createWorkerExtract } from './core/content/extractor'
import { createHostLimiter } from './core/content/host-limiter'
import { createCrawler } from './core/crawl/crawler'
import { createSourcesService } from './core/crawl/sources-service'
import { ConnectorRegistry } from './core/registry'
import { createSummaryQueue } from './core/summarize/queue'
import { createArticlesRepo } from './db/articles-repo'
import { createBriefsRepo } from './db/briefs-repo'
import { openDatabase } from './db/connection'
import { createCrawlRunsRepo } from './db/crawl-runs-repo'
import { createHostStatesRepo } from './db/host-states-repo'
import { migrate } from './db/migrate'
import { migrations } from './db/migrations'
import { createSettingsRepo } from './db/settings-repo'
import { createSourcesRepo } from './db/sources-repo'
import { registerHandlers } from './ipc/router'
import { createUs1Handlers } from './ipc/us1-handlers'
import { createUs2Handlers } from './ipc/us2-handlers'
import { createUs4Handlers } from './ipc/us4-handlers'
import { createLogger, type Logger } from './logging'
import { APP_ORIGIN, APP_URL, registerAppScheme, serveApp } from './security/app-protocol'
import { createArticleSession } from './security/article-session'
import { API_KEY, createSecretStore } from './security/secret-store'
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
  migrate(db, migrations)

  const secrets = createSecretStore(db, safeStorage)
  const registry = new ConnectorRegistry()
  registerConnectors(registry, {
    fetch: (url, init) => net.fetch(url, init),
    articleSession: createArticleSession(),
    getApiKey: () => secrets.get(API_KEY),
    anthropicBaseUrl: app.isPackaged ? undefined : process.env['SIGNALDESK_ANTHROPIC_URL'],
  })
  const rss = registry.get('source', 'rss')
  if (!rss) throw new Error('Thiếu connector nguồn rss')

  const sources = createSourcesRepo(db)
  const articles = createArticlesRepo(db)
  const runs = createCrawlRunsRepo(db)
  const settings = createSettingsRepo(db)
  // Khôi phục trạng thái dở dang của lần chạy đã bị ngắt.
  runs.interruptRunning(Date.now())
  articles.recoverInterrupted()

  const onArticlesChanged = (ids: number[]) => emit('onArticlesChanged', { ids })
  const content = createContentService({
    connectors: registry.list('content'),
    extract: createWorkerExtract(join(import.meta.dirname, 'extract.js')),
    limiter: createHostLimiter(createHostStatesRepo(db)),
    articles,
    logger,
  })
  const queue = createSummaryQueue({
    articles,
    briefs: createBriefsRepo(db),
    settings,
    runs,
    content,
    llm: () => {
      const method = settings.get()['llm.method']
      const llm = method ? registry.get('llm', method) : undefined
      return llm && (!llm.usesApiKey || secrets.has(API_KEY)) ? llm : null
    },
    logger,
    onProgress: (progress) => emit('onSummaryProgress', progress),
    onStopped: (reason) => emit('onSummaryStopped', { reason }),
    onArticlesChanged,
  })
  // Hủy hàng đợi trước khi đóng database: các việc đang chạy phải trả bài về trạng thái cũ.
  app.on('will-quit', () => {
    queue.cancel()
    db.close()
  })
  const crawler = createCrawler({
    sources,
    articles,
    runs,
    connector: rss,
    logger,
    onProgress: (progress) => emit('onCrawlProgress', progress),
    onArticlesChanged,
    onCompleted: queue.afterCrawl,
  })

  // Khi phát triển, giao diện đến từ dev server của Vite để có hot reload.
  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  if (!devUrl) serveApp(join(import.meta.dirname, '../renderer'))

  const handlers = {
    ...createUs1Handlers({
      sources: createSourcesService(sources, rss),
      articles,
      runs,
      crawler,
      openExternal: (url) => shell.openExternal(url),
    }),
    ...createUs2Handlers({ articles, queue, settings, secrets, registry, content, logger }),
    ...createUs4Handlers(settings),
  }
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
    // Cửa sổ ẩn của connector `browser` không được giữ ứng dụng sống.
    app.quit()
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
