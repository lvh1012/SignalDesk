// Connector `http`: tải HTML bằng một yêu cầu đơn giản trong phiên bài viết (FR-012).

import { decodeText } from '../../core/content/decode'
import { statusFailure } from '../../core/content/detect-block'
import type { ContentConnector } from '../../core/ports'
import type { ArticleSession } from '../../security/article-session'

const MAX_BYTES = 5 * 1024 * 1024
const TIMEOUT_MS = 15_000

export function createHttpContent({ fetch, allowPrivateHost }: ArticleSession): ContentConnector {
  return {
    kind: 'content',
    id: 'http',
    order: 10,
    async fetchHtml({ url, allowedPrivateHost }, signal) {
      const abort = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
      const release = allowPrivateHost(allowedPrivateHost)
      try {
        const response = await fetch(url, {
          signal: abort,
          // Giữ cookie người dùng có được sau khi tự xác minh trong ứng dụng.
          credentials: 'include',
          headers: { accept: 'text/html,application/xhtml+xml' },
        })
        const contentType = response.headers.get('content-type')
        const failure =
          statusFailure(response.status) ?? (/html/i.test(contentType ?? '') ? null : 'not_article')
        if (failure) {
          await response.body?.cancel()
          return { ok: false, reason: failure }
        }

        const chunks: Uint8Array[] = []
        let size = 0
        // Đọc theo từng phần để dừng sớm, vì `content-length` có thể thiếu hoặc sai.
        for await (const chunk of response.body ?? []) {
          size += chunk.byteLength
          if (size > MAX_BYTES) return { ok: false, reason: 'not_article' }
          chunks.push(chunk)
        }
        const html = decodeText(Buffer.concat(chunks), contentType)
        return { ok: true, html, finalUrl: response.url || url }
      } catch {
        signal.throwIfAborted()
        return { ok: false, reason: abort.aborted ? 'timeout' : 'http_error' }
      } finally {
        release()
      }
    },
  }
}
