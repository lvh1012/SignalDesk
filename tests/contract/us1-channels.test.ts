import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerHandlers, type SenderEvent } from '../../src/main/ipc/router'
import { createUs1Handlers } from '../../src/main/ipc/us1-handlers'
import { events, us1Channels } from '../../src/shared/ipc'
import type { Result } from '../../src/shared/result'
import { createCore } from '../fixtures/core'
import { rssFeed, startFixtureServer, type FixtureServer } from '../fixtures/server'

type Listener = (event: SenderEvent, ...args: unknown[]) => Promise<Result<unknown>>

const APP: SenderEvent = { senderFrame: { origin: 'app://bundle' } }

let server: FixtureServer
let dir: string
let core: ReturnType<typeof createCore>
let openExternal: ReturnType<typeof vi.fn<(url: string) => Promise<void>>>
const listeners = new Map<string, Listener>()

beforeAll(async () => {
  server = await startFixtureServer()
})
afterAll(() => server.close())

beforeEach(async () => {
  server.reset()
  server.route(
    '/feed',
    rssFeed(
      [
        { title: 'Bài một', link: 'https://example.com/1', guid: '1', content: 'Nội dung' },
        { title: 'Không có URL', guid: '2' },
      ],
      'Nguồn một',
    ),
  )
  server.route('/other', rssFeed([], 'Nguồn hai'))
  server.route('/page', { body: '<!doctype html><html><body>trang web</body></html>' })

  dir = mkdtempSync(join(tmpdir(), 'signaldesk-ipc-'))
  core = createCore(join(dir, 'app.db'))
  openExternal = vi.fn(async () => {})
  registerHandlers(
    { handle: (channel, listener) => void listeners.set(channel, listener) },
    us1Channels,
    createUs1Handlers({ ...core, openExternal }),
    { allowedOrigin: 'app://bundle', logger: core.logger },
  )
})

afterEach(() => {
  core.db.close()
  rmSync(dir, { recursive: true, force: true })
})

function invoke(channel: keyof typeof us1Channels, input?: unknown, event = APP) {
  return listeners.get(channel)!(event, input)
}

async function data<T = Record<string, unknown>>(
  channel: keyof typeof us1Channels,
  input?: unknown,
): Promise<T> {
  const result = await invoke(channel, input)
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.data as T
}

/** Thêm nguồn và crawl một lần. */
async function seed() {
  const source = await data<{ id: number }>('sources.create', { feedUrl: server.url('/feed') })
  await core.crawl()
  const { items } = await data<{ items: { id: number; title: string }[] }>('articles.list', {
    limit: 10,
  })
  const article = (title: string) => items.find((item) => item.title === title)!.id
  return { source, article }
}

const snapshot = () =>
  JSON.stringify(
    ['sources', 'articles', 'crawl_runs'].map((table) =>
      core.db.prepare(`SELECT * FROM ${table}`).all(),
    ),
  )

const error = (code: string) => ({ ok: false, error: { code } })

const VALID: Record<keyof typeof us1Channels, unknown> = {
  'sources.list': undefined,
  'sources.create': { feedUrl: 'https://example.com/f' },
  'sources.update': { id: 1, name: 'Tên' },
  'sources.setEnabled': { id: 1, enabled: false },
  'sources.remove': { id: 1 },
  'crawl.start': undefined,
  'crawl.status': undefined,
  'articles.list': { limit: 10 },
  'articles.get': { id: 1 },
  'articles.openOriginal': { id: 1 },
}

const WRONG_TYPE: [keyof typeof us1Channels, unknown][] = [
  ['sources.list', {}],
  ['sources.create', { feedUrl: 'file:///c:/a' }],
  ['sources.create', { feedUrl: 'https://example.com/f', name: 'x'.repeat(201) }],
  ['sources.create', { feedUrl: 'https://example.com/f', name: '   ' }],
  ['sources.update', { id: '1' }],
  ['sources.update', { id: 1, feedUrl: 'javascript:alert(1)' }],
  ['sources.setEnabled', { id: 1, enabled: 'false' }],
  ['sources.remove', { id: 0 }],
  ['crawl.start', {}],
  ['crawl.status', 1],
  ['articles.list', { limit: 0 }],
  ['articles.list', { limit: 101 }],
  ['articles.list', { limit: 10, status: 'khac' }],
  ['articles.list', { limit: 10, cursor: '1' }],
  ['articles.get', { id: 1.5 }],
  ['articles.openOriginal', { url: 'https://example.com' }],
]

