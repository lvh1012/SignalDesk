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
import {
  BACKGROUND_FLAG,
  createLifecycle,
  isBackgroundLaunch,
  type Lifecycle,
} from './app-lifecycle'
import { registerConnectors } from './connectors/register'
import { createContentService } from './core/content/content-service'
import { createWorkerExtract } from './core/content/extractor'
import { createHostLimiter } from './core/content/host-limiter'
import { createCrawler } from './core/crawl/crawler'
import { createSourcesService } from './core/crawl/sources-service'
import { ConnectorRegistry } from './core/registry'
import { createScheduleService } from './core/settings/schedule-service'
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
const background = isBackgroundLaunch(process.argv)

registerAppScheme()

// Khóa single-instance bảo đảm chỉ một tiến trình ghi dữ liệu. Lần mở thứ hai chỉ chuyển dòng lệnh
// cho tiến trình đang chạy rồi thoát.
if (app.requestSingleInstanceLock()) {
  const logger = createLogger(join(app.getPath('userData'), 'logs', 'main.log'))
  const fail = (error: unknown) => {
    logger.error('Ứng dụng gặp lỗi không chạy tiếp được', {
      error: error instanceof Error ? error : String(error),
    })
    // Chế độ nền không bao giờ mở hộp thoại (contracts/background-run.md).
    if (!background) {
      dialog.showErrorBox('SignalDesk', 'Không khởi động được ứng dụng. Xem log để biết chi tiết.')
    }
    app.exit(1)
  }
  // Không có listener này thì Electron tự hiện hộp thoại lỗi.
  if (background) process.on('uncaughtException', fail)
  // Mặc định Electron thoát khi hết cửa sổ; ở đây vòng đời quyết định khi nào thoát.
  app.on('window-all-closed', () => {})

  const started = start(logger, fail)
  app.on('second-instance', (_event, argv) => {
    // Khởi động hỏng đã được `fail` xử lý.
    void started.then(
      (lifecycle) => lifecycle.secondInstance(argv),
      () => {},
    )
  })
  started.then((lifecycle) => lifecycle.start(process.argv)).catch(fail)
} else {
  app.quit()
}

async function start(logger: Logger, fail: (error: unknown) => void): Promise<Lifecycle> {
  await app.whenReady()

  const db = openDatabase(join(app.getPath('userData'), 'signaldesk.db'))
  migrate(db, migrations)

  // Chạy từ mã nguồn thì electron.exe cần đường dẫn ứng dụng đứng trước cờ.
  const backgroundCommand = {
    command: process.execPath,
    args: [...(app.isPackaged ? [] : [app.getAppPath()]), BACKGROUND_FLAG],
  }
  const secrets = createSecretStore(db, safeStorage)
  const registry = new ConnectorRegistry()
  registerConnectors(registry, {
    fetch: (url, init) => net.fetch(url, init),
    articleSession: createArticleSession(),
    getApiKey: () => secrets.get(API_KEY),
    backgroundCommand,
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
  const shutdown = () => {
    queue.cancel()
    db.close()
  }
  app.on('will-quit', shutdown)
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
  const schedule = createScheduleService({
    settings,
    scheduler: registry.list('scheduler')[0],
    appPath: JSON.stringify(backgroundCommand),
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
    ...createUs2Handlers({
      articles,
      queue,
      settings,
      schedule,
      secrets,
      registry,
      content,
      logger,
    }),
    ...createUs4Handlers(settings),
  }
  registerHandlers(ipcMain, channels, handlers, {
    allowedOrigin: devUrl ? new URL(devUrl).origin : APP_ORIGIN,
    logger,
  })

  function showWindow(): void {
    if (mainWindow) return focusMainWindow()
    const window = createUiWindow({
      preloadPath: join(import.meta.dirname, '../preload/index.cjs'),
    })
    mainWindow = window
    window.once('ready-to-show', () => window.show())
    window.on('closed', () => {
      mainWindow = null
      void lifecycle.windowClosed()
    })
    window.loadURL(devUrl ?? APP_URL).catch((error: unknown) => {
      // Đóng cửa sổ khi đang tải cũng làm `loadURL` bị từ chối.
      if (!window.isDestroyed()) fail(error)
    })
    schedule.sync().catch((error: unknown) => {
      logger.error('Không ghi lại được lịch chạy nền', {
        error: error instanceof Error ? error : String(error),
      })
    })
  }

  const lifecycle = createLifecycle({
    crawler,
    queue,
    schedule,
    showWindow,
    quit(exitCode) {
      if (exitCode === 0) return app.quit()
      // `app.quit()` bỏ qua mã thoát, còn `app.exit()` không phát `will-quit` nên tự dọn trước.
      shutdown()
      app.exit(exitCode)
    },
    logger,
  })
  return lifecycle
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
