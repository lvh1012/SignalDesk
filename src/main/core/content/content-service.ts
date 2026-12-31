// Chuỗi lấy nội dung: thử connector theo `order`, thất bại thì bài dùng nội dung feed (FR-012, FR-017).

import type { ContentFailure } from '../../../shared/article'
import { isWebUrl } from '../../../shared/url'
import { NO_TITLE, type ArticlesRepo, type SummaryArticle } from '../../db/articles-repo'
import type { Logger } from '../../logging'
import type { ContentConnector, ContentRequest } from '../ports'
import { detectBlock } from './detect-block'
import type { Extract } from './extractor'
import type { HostLimiter } from './host-limiter'

export interface ContentServiceOptions {
  connectors: readonly ContentConnector[]
  extract: Extract
  limiter: HostLimiter
  articles: Pick<ArticlesRepo, 'setFullContent' | 'setContentFailure'>
  logger: Logger
}

/** Host nội bộ chỉ được phép khi người dùng đã tự thêm feed ở chính host đó (research.md R9). */
function requestFor(url: string, feedUrl: string): ContentRequest {
  const { host } = new URL(url)
  return { url, allowedPrivateHost: URL.parse(feedUrl)?.host === host ? host : null }
}

export function createContentService(options: ContentServiceOptions) {
  const { extract, limiter, articles, logger } = options
  const connectors = [...options.connectors].sort((a, b) => a.order - b.order)

  async function attempt(
    connector: ContentConnector,
    request: ContentRequest,
    article: SummaryArticle,
    signal: AbortSignal,
  ): Promise<{ text: string } | { failure: ContentFailure }> {
    try {
      const result = await limiter.run(new URL(request.url).host, async () => {
        signal.throwIfAborted()
        return connector.fetchHtml(request, signal)
      })
      if (!result.ok) return { failure: result.reason }
      const page = await extract(result.html, result.finalUrl, signal)
      if (!page) return { failure: 'not_article' }
      const failure = detectBlock(result.html, page, {
        title: article.title === NO_TITLE ? '' : article.title,
        content: article.feedContent,
      })
      return failure ? { failure } : { text: page.text }
    } catch (error) {
      signal.throwIfAborted()
      logger.warn('Lỗi khi lấy nội dung', {
        connector: connector.id,
        articleId: article.id,
        error: error instanceof Error ? error : String(error),
      })
      return { failure: 'http_error' }
    }
  }

  return {
    /** Ghi toàn văn hoặc lý do không lấy được vào bài; trả true nếu lấy được. */
    async fetch(article: SummaryArticle, signal: AbortSignal): Promise<boolean> {
      const { id, url, feedUrl } = article
      if (!url || !isWebUrl(url)) {
        articles.setContentFailure(id, 'no_url')
        return false
      }
      const request = requestFor(url, feedUrl)
      const { host } = new URL(url)
      let failure: ContentFailure = 'blocked'
      if (!limiter.isPaused(host)) {
        for (const connector of connectors) {
          const result = await attempt(connector, request, article, signal)
          signal.throwIfAborted()
          if ('text' in result) {
            limiter.recordSuccess(host)
            articles.setFullContent(id, result.text)
            return true
          }
          failure = result.failure
        }
        if (failure === 'blocked' || failure === 'challenge') limiter.recordBlock(host)
      }
      articles.setContentFailure(id, failure)
      return false
    },

    /** Mở trang cho người dùng tự xác minh; khi họ đóng cửa sổ thì host được thử lại (FR-014). */
    async verify({ url, feedUrl }: Pick<SummaryArticle, 'url' | 'feedUrl'>): Promise<void> {
      const connector = connectors.find((candidate) => candidate.verifyInteractively)
      if (!url || !isWebUrl(url) || !connector?.verifyInteractively) return
      await connector.verifyInteractively(requestFor(url, feedUrl))
      limiter.recordSuccess(new URL(url).host)
    },
  }
}
export type ContentService = ReturnType<typeof createContentService>
