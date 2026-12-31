// Nguyên tắc II với mọi cửa sổ, và nội dung bên ngoài không chạy được mã trong giao diện (FR-039).

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { invoke } from '../fixtures/ipc'
import { rssFeed, startFixtureServer, type FixtureServer } from '../fixtures/server'
import { BRIEF_OUTPUT, sseMessage } from '../fixtures/sse'

const root = resolve(import.meta.dirname, '../..')
const PARAGRAPH = 'Đoạn văn của bài viết dùng để kiểm tra việc hiển thị nội dung bên ngoài. '.repeat(4)

/** Đoạn HTML sẽ ghi dấu vào `window.injected` nếu được coi là markup. */
const attack = (origin: string) =>
  `<img src=x onerror="window.injected='${origin}'"><script>window.injected='${origin}'</script>`

const html = (body: string) => ({
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html><head><title>Bài thử</title></head><body>${body}</body></html>`,
})
const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

let server: FixtureServer
let userData: string
let app: ElectronApplication
let page: Page

test.beforeEach(async () => {
  server = await startFixtureServer()
  userData = mkdtempSync(join(tmpdir(), 'signaldesk-e2e-'))
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL',
    ),
  )
  app = await _electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    cwd: root,
    env: { ...env, SIGNALDESK_ANTHROPIC_URL: server.origin },
    chromiumSandbox: true,
  })
  page = await app.firstWindow()
})

test.afterEach(async () => {
  await app.close()
  await server.close()
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

/** Thêm feed, crawl xong và trả về id các bài theo tiêu đề. */
async function crawlFeed(path: string): Promise<Map<string, number>> {
  await invoke(page, 'sources.create', { feedUrl: server.url(path) })
  await invoke(page, 'crawl.start')
  await expect.poll(async () => (await invoke(page, 'crawl.status')).current).toBeNull()
  const { items } = await invoke(page, 'articles.list', { limit: 50 })
  return new Map(items.map((item) => [item.title, item.id]))
}

test('cửa sổ giao diện, cửa sổ ẩn và cửa sổ xác minh đều giữ cấu hình bảo mật', async () => {
  test.setTimeout(90_000)
  // Trang chỉ có nội dung khi script chạy, nên phải mở cửa sổ ẩn.
  server.route(
    '/scripted',
    html(
      `<article></article><script>document.querySelector('article').innerHTML =
        ${JSON.stringify(`<h1>Bài cần trình duyệt</h1>${`<p>${PARAGRAPH}</p>`.repeat(3)}`)}</script>`,
    ),
  )
  server.route(
    '/feed',
    rssFeed([{ title: 'Bài cần trình duyệt', link: server.url('/scripted'), guid: '1' }]),
  )
  const id = (await crawlFeed('/feed')).get('Bài cần trình duyệt')!

  await invoke(page, 'articles.refetch', { id })
  await expect
    .poll(async () => (await invoke(page, 'articles.get', { id })).contentKind, { timeout: 45_000 })
    .toBe('full')
  await invoke(page, 'articles.verifyInApp', { id })
  await expect.poll(() => app.windows().length).toBe(3)

  const windows = await app.evaluate(({ BrowserWindow }) =>
    Promise.all(
      BrowserWindow.getAllWindows().map(async ({ webContents }) => {
        // Có trong Electron nhưng không có trong file type.
        const preferences = (
          webContents as unknown as { getLastWebPreferences(): Record<string, unknown> }
        ).getLastWebPreferences()
        return {
          ui: webContents.getURL().startsWith('app:'),
          contextIsolation: preferences['contextIsolation'],
          nodeIntegration: preferences['nodeIntegration'],
          sandbox: preferences['sandbox'],
          globals: (await webContents.executeJavaScript(
            '[typeof require, typeof process, typeof signaldesk]',
          )) as string[],
        }
      }),
    ),
  )
  // Chỉ cửa sổ giao diện có preload, nên chỉ nó thấy `signaldesk`.
  const secure = { contextIsolation: true, nodeIntegration: false, sandbox: true }
  const external = {
    ...secure,
    ui: false,
    globals: ['undefined', 'undefined', 'undefined'],
  }
  expect(windows.sort((a, b) => Number(b.ui) - Number(a.ui))).toEqual([
    { ...secure, ui: true, globals: ['undefined', 'undefined', 'object'] },
    external,
    external,
  ])
})

test('feed, trang và tin ngắn chứa script không chạy mã trong giao diện', async () => {
  test.setTimeout(90_000)
  server.route(
    '/v1/messages',
    {
      headers: { 'content-type': 'text/event-stream' },
      body: sseMessage({
        text: JSON.stringify({
          title: attack('brief'),
          summary: attack('brief'),
          key_points: [attack('brief')],
          topics: [attack('brief')],
        } satisfies typeof BRIEF_OUTPUT),
      }),
    },
  )
  server.route(
    '/page',
    html(
      `<script>window.injected = 'page'</script><article><h1>${escaped(attack('title'))}</h1>` +
        `${`<p>${PARAGRAPH}</p>`.repeat(3)}<p>${escaped(attack('page'))}</p>${attack('page')}</article>`,
    ),
  )
  server.route(
    '/feed',
    rssFeed(
      [
        { title: attack('title'), link: server.url('/page'), guid: '1', content: 'Mô tả ngắn.' },
        {
          title: 'Liên kết script',
          link: "javascript:window.injected='link'",
          guid: '2',
          // Feed thoát ký tự hai lớp nên thẻ còn lại dưới dạng chữ sau khi đổi ra văn bản thuần.
          content: `<p>${escaped(attack('feed'))}</p>${attack('feed')}`,
        },
      ],
      attack('source'),
    ),
  )
  await invoke(page, 'llm.setApiKey', { apiKey: 'sk-ant-test-security-0000' })
  const ids = await crawlFeed('/feed')
  const full = ids.get(attack('title'))!
  await expect
    .poll(async () => (await invoke(page, 'articles.get', { id: full })).status, { timeout: 45_000 })
    .toBe('summarized')

  const rows = page.getByRole('region', { name: 'Danh sách bài' }).getByRole('listitem')
  const article = page.getByRole('article')
  const assertInert = async () => {
    await expect(page.locator('img, iframe, object, embed')).toHaveCount(0)
    // Chỉ còn script của chính giao diện.
    await expect(page.locator('script:not([src^="./assets/"])')).toHaveCount(0)
    expect(await page.evaluate(() => 'injected' in window)).toBe(false)
  }

  await rows.filter({ hasText: '<img' }).filter({ hasText: 'Đã tóm tắt' }).getByRole('button').click()
  // Markup hiện nguyên dạng chữ ở tiêu đề, tin ngắn và toàn văn.
  await expect(article.getByRole('heading', { level: 2 })).toHaveText(attack('title'))
  await expect(article.getByRole('region', { name: 'Tin ngắn' })).toContainText(attack('brief'))
  await expect(article).toContainText(attack('page'))
  await assertInert()

  await rows.filter({ hasText: 'Liên kết script' }).getByRole('button').click()
  await expect(article).toContainText(attack('feed'))
  await expect(article.getByRole('button', { name: 'Mở bài gốc' })).toBeDisabled()
  await assertInert()

  await page.getByRole('navigation').getByRole('button', { name: 'Nguồn' }).click()
  await expect(page.getByRole('main')).toContainText(attack('source'))
  await assertInert()
})