describe('contract: channel của US1', () => {
  it('định nghĩa đúng các channel và sự kiện của contracts/ipc.md', () => {
    expect([...listeners.keys()]).toEqual(Object.keys(VALID))
    expect(Object.keys(events)).toEqual([
      'onCrawlProgress',
      'onArticlesChanged',
      'onSummaryProgress',
      'onSummaryStopped',
    ])
  })

  it.each(WRONG_TYPE)('%s từ chối %j và không đổi database', async (channel, input) => {
    await seed()
    const before = snapshot()
    await expect(invoke(channel, input)).resolves.toMatchObject(error('INVALID_INPUT'))
    expect(snapshot()).toBe(before)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it.each(Object.entries(VALID).filter(([, input]) => input !== undefined))(
    '%s từ chối trường thừa và không đổi database',
    async (channel, input) => {
      await seed()
      const before = snapshot()
      await expect(
        invoke(channel as keyof typeof us1Channels, { ...(input as object), thua: 1 }),
      ).resolves.toMatchObject(error('INVALID_INPUT'))
      expect(snapshot()).toBe(before)
      expect(openExternal).not.toHaveBeenCalled()
    },
  )

  it.each(Object.entries(VALID))('%s từ chối sender ngoài app://', async (channel, input) => {
    await seed()
    const before = snapshot()
    await expect(
      invoke(channel as keyof typeof us1Channels, input, {
        senderFrame: { origin: 'https://example.com' },
      }),
    ).resolves.toMatchObject(error('INVALID_INPUT'))
    expect(snapshot()).toBe(before)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('sources.create lấy tên từ feed, giữ tên người dùng đặt, và list trả nguồn', async () => {
    await expect(data('sources.create', { feedUrl: server.url('/feed') })).resolves.toEqual({
      id: 1,
      name: 'Nguồn một',
      feedUrl: server.url('/feed'),
      enabled: true,
      lastCrawledAt: null,
      lastError: null,
      lastWarning: null,
    })
    await data('sources.create', { feedUrl: server.url('/other'), name: ' Tên tôi đặt ' })
    const list = await data<{ name: string }[]>('sources.list')
    expect(list.map((source) => source.name)).toEqual(['Nguồn một', 'Tên tôi đặt'])
  })

  it('sources.create từ chối địa chỉ đã có và chỉ ra nguồn đó', async () => {
    await data('sources.create', { feedUrl: server.url('/feed') })
    await expect(
      invoke('sources.create', { feedUrl: `${server.url('/feed')}#x` }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'DUPLICATE_SOURCE', message: expect.stringContaining('Nguồn một') },
    })
  })

  it.each([
    ['/page', 'NOT_A_FEED'],
    ['/khong-co', 'NETWORK'],
  ])('sources.create với %s trả %s và không lưu', async (path, code) => {
    await expect(invoke('sources.create', { feedUrl: server.url(path) })).resolves.toMatchObject(
      error(code),
    )
    await expect(data('sources.list')).resolves.toEqual([])
  })

  it('sources.update đổi tên, kiểm tra địa chỉ mới trước khi lưu', async () => {
    const source = await data<{ id: number }>('sources.create', { feedUrl: server.url('/feed') })
    await data('sources.create', { feedUrl: server.url('/other') })

    await expect(
      data('sources.update', { id: source.id, name: 'Mới' }),
    ).resolves.toMatchObject({ name: 'Mới', feedUrl: server.url('/feed') })
    await expect(
      invoke('sources.update', { id: source.id, feedUrl: server.url('/page') }),
    ).resolves.toMatchObject(error('NOT_A_FEED'))
    await expect(
      invoke('sources.update', { id: source.id, feedUrl: server.url('/other') }),
    ).resolves.toMatchObject(error('DUPLICATE_SOURCE'))
    await expect(invoke('sources.update', { id: 99, name: 'x' })).resolves.toMatchObject(
      error('NOT_FOUND'),
    )
    expect((await data<object[]>('sources.list'))[0]).toMatchObject({
      name: 'Mới',
      feedUrl: server.url('/feed'),
    })
  })

  it('sources.setEnabled và sources.remove', async () => {
    const { source } = await seed()
    await expect(
      data('sources.setEnabled', { id: source.id, enabled: false }),
    ).resolves.toMatchObject({ enabled: false })
    await expect(data('sources.remove', { id: source.id })).resolves.toBeNull()
    await expect(data('sources.list')).resolves.toEqual([])
    await expect(invoke('sources.remove', { id: source.id })).resolves.toMatchObject(
      error('NOT_FOUND'),
    )
    await expect(invoke('sources.setEnabled', { id: 99, enabled: true })).resolves.toMatchObject(
      error('NOT_FOUND'),
    )
  })

  it('crawl.start trả runId ngay và từ chối khi đang chạy; crawl.status trả kết quả', async () => {
    await data('sources.create', { feedUrl: server.url('/feed') })

    await expect(data('crawl.start')).resolves.toEqual({ runId: 1 })
    await expect(invoke('crawl.start')).resolves.toMatchObject(error('CRAWL_RUNNING'))
    await expect(data('crawl.status')).resolves.toMatchObject({
      current: { totalSources: 1 },
    })
    await vi.waitFor(async () =>
      expect(await data('crawl.status')).toMatchObject({
        current: null,
        recent: [{ id: 1, trigger: 'manual', state: 'completed', newCount: 2 }],
      }),
    )
  })

  it('articles.list phân trang theo con trỏ và lọc theo nguồn, trạng thái', async () => {
    const { source } = await seed()
    const first = await data<{ items: { id: number }[]; nextCursor: unknown }>('articles.list', {
      limit: 1,
    })
    expect(first.items).toHaveLength(1)
    const second = await data<{ items: { id: number }[]; nextCursor: unknown }>('articles.list', {
      limit: 1,
      cursor: first.nextCursor,
    })
    expect(second.items).toHaveLength(1)
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id)
    expect(second.nextCursor).toBeNull()

    const count = async (filter: object) =>
      (await data<{ items: unknown[] }>('articles.list', { limit: 10, ...filter })).items.length
    await expect(count({ sourceId: source.id, status: 'pending' })).resolves.toBe(2)
    await expect(count({ sourceId: 99 })).resolves.toBe(0)
    await expect(count({ status: 'summarized' })).resolves.toBe(0)
  })

  it('articles.get trả văn bản thuần kèm loại nội dung', async () => {
    const { article } = await seed()
    await expect(data('articles.get', { id: article('Bài một') })).resolves.toMatchObject({
      title: 'Bài một',
      sourceName: 'Nguồn một',
      url: 'https://example.com/1',
      content: 'Nội dung',
      contentKind: 'feed',
      contentFailure: null,
      status: 'pending',
      statusReason: null,
    })
    await expect(invoke('articles.get', { id: 99 })).resolves.toMatchObject(error('NOT_FOUND'))
  })

  it('articles.openOriginal mở URL đã lưu, chỉ http và https', async () => {
    const { article } = await seed()
    await expect(data('articles.openOriginal', { id: article('Bài một') })).resolves.toBeNull()
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://example.com/1')

    await expect(
      invoke('articles.openOriginal', { id: article('Không có URL') }),
    ).resolves.toMatchObject(error('NOT_FOUND'))

    // Dữ liệu cũ hoặc bị sửa ngoài ứng dụng cũng không được mở giao thức khác.
    core.db.prepare("UPDATE articles SET url = 'file:///c:/windows/win.ini'").run()
    await expect(
      invoke('articles.openOriginal', { id: article('Bài một') }),
    ).resolves.toMatchObject(error('NOT_FOUND'))
    expect(openExternal).toHaveBeenCalledTimes(1)
  })
})
