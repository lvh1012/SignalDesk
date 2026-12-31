// Connector `browser`: tải trang trong một cửa sổ ẩn, chạy script như trình duyệt thật (FR-013).

import { setTimeout as delay } from 'node:timers/promises'
import type { BrowserWindow } from 'electron'
import { isChallengeTitle, statusFailure } from '../../core/content/detect-block'
import type { ContentConnector, ContentRequest, ContentResult } from '../../core/ports'
import { ARTICLE_PARTITION, type ArticleSession } from '../../security/article-session'
import { createExternalWindow } from '../../security/windows'

const TIMEOUT_MS = 30_000
/** Tài nguyên phụ bị treo không được làm mất nội dung đã dựng xong. */
const LOAD_WAIT_MS = 15_000
/** Chờ script của trang dựng nội dung sau khi tải. */
const SETTLE_MS = 2_000
const POLL_MS = 500
const MAX_CHARS = 5 * 1024 * 1024

export function createBrowserContent({
  allowPrivateHost,
}: Pick<ArticleSession, 'allowPrivateHost'>): ContentConnector {
  let hidden: BrowserWindow | undefined
  let status = 0
  // Chỉ có một cửa sổ nên các lượt tải xếp hàng.
  let tail: Promise<unknown> = Promise.resolve()

  function hiddenWindow(): BrowserWindow {
    if (hidden && !hidden.isDestroyed()) return hidden
    hidden = createExternalWindow({ partition: ARTICLE_PARTITION, show: false })
    hidden.webContents.setAudioMuted(true)
    hidden.webContents.on('did-navigate', (_event, _url, code) => {
      status = code
    })
    return hidden
  }

  async function load(request: ContentRequest, signal: AbortSignal): Promise<ContentResult> {
    signal.throwIfAborted()
    const contents = hiddenWindow().webContents
    const abort = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
    const aborted = new Promise<never>((_, reject) => {
      abort.addEventListener('abort', () => reject(abort.reason as Error), { once: true })
    })
    const until = <T>(promise: Promise<T>) => Promise.race([promise, aborted])
    const release = allowPrivateHost(request.allowedPrivateHost)
    status = 0
    try {
      const loaded = contents.loadURL(request.url).catch((error: { code?: string }) => {
        // Trang tự điều hướng tiếp (ví dụ sau thử thách) làm lượt tải đầu bị hủy.
        if (error.code !== 'ERR_ABORTED') throw error
      })
      await until(Promise.race([loaded, delay(LOAD_WAIT_MS)]))
      await until(delay(SETTLE_MS))
      // Thử thách tự động có thể tự qua; chờ tới hết giờ.
      while (isChallengeTitle(contents.getTitle())) await until(delay(POLL_MS))

      const failure = statusFailure(status)
      if (failure) return { ok: false, reason: failure }
      // Đọc trong world riêng để script của trang không thay được kết quả.
      const html = (await until(
        contents.executeJavaScriptInIsolatedWorld(999, [
          { code: 'document.documentElement.outerHTML' },
        ]),
      )) as string
      if (html.length > MAX_CHARS) return { ok: false, reason: 'not_article' }
      return { ok: true, html, finalUrl: contents.getURL() }
    } catch {
      signal.throwIfAborted()
      if (!abort.aborted) return { ok: false, reason: 'http_error' }
      return { ok: false, reason: isChallengeTitle(contents.getTitle()) ? 'challenge' : 'timeout' }
    } finally {
      release()
      // Dừng script của trang trong lúc cửa sổ chờ lượt sau.
      if (!contents.isDestroyed()) void contents.loadURL('about:blank').catch(() => {})
    }
  }

  return {
    kind: 'content',
    id: 'browser',
    order: 20,
    fetchHtml(request, signal) {
      const result = tail.then(() => load(request, signal))
      tail = result.catch(() => {})
      return result
    },
    async verifyInteractively({ url, allowedPrivateHost }) {
      const release = allowPrivateHost(allowedPrivateHost)
      try {
        const window = createExternalWindow({ partition: ARTICLE_PARTITION, show: true })
        const closed = new Promise<void>((resolve) => window.once('closed', () => resolve()))
        // Lỗi tải hiện ngay trong cửa sổ; người dùng đóng là xong.
        void window.loadURL(url).catch(() => {})
        await closed
      } finally {
        release()
      }
    },
  }
}
