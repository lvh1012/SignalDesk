// Điều phối một lần crawl (FR-005, FR-009 đến FR-011). Chỉ một lần chạy tại một thời điểm.

import type { CrawlProgress, CrawlTrigger } from '../../../shared/crawl'
import type { Source } from '../../../shared/source'
import type { ArticlesRepo } from '../../db/articles-repo'
import type { CrawlResult, CrawlRunsRepo } from '../../db/crawl-runs-repo'
import type { SourcesRepo } from '../../db/sources-repo'
import type { Logger } from '../../logging'
import { AppError, SourceError } from '../errors'
import type { SourceConnector } from '../ports'
import { canonicalizeUrl } from './canonical-url'

const PARALLEL_SOURCES = 5

export interface CrawlerOptions {
  sources: SourcesRepo
  articles: ArticlesRepo
  runs: CrawlRunsRepo
  connector: SourceConnector
  logger: Logger
  /** Gọi sau mỗi nguồn và một lần nữa khi lần crawl đã được ghi xong. */
  onProgress(progress: CrawlProgress): void
  onArticlesChanged(ids: number[]): void
  /** Gọi khi một lần crawl đã đọc xong mọi feed, với các bài vừa thêm. */
  onCompleted?(runId: number, trigger: CrawlTrigger, newIds: number[]): void
}

export function createCrawler(options: CrawlerOptions) {
  const { sources, articles, runs, connector, logger } = options
  let current: CrawlProgress | null = null

  async function crawlSource(
    source: Source,
    result: CrawlResult,
    newIds: number[],
  ): Promise<void> {
    try {
      const { items, warnings } = await connector.fetchItems(
        source.feedUrl,
        new AbortController().signal,
      )
      const keyed = items
        .map((item) => ({ ...item, canonicalUrl: item.url ? canonicalizeUrl(item.url) : null }))
        .filter((item) => item.guid || item.canonicalUrl)
      const skipped = items.length - keyed.length
      const now = Date.now()
      const { ids, duplicates } = articles.insertNew(source.id, keyed, now)

      const notes = skipped ? [...warnings, `bỏ qua ${skipped} mục không có GUID và URL`] : warnings
      sources.recordSuccess(source.id, now, notes.join('; ') || null)
      result.newCount += ids.length
      result.duplicateCount += duplicates
      result.skippedCount += skipped
      newIds.push(...ids)
      if (ids.length) options.onArticlesChanged(ids)
    } catch (error) {
      const known = error instanceof SourceError
      if (!known) {
        logger.error('Lỗi khi crawl nguồn', {
          sourceId: source.id,
          error: error instanceof Error ? error : String(error),
        })
      }
      const message = known ? error.message : 'lỗi không xác định, xem log'
      result.sourceErrors.push({
        sourceId: source.id,
        sourceName: source.name,
        code: known ? error.code : 'internal',
        message,
      })
      sources.recordFailure(source.id, Date.now(), message)
    }
  }

  async function run(
    runId: number,
    trigger: CrawlTrigger,
    queue: Source[],
    progress: CrawlProgress,
  ): Promise<void> {
    const newIds: number[] = []
    const result: CrawlResult = {
      state: 'interrupted',
      newCount: 0,
      duplicateCount: 0,
      skippedCount: 0,
      sourceErrors: [],
    }
    try {
      // `allSettled` để không coi là đã xong khi một nhánh ném lỗi mà nhánh khác còn chạy.
      const workers = await Promise.allSettled(
        Array.from({ length: PARALLEL_SOURCES }, async () => {
          for (let source = queue.shift(); source; source = queue.shift()) {
            await crawlSource(source, result, newIds)
            progress.doneSources++
            progress.newCount = result.newCount
            options.onProgress({ ...progress })
          }
        }),
      )
      const failed = workers.find((worker) => worker.status === 'rejected')
      if (failed) throw failed.reason
      result.state = 'completed'
    } finally {
      current = null
      runs.finish(runId, result, Date.now())
      options.onProgress({ ...progress })
    }
    options.onCompleted?.(runId, trigger, newIds)
  }

  return {
    /** Trả về ngay; `done` hoàn tất khi lần crawl đã được ghi xong và không bao giờ bị từ chối. */
    start(trigger: CrawlTrigger): { runId: number; done: Promise<void> } {
      if (current) throw new AppError('CRAWL_RUNNING', 'Đang có một lần crawl chạy.')
      const queue = sources.listEnabled()
      const runId = runs.start(trigger, Date.now())
      current = { doneSources: 0, totalSources: queue.length, newCount: 0 }
      const done = run(runId, trigger, queue, current).catch((error: unknown) => {
        logger.error('Lần crawl bị ngắt', {
          runId,
          error: error instanceof Error ? error : String(error),
        })
      })
      return { runId, done }
    },
    status: (): CrawlProgress | null => current && { ...current },
  }
}
export type Crawler = ReturnType<typeof createCrawler>
