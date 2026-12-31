// contracts/background-run.md: tiến trình đang chạy, quy tắc đóng cửa sổ và điều kiện thoát.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_FLAG, createLifecycle } from '../../src/main/app-lifecycle'
import { createCrawler, type CrawlerOptions } from '../../src/main/core/crawl/crawler'
import { LlmError, SourceError } from '../../src/main/core/errors'
import type { FeedItem, LlmResponse, SourceConnector } from '../../src/main/core/ports'
import { createScheduleService } from '../../src/main/core/settings/schedule-service'
import { fakeScheduler } from '../fixtures/scheduler'
import { createSummaryCore, fakeLlm, LONG_CONTENT, reply } from '../fixtures/summary'

const BACKGROUND = ['SignalDesk.exe', BACKGROUND_FLAG]
const GUI = ['SignalDesk.exe']

let dir: string
let core: ReturnType<typeof createSummaryCore>

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'signaldesk-background-'))
})
afterEach(() => {
  core.queue.cancel()
  core.db.close()
  rmSync(dir, { recursive: true, force: true })
})

const items = (...ids: string[]): FeedItem[] =>
  ids.map((id) => ({
    guid: id,
    url: `https://example.com/${id}`,
    title: `Bài ${id}`,
    publishedAt: Date.UTC(2026, 11, 30),
    content: LONG_CONTENT,
  }))

/** Mỗi lượt đọc feed chờ tới khi test trả kết quả, và bỏ ngang khi bị hủy. */
function heldSource() {
  const reads: { finish(feed: FeedItem[]): void; fail(error: Error): void }[] = []
  const connector: SourceConnector = {
    kind: 'source',
    id: 'held',
    probe: async () => ({ title: 'Nguồn' }),
    fetchItems: (_url, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error))
        reads.push({
          finish: (feed) => resolve({ items: feed, warnings: [] }),
          fail: reject,
        })
      }),
  }
  return { reads, connector }
}

/** LLM giữ mọi yêu cầu cho tới khi `release`. */
function holdLlm(llm: ReturnType<typeof fakeLlm>) {
  const held: (() => void)[] = []
  llm.generate.mockImplementation(
    (_request, signal) =>
      new Promise<LlmResponse>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error))
        held.push(() => resolve(reply()))
      }),
  )
  return {
    held,
    release() {
      llm.generate.mockImplementation(async () => reply())
      for (const resolve of held.splice(0)) resolve()
    },
  }
}

function setup({ enabled = true, crawler: overrides = {} as Partial<CrawlerOptions> } = {}) {
  const llm = fakeLlm()
  core = createSummaryCore(join(dir, 'app.db'), llm)
  core.settings.update({ 'schedule.enabled': enabled })
  const { reads, connector } = heldSource()
  const scheduler = fakeScheduler()
  const crawler = createCrawler({
    sources: core.sourcesRepo,
    articles: core.articles,
    runs: core.runs,
    connector,
    logger: core.logger,
    onProgress: vi.fn(),
    onArticlesChanged: core.onArticlesChanged,
    onCompleted: core.queue.afterCrawl,
    ...overrides,
  })
  const showWindow = vi.fn()
  const quit = vi.fn()
  const lifecycle = createLifecycle({
    crawler,
    queue: core.queue,
    schedule: createScheduleService({ settings: core.settings, scheduler, appPath: 'x' }),
    showWindow,
    quit,
    logger: core.logger,
  })
  const read = async (index = 0) => {
    await vi.waitFor(() => expect(reads.length).toBeGreaterThan(index))
    return reads[index]!
  }
  const articleStatuses = () =>
    core.articles.list({ limit: 100 }).items.map((article) => article.status)
  const runs = () => core.runs.recent(10).reverse()

  return { llm, crawler, scheduler, showWindow, quit, lifecycle, reads, read, articleStatuses, runs }
}

