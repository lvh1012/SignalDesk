// Phiên riêng để tải trang bài viết: không quyền, không tải file, chặn địa chỉ nội bộ (research.md R9).

import { session } from 'electron'
import { isRequestAllowed } from '../core/content/request-guard'

export const ARTICLE_PARTITION = 'persist:articles'

/** Gọi sau khi `app` sẵn sàng. */
export function createArticleSession() {
  const articles = session.fromPartition(ARTICLE_PARTITION)
  // shortcut: danh sách host nội bộ được phép dùng chung cho cả phiên, nên trong lúc tải một bài ở
  // host đó thì trang khác đang tải song song cũng tới được; tách phiên theo host nếu cần chặn cả việc này.
  const allowed = new Map<string, number>()

  // Một số trang chặn User-Agent có tên ứng dụng hoặc "Electron".
  articles.setUserAgent(articles.getUserAgent().replace(/ (?:signaldesk|Electron)\/[\d.]+/gi, ''))
  articles.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  articles.setPermissionCheckHandler(() => false)
  articles.setDevicePermissionHandler(() => false)
  articles.on('will-download', (event) => event.preventDefault())

  const resolve = async (hostname: string) =>
    (await articles.resolveHost(hostname)).endpoints.map((endpoint) => endpoint.address)
  // Chạy cho cả từng chặng chuyển hướng.
  articles.webRequest.onBeforeRequest((details, callback) => {
    void isRequestAllowed(details.url, allowed, resolve).then((ok) => callback({ cancel: !ok }))
  })

  return {
    fetch: (url: string, init?: RequestInit) => articles.fetch(url, init),
    /** Cho phép `host:port` nội bộ cho tới khi gọi hàm trả về. */
    allowPrivateHost(host: string | null): () => void {
      if (!host) return () => {}
      allowed.set(host, (allowed.get(host) ?? 0) + 1)
      return () => {
        const count = allowed.get(host)! - 1
        if (count) allowed.set(host, count)
        else allowed.delete(host)
      }
    },
  }
}
export type ArticleSession = ReturnType<typeof createArticleSession>
