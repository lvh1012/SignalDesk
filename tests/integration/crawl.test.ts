import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceConnector } from '../../src/main/core/ports'
import { createCore } from '../fixtures/core'
import { atomFeed, rssFeed, startFixtureServer, type FixtureServer } from '../fixtures/server'

let server: FixtureServer
let dir: string
let file: string
let cores: ReturnType<typeof createCore>[] = []

beforeAll(async () => {
  server = await startFixtureServer()
})
afterAll(() => server.close())
beforeEach(() => {
  server.reset()
  dir = mkdtempSync(join(tmpdir(), 'signaldesk-crawl-'))
  file = join(dir, 'app.db')
})
afterEach(() => {
  for (const { db } of cores.splice(0)) if (db.isOpen) db.close()
  rmSync(dir, { recursive: true, force: true })
})

function open(overrides: Parameters<typeof createCore>[1] = {}) {
  const core = createCore(file, overrides)
  cores.push(core)
  return core
}

const titles = ({ articles }: ReturnType<typeof createCore>) =>
  articles.list({ limit: 100 }).items.map((article) => article.title)

const add = (core: ReturnType<typeof createCore>, path: string) =>
  core.sources.create({ feedUrl: server.url(path) })

const entry = (id: string) => ({
  title: `Bài ${id}`,
  link: `https://example.com/${id}`,
  guid: id,
  publishedAt: new Date(Date.UTC(2026, 11, 30, 0, Number(id.replace(/\D/g, '')))),
})

