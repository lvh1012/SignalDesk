// Handler của US1: nguồn, crawl và bài viết (contracts/ipc.md).

import type { us1Channels } from '../../shared/ipc'
import { isWebUrl } from '../../shared/url'
import type { Crawler } from '../core/crawl/crawler'
import type { SourcesService } from '../core/crawl/sources-service'
import { AppError } from '../core/errors'
import type { ArticlesRepo } from '../db/articles-repo'
import type { CrawlRunsRepo } from '../db/crawl-runs-repo'
import type { Handlers } from './router'

const RECENT_RUNS = 10

export interface Us1Dependencies {
  sources: SourcesService
  articles: ArticlesRepo
  runs: CrawlRunsRepo
  crawler: Crawler
  openExternal(url: string): Promise<void>
}

export function createUs1Handlers({
  sources,
  articles,
  runs,
  crawler,
  openExternal,
}: Us1Dependencies): Handlers<typeof us1Channels> {
  function findArticle(id: number) {
    const article = articles.get(id)
    if (!article) throw new AppError('NOT_FOUND', 'Không tìm thấy bài viết.')
    return article
  }

  return {
    'sources.list': () => sources.list(),
    'sources.create': (input) => sources.create(input),
    'sources.update': (input) => sources.update(input),
    'sources.setEnabled': (input) => sources.setEnabled(input),
    'sources.remove': ({ id }) => {
      sources.remove(id)
      return null
    },
    'crawl.start': () => ({ runId: crawler.start('manual').runId }),
    'crawl.status': () => ({ current: crawler.status(), recent: runs.recent(RECENT_RUNS) }),
    'articles.list': (filter) => articles.list(filter),
    'articles.get': ({ id }) => findArticle(id),
    'articles.openOriginal': async ({ id }) => {
      const { url } = findArticle(id)
      // Kiểm tra lại dù connector đã lọc: URL này được giao cho hệ điều hành mở.
      if (!url || !isWebUrl(url)) {
        throw new AppError('NOT_FOUND', 'Bài này không có địa chỉ bài gốc.')
      }
      await openExternal(url)
      return null
    },
  }
}
