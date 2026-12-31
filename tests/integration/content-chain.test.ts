import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createContentService } from '../../src/main/core/content/content-service'
import { createHostLimiter } from '../../src/main/core/content/host-limiter'
import { isRequestAllowed } from '../../src/main/core/content/request-guard'
import type { ContentConnector, ContentRequest, ContentResult } from '../../src/main/core/ports'
import { createHostStatesRepo } from '../../src/main/db/host-states-repo'
import { extractPage } from '../../src/main/workers/extract'
import { createCore } from '../fixtures/core'
import { articlePage, challengePage } from '../fixtures/server'

const PARAGRAPH = 'Đoạn văn của bài viết dùng để kiểm tra việc trích toàn văn từ trang gốc. '.repeat(4)
const TITLE = 'Phát hành phiên bản mới của công cụ'
const FEED_CONTENT = 'Mô tả ngắn trong feed.'

const page = (title = TITLE) =>
  articlePage({ title, paragraphs: [PARAGRAPH, PARAGRAPH, PARAGRAPH] }).body as string

const ok = (html: string) => (request: ContentRequest): ContentResult => ({
  ok: true,
  html,
  finalUrl: request.url,
})
const blocked = (): ContentResult => ({ ok: false, reason: 'blocked' })

let dir: string
let core: ReturnType<typeof createCore>
let sourceId: number

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'signaldesk-content-'))
  core = createCore(join(dir, 'app.db'))
  sourceId = core.sourcesRepo.insert('Nguồn', 'https://example.com/feed')
})

afterEach(() => {
  core.db.close()
  rmSync(dir, { recursive: true, force: true })
})

function connector(id: string, order: number, respond: (request: ContentRequest) => ContentResult) {
  const fetchHtml = vi.fn(async (request: ContentRequest) => respond(request))
  return { kind: 'content', id, order, fetchHtml } satisfies ContentConnector
}

function setup(...connectors: ContentConnector[]) {
  return createContentService({
    connectors,
    extract: async (html, url) => extractPage(html, url),
    limiter: createHostLimiter(createHostStatesRepo(core.db), { gapMs: 0 }),
    articles: core.articles,
    logger: core.logger,
  })
}

function addArticle(url: string | null, id = url ?? 'khong-url') {
  const { ids } = core.articles.insertNew(
    sourceId,
    [
      {
        guid: id,
        url,
        canonicalUrl: url,
        title: TITLE,
        publishedAt: null,
        content: FEED_CONTENT,
      },
    ],
    Date.now(),
  )
  return core.articles.getForSummary(ids[0]!)!
}

async function fetchContent(service: ReturnType<typeof setup>, url: string | null) {
  const article = addArticle(url)
  const fetched = await service.fetch(article, new AbortController().signal)
  return { fetched, article: core.articles.getForSummary(article.id)! }
}