describe('crawl', () => {
  it('10 lần crawl liên tiếp có khởi động lại không tạo bài trùng', async () => {
    server.route('/a', rssFeed([entry('1'), entry('2')]))
    server.route('/b', atomFeed([entry('3')]))
    let core = open()
    await add(core, '/a')
    await add(core, '/b')

    const counts: number[][] = []
    for (let i = 0; i < 10; i++) {
      if (i === 5) {
        core.db.close()
        core = open()
      }
      const run = await core.crawl()
      counts.push([run.newCount, run.duplicateCount])
    }

    expect(counts).toEqual([[3, 0], ...Array.from({ length: 9 }, () => [0, 3])])
    expect(titles(core)).toEqual(['Bài 3', 'Bài 2', 'Bài 1'])
  })

  it('báo các bài mới khi lần crawl đã ghi xong', async () => {
    server.route('/a', rssFeed([entry('1'), entry('2')]))
    const onCompleted = vi.fn()
    const core = open({ onCompleted })
    await add(core, '/a')
    const run = await core.crawl()
    await core.crawl()

    expect(onCompleted.mock.calls).toEqual([
      [run.id, 'manual', core.articles.list({ limit: 100 }).items.map((item) => item.id).reverse()],
      [run.id + 1, 'manual', []],
    ])
  })

  it('cùng URL bài gốc từ hai nguồn chỉ tạo một bài', async () => {
    server.route('/a', rssFeed([{ title: 'Gốc', link: 'https://example.com/x', guid: 'a' }]))
    server.route(
      '/b',
      rssFeed([{ title: 'Trùng', link: 'https://EXAMPLE.com/x?utm_source=b#top', guid: 'b' }]),
    )
    const core = open()
    await add(core, '/a')
    await add(core, '/b')
    const run = await core.crawl()

    expect([run.newCount, run.duplicateCount]).toEqual([1, 1])
    expect(core.articles.list({ limit: 100 }).items).toHaveLength(1)
  })

  it('cùng GUID ở hai nguồn khác nhau là hai bài', async () => {
    server.route('/a', rssFeed([{ title: 'Của A', link: 'https://a.example.com/1', guid: '1' }]))
    server.route('/b', rssFeed([{ title: 'Của B', link: 'https://b.example.com/1', guid: '1' }]))
    const core = open()
    await add(core, '/a')
    await add(core, '/b')

    expect((await core.crawl()).newCount).toBe(2)
  })

  it('cùng GUID trong một nguồn là trùng dù URL đổi; thiếu cả GUID và URL thì bỏ qua', async () => {
    server.route('/a', rssFeed([{ title: 'Cũ', link: 'https://example.com/cu', guid: '1' }]))
    const core = open()
    const source = await add(core, '/a')
    await core.crawl()

    server.route(
      '/a',
      rssFeed([
        { title: 'Đổi URL', link: 'https://example.com/moi', guid: '1' },
        { title: 'Không khóa' },
      ]),
    )
    const run = await core.crawl()

    expect([run.newCount, run.duplicateCount, run.skippedCount]).toEqual([0, 1, 1])
    expect(core.sourcesRepo.get(source.id)?.lastWarning).toContain('bỏ qua 1 mục')
  })

  it('một nguồn lỗi không làm dừng nguồn khác; lỗi được xóa khi crawl lại thành công', async () => {
    server.route('/ok', rssFeed([entry('1')]))
    server.route('/down', rssFeed([], 'Nhịp Thị Trường'))
    server.route('/html', rssFeed([], 'Sẽ thành trang web'))
    const core = open()
    await add(core, '/ok')
    const down = await add(core, '/down')
    const html = await add(core, '/html')

    server.route('/down', { destroy: true })
    server.route('/html', { body: '<!doctype html><html><body>Bảo trì</body></html>' })
    const run = await core.crawl()

    expect(run).toMatchObject({ state: 'completed', newCount: 1 })
    expect(run.sourceErrors.map((error) => [error.sourceName, error.code]).sort()).toEqual([
      ['Nhịp Thị Trường', 'network'],
      ['Sẽ thành trang web', 'not_a_feed'],
    ])
    expect(core.sourcesRepo.get(down.id)).toMatchObject({
      lastError: expect.stringContaining('kết nối'),
      lastCrawledAt: expect.any(Number),
    })
    expect(core.sourcesRepo.get(html.id)?.lastError).toContain('không phải feed')

    server.route('/down', rssFeed([entry('2')]))
    await core.crawl()
    expect(core.sourcesRepo.get(down.id)?.lastError).toBeNull()
  })

  it('feed sai định dạng một phần: lấy bài đọc được, cảnh báo cho tới khi hết lỗi', async () => {
    server.route('/a', rssFeed([]))
    const core = open()
    const source = await add(core, '/a')

    server.route('/a', {
      body: '<rss version="2.0"><channel><item><title>Đọc được</title><guid>1</guid></item><item><title>Cụt',
    })
    await core.crawl()
    expect(titles(core)).toContain('Đọc được')
    expect(core.sourcesRepo.get(source.id)?.lastWarning).toContain('sai định dạng')

    server.route('/a', rssFeed([entry('2')]))
    await core.crawl()
    expect(core.sourcesRepo.get(source.id)?.lastWarning).toBeNull()
  })

  it('chỉ crawl nguồn đang bật', async () => {
    server.route('/a', rssFeed([entry('1')]))
    server.route('/b', rssFeed([entry('2')]))
    const core = open()
    await add(core, '/a')
    const b = await add(core, '/b')
    core.sources.setEnabled({ id: b.id, enabled: false })
    const before = server.requests.length
    await core.crawl()

    expect(server.requests.slice(before).map((request) => request.path)).toEqual(['/a'])
    expect(titles(core)).toEqual(['Bài 1'])
  })

  it('từ chối lần crawl thứ hai khi đang chạy', async () => {
    server.route('/a', rssFeed([entry('1')]))
    const core = open()
    await add(core, '/a')

    const first = core.crawler.start('manual')
    expect(() => core.crawler.start('manual')).toThrow(
      expect.objectContaining({ code: 'CRAWL_RUNNING' }),
    )
    expect(core.crawler.status()).toEqual({ doneSources: 0, totalSources: 1, newCount: 0 })
    await first.done

    expect(core.crawler.status()).toBeNull()
    expect(core.runs.recent(10)).toHaveLength(1)
    expect(core.onProgress).toHaveBeenLastCalledWith({
      doneSources: 1,
      totalSources: 1,
      newCount: 1,
    })
    expect(core.onArticlesChanged).toHaveBeenCalledExactlyOnceWith([expect.any(Number)])
  })

  it('đọc tối đa 5 nguồn song song', async () => {
    let active = 0
    let peak = 0
    const slow: SourceConnector = {
      kind: 'source',
      id: 'slow',
      probe: async (url) => ({ title: url }),
      fetchItems: async () => {
        peak = Math.max(peak, ++active)
        await new Promise((done) => setTimeout(done, 20))
        active--
        return { items: [], warnings: [] }
      },
    }
    const core = open({ connector: slow })
    for (let i = 0; i < 12; i++) await core.sources.create({ feedUrl: `https://example.com/${i}` })
    await core.crawl()

    expect(peak).toBe(5)
    expect(core.onProgress.mock.calls.at(-1)?.[0]).toMatchObject({ doneSources: 12 })
  })

  it('xóa rồi thêm lại cùng địa chỉ khôi phục nguồn cũ và không tạo bài trùng', async () => {
    server.route('/a', rssFeed([entry('1')]))
    const core = open()
    const source = await add(core, '/a')
    await core.crawl()
    core.sources.remove(source.id)

    expect(core.sources.list()).toEqual([])
    expect(titles(core)).toEqual(['Bài 1'])
    expect((await core.crawl()).newCount).toBe(0)

    const restored = await add(core, '/a')
    expect(restored.id).toBe(source.id)
    const run = await core.crawl()
    expect([run.newCount, run.duplicateCount]).toEqual([0, 1])
  })

  it('lần crawl còn dở khi ứng dụng bị ngắt được đánh dấu interrupted lúc khởi động', () => {
    const core = open()
    core.runs.start('manual', Date.now())
    core.db.close()

    expect(open().runs.recent(1)[0]).toMatchObject({
      state: 'interrupted',
      finishedAt: expect.any(Number),
    })
  })

  it('giữ 200 lần crawl gần nhất', () => {
    const core = open()
    // Một transaction, vì ghi riêng từng lần phải chờ đĩa và quá 5 giây trên runner CI.
    core.db.exec('BEGIN')
    for (let i = 0; i < 205; i++) core.runs.start('manual', i)
    core.db.exec('COMMIT')

    const runs = core.runs.recent(500)
    expect(runs).toHaveLength(200)
    expect(runs.at(-1)?.startedAt).toBe(5)
  })
})
