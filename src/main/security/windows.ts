// Nơi duy nhất tạo cửa sổ (constitution II).

import { BrowserWindow, type WebContents, type WebPreferences } from 'electron'
import { isWebUrl } from '../../shared/url'

const SECURE_PREFERENCES = {
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  sandbox: true,
  webSecurity: true,
  webviewTag: false,
} as const satisfies WebPreferences

/** Tài liệu nằm ngay trong trang, không đọc được tài nguyên của máy. */
const IN_PAGE_URL = /^(about|blob|data):/

interface Navigation {
  url: string
  isMainFrame: boolean
  preventDefault(): void
}

function restrict(contents: WebContents, isAllowed: (navigation: Navigation) => boolean): void {
  const guard = (navigation: Navigation) => {
    if (!isAllowed(navigation)) navigation.preventDefault()
  }
  contents.on('will-navigate', guard)
  contents.on('will-redirect', guard)
  contents.on('will-frame-navigate', guard)
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

/** Cửa sổ giao diện: có preload, chặn mọi điều hướng. Hiện khi gọi `show()`. */
export function createUiWindow({ preloadPath }: { preloadPath: string }): BrowserWindow {
  const window = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 720,
    minHeight: 480,
    show: false,
    webPreferences: { ...SECURE_PREFERENCES, preload: preloadPath },
  })
  // Ngoại lệ duy nhất là tải lại đúng trang đang mở (HMR khi phát triển), vốn không đi nơi khác.
  restrict(
    window.webContents,
    ({ url, isMainFrame }) => isMainFrame && url === window.webContents.getURL(),
  )
  return window
}

/**
 * Cửa sổ tải trang ngoài: không preload, chỉ điều hướng `http`, `https`. `partition` bắt buộc vì
 * session mặc định phục vụ `app://` cho giao diện.
 */
export function createExternalWindow(options: {
  partition: string
  show: boolean
}): BrowserWindow {
  const window = new BrowserWindow({
    width: 1000,
    height: 750,
    show: options.show,
    webPreferences: {
      ...SECURE_PREFERENCES,
      partition: options.partition,
      // Hộp thoại của trang trong cửa sổ ẩn sẽ treo lượt tải.
      disableDialogs: !options.show,
    },
  })
  // Trang không được chặn việc rời đi hay đóng cửa sổ bằng `beforeunload`.
  window.webContents.on('will-prevent-unload', (event) => event.preventDefault())
  restrict(
    window.webContents,
    ({ url, isMainFrame }) => isWebUrl(url) || (!isMainFrame && IN_PAGE_URL.test(url)),
  )
  return window
}