describe('chuỗi lấy nội dung', () => {
  it('tải đơn giản thành công thì không dùng bước sau', async () => {
    const http = connector('http', 10, ok(page()))
    const browser = connector('browser', 20, ok(page()))
    const { fetched, article } = await fetchContent(setup(browser, http), 'https://example.com/a')

    expect(fetched).toBe(true)
    expect(article.fullContent).toContain('Đoạn văn của bài viết')
    expect(article.fullContent).not.toContain('Liên hệ')
    expect(article.contentFailure).toBeNull()
    expect(browser.fetchHtml).not.toHaveBeenCalled()
  })

  it.each([
    ['bị chặn', blocked],
    ['trả trang thử thách với mã 200', ok(challengePage().body as string)],
  ])('%s thì chuyển sang bước sau', async (_name, first) => {
    const browser = connector('browser', 20, ok(page()))
    const { fetched, article } = await fetchContent(
      setup(connector('http', 10, first), browser),
      'https://example.com/a',
    )

    expect(fetched).toBe(true)
    expect(browser.fetchHtml).toHaveBeenCalledOnce()
    expect(article.contentFailure).toBeNull()
  })

  const paywalled = page().replace(
    '</head>',
    '<script type="application/ld+json">{"isAccessibleForFree": false}</script></head>',
  )

  it.each([
    ['paywall', ok(paywalled)],
    ['challenge', ok(challengePage().body as string)],
    ['not_article', ok(page('Đồng ý cookie để tiếp tục'))],
    ['blocked', blocked],
  ])('mọi bước thất bại vì %s thì giữ nội dung feed và ghi lý do', async (reason, respond) => {
    const { fetched, article } = await fetchContent(
      setup(connector('http', 10, respond), connector('browser', 20, respond)),
      'https://example.com/a',
    )

    expect(fetched).toBe(false)
    expect(article.fullContent).toBeNull()
    expect(article.feedContent).toBe(FEED_CONTENT)
    expect(article.contentFailure).toBe(reason)
  })

  it('lấy lại thất bại giữ nguyên toàn văn đã có', async () => {
    let respond: (request: ContentRequest) => ContentResult = ok(page())
    const service = setup(connector('http', 10, (request) => respond(request)))
    const { article } = await fetchContent(service, 'https://example.com/a')

    respond = blocked
    await service.fetch(article, new AbortController().signal)

    expect(core.articles.getForSummary(article.id)).toMatchObject({
      fullContent: article.fullContent,
      contentFailure: 'blocked',
    })
  })

  it('connector ném lỗi không làm hỏng chuỗi', async () => {
    const http = connector('http', 10, () => {
      throw new Error('lỗi bất ngờ')
    })
    const { fetched } = await fetchContent(
      setup(http, connector('browser', 20, ok(page()))),
      'https://example.com/a',
    )
    expect(fetched).toBe(true)
  })

  it('ngừng tải host sau 3 lần bị chặn liên tiếp', async () => {
    const http = connector('http', 10, blocked)
    const service = setup(http)
    for (const path of ['1', '2', '3']) await fetchContent(service, `https://example.com/${path}`)
    const { article } = await fetchContent(service, 'https://example.com/4')

    expect(http.fetchHtml).toHaveBeenCalledTimes(3)
    expect(article.contentFailure).toBe('blocked')

    await fetchContent(service, 'https://khac.example.com/1')
    expect(http.fetchHtml).toHaveBeenCalledTimes(4)
  })

  it('bài không có URL ghi lý do no_url', async () => {
    const http = connector('http', 10, ok(page()))
    const { article } = await fetchContent(setup(http), null)
    expect(article.contentFailure).toBe('no_url')
    expect(http.fetchHtml).not.toHaveBeenCalled()
  })

  it('chỉ cho phép host nội bộ khi feed ở cùng host', async () => {
    const http = connector('http', 10, ok(page()))
    const service = setup(http)
    await fetchContent(service, 'https://example.com/a')
    await fetchContent(service, 'http://192.168.1.10/a')

    expect(http.fetchHtml.mock.calls.map(([request]) => request.allowedPrivateHost)).toEqual([
      'example.com',
      null,
    ])
  })

  it.each([
    'http://127.0.0.1/',
    'http://localhost:8000/',
    'http://10.1.2.3/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fd00::1]/',
    'http://noi-bo.example.com/',
  ])('từ chối địa chỉ nội bộ %s trừ khi được cho phép', async (url) => {
    const resolve = async (hostname: string) =>
      hostname === 'localhost' ? ['127.0.0.1'] : ['10.0.0.5']
    await expect(isRequestAllowed(url, new Set(), resolve)).resolves.toBe(false)
    await expect(isRequestAllowed(url, new Set([new URL(url).host]), resolve)).resolves.toBe(true)
  })

  it('cho phép địa chỉ công khai, từ chối khi không phân giải được', async () => {
    const resolve = async () => ['93.184.216.34']
    await expect(isRequestAllowed('https://example.com/', new Set(), resolve)).resolves.toBe(true)
    await expect(isRequestAllowed('wss://example.com/', new Set(), resolve)).resolves.toBe(true)
    await expect(isRequestAllowed('https://x.invalid/', new Set(), async () => [])).resolves.toBe(
      false,
    )
    await expect(isRequestAllowed('file:///c:/x', new Set(), resolve)).resolves.toBe(false)
  })
})