/** Cho các việc bất đồng bộ đang chờ chạy hết. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('chế độ nền', () => {
  it('crawl theo lịch, tóm tắt xong rồi thoát với mã 0 mà không mở cửa sổ', async () => {
    const app = setup()
    const started = app.lifecycle.start(BACKGROUND)
    ;(await app.read()).finish(items('1', '2'))
    await started

    expect(app.quit.mock.calls).toEqual([[0]])
    expect(app.showWindow).not.toHaveBeenCalled()
    expect(app.runs()).toMatchObject([{ trigger: 'scheduled', state: 'completed', newCount: 2 }])
    expect(app.articleStatuses()).toEqual(['summarized', 'summarized'])
  })

  it('nguồn lỗi và hàng đợi bị dừng vẫn là hoàn tất', async () => {
    const app = setup()
    core.sourcesRepo.insert('Nguồn 2', 'https://example.com/2')
    app.llm.generate.mockRejectedValue(new LlmError('auth', 'sai key'))
    const started = app.lifecycle.start(BACKGROUND)
    ;(await app.read(0)).finish(items('1'))
    ;(await app.read(1)).fail(new SourceError('network', 'không kết nối được'))
    await started

    expect(app.quit.mock.calls).toEqual([[0]])
    expect(app.runs()).toMatchObject([
      { state: 'completed', summaryStopReason: 'auth', sourceErrors: [{ code: 'network' }] },
    ])
    expect(app.articleStatuses()).toEqual(['pending'])
  })

  it.each([
    ['ngay khi bắt đầu', { sources: { listEnabled: thrower } }],
    ['giữa chừng', { onProgress: thrower }],
  ])('không chạy được %s thì thoát với mã 1', async (_name, crawler) => {
    const app = setup({ crawler: crawler as unknown as Partial<CrawlerOptions> })
    const started = app.lifecycle.start(BACKGROUND)
    await settle()
    app.reads[0]?.finish(items('1'))
    await started

    expect(app.quit.mock.calls).toEqual([[1]])
    expect(core.logger.error).toHaveBeenCalled()
  })

  it('lịch đã tắt thì gỡ task và thoát, không crawl', async () => {
    const app = setup({ enabled: false })
    await app.lifecycle.start(BACKGROUND)

    expect(app.scheduler.disable).toHaveBeenCalledOnce()
    expect(app.quit.mock.calls).toEqual([[0]])
    expect(app.runs()).toEqual([])
  })
})

function thrower(): never {
  throw new Error('hỏng')
}

describe('khi đã có tiến trình đang chạy', () => {
  it('giao diện nhận lượt chạy theo lịch trong cùng tiến trình', async () => {
    const app = setup()
    await app.lifecycle.start(GUI)
    app.lifecycle.secondInstance(BACKGROUND)
    ;(await app.read()).finish(items('1'))
    await app.crawler.idle()
    await core.queue.idle()

    expect(app.runs()).toMatchObject([{ trigger: 'scheduled', state: 'completed' }])
    // Không kéo cửa sổ lên khi người dùng không mở ứng dụng.
    expect(app.showWindow).toHaveBeenCalledOnce()
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('crawl nền đang chạy: mở ứng dụng thì thấy tiến độ, không có lần crawl thứ hai', async () => {
    const app = setup()
    const started = app.lifecycle.start(BACKGROUND)
    await app.read()

    app.lifecycle.secondInstance(GUI)
    app.lifecycle.secondInstance(BACKGROUND)
    expect(app.showWindow).toHaveBeenCalledOnce()
    expect(app.crawler.status()).toEqual({ doneSources: 0, totalSources: 1, newCount: 0 })
    expect(() => app.crawler.start('manual')).toThrow(/Đang có một lần crawl/)

    app.reads[0]!.finish(items('1'))
    await started
    expect(app.reads).toHaveLength(1)
    expect(app.quit).not.toHaveBeenCalled()

    await app.lifecycle.windowClosed()
    expect(app.quit.mock.calls).toEqual([[0]])
  })

  it('chỉ còn hàng đợi tóm tắt: lượt mới crawl bình thường và nối bài vào hàng đợi', async () => {
    const app = setup()
    const llm = holdLlm(app.llm)
    const started = app.lifecycle.start(BACKGROUND)
    ;(await app.read(0)).finish(items('1'))
    await vi.waitFor(() => expect(llm.held).toHaveLength(1))

    app.lifecycle.secondInstance(BACKGROUND)
    ;(await app.read(1)).finish(items('1', '2'))
    await settle()
    expect(app.quit).not.toHaveBeenCalled()

    llm.release()
    await started
    expect(app.articleStatuses()).toEqual(['summarized', 'summarized'])
    expect(app.runs().map((run) => [run.trigger, run.newCount])).toEqual([
      ['scheduled', 1],
      ['scheduled', 1],
    ])
    expect(app.quit.mock.calls).toEqual([[0]])
  })
})

describe('đóng cửa sổ', () => {
  it('việc scheduled chạy tiếp rồi tiến trình thoát', async () => {
    const app = setup()
    await app.lifecycle.start(GUI)
    app.lifecycle.secondInstance(BACKGROUND)
    const closed = app.lifecycle.windowClosed()
    await settle()
    expect(app.quit).not.toHaveBeenCalled()

    ;(await app.read()).finish(items('1'))
    await closed
    expect(app.articleStatuses()).toEqual(['summarized'])
    expect(app.quit.mock.calls).toEqual([[0]])
  })

  it('crawl và bài manual dừng ngay, bài dở dang về trạng thái trước', async () => {
    const app = setup()
    const llm = holdLlm(app.llm)
    await app.lifecycle.start(GUI)
    void app.crawler.start('manual')
    ;(await app.read(0)).finish(items('1'))
    await vi.waitFor(() => expect(llm.held).toHaveLength(1))
    void app.crawler.start('manual')
    await app.read(1)

    await app.lifecycle.windowClosed()

    expect(app.quit.mock.calls).toEqual([[0]])
    expect(app.articleStatuses()).toEqual(['pending'])
    expect(app.runs()).toMatchObject([
      { state: 'completed' },
      { state: 'interrupted', sourceErrors: [] },
    ])
    expect(core.sourcesRepo.list()[0]!.lastError).toBeNull()
  })

  it('bỏ bài manual đang chạy thì bài scheduled xếp sau vẫn được tóm tắt', async () => {
    const app = setup()
    const llm = holdLlm(app.llm)
    await app.lifecycle.start(GUI)
    const manual = core.addArticles(1)
    core.queue.run(manual[0]!)
    await vi.waitFor(() => expect(llm.held).toHaveLength(1))
    app.lifecycle.secondInstance(BACKGROUND)
    ;(await app.read()).finish(items('moi'))
    await vi.waitFor(() => expect(core.queue.status().current?.total).toBe(2))

    llm.held.splice(0)
    app.llm.generate.mockImplementation(async () => reply())
    await app.lifecycle.windowClosed()

    expect(core.articles.get(manual[0]!)!.status).toBe('pending')
    expect(app.articleStatuses().sort()).toEqual(['pending', 'summarized'])
    expect(app.quit.mock.calls).toEqual([[0]])
  })
})
