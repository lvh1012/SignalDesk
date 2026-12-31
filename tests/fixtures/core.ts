// Lắp ráp phần lõi của US1 trên một database thật, như src/main/index.ts, cho contract và integration test.

import { vi } from 'vitest'
import { createRssSource } from '../../src/main/connectors/source-rss'
import { createCrawler, type CrawlerOptions } from '../../src/main/core/crawl/crawler'
import { createSourcesService } from '../../src/main/core/crawl/sources-service'
import { createArticlesRepo } from '../../src/main/db/articles-repo'
import { openDatabase } from '../../src/main/db/connection'
import { createCrawlRunsRepo } from '../../src/main/db/crawl-runs-repo'
import { migrate } from '../../src/main/db/migrate'
import { migrations } from '../../src/main/db/migrations'
import { createSourcesRepo } from '../../src/main/db/sources-repo'

export function createCore(file: string, overrides: Partial<CrawlerOptions> = {}) {
  const db = openDatabase(file)
  migrate(db, migrations)
  const connector = overrides.connector ?? createRssSource()
  const sourcesRepo = createSourcesRepo(db)
  const articles = createArticlesRepo(db)
  const runs = createCrawlRunsRepo(db)
  runs.interruptRunning(Date.now())
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const onProgress = vi.fn()
  const onArticlesChanged = vi.fn()
  const sources = createSourcesService(sourcesRepo, connector)
  const crawler = createCrawler({
    sources: sourcesRepo,
    articles,
    runs,
    connector,
    logger,
    onProgress,
    onArticlesChanged,
    ...overrides,
  })

  /** Chạy một lần crawl tới khi xong và trả bản ghi của nó. */
  async function crawl() {
    const { done } = crawler.start('manual')
    await done
    return runs.recent(1)[0]!
  }

  return {
    db,
    sourcesRepo,
    articles,
    runs,
    sources,
    crawler,
    logger,
    onProgress,
    onArticlesChanged,
    crawl,
  }
}
