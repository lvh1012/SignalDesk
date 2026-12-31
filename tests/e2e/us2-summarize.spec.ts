// Quickstart kịch bản 2: toàn văn và tóm tắt (US2). LLM là server giả nên không tốn gì.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  articlePage,
  rssFeed,
  startFixtureServer,
  type FixtureRequest,
  type FixtureServer,
} from '../fixtures/server'
import { BRIEF_OUTPUT, sseMessage } from '../fixtures/sse'

const root = resolve(import.meta.dirname, '../..')
const KEY = 'sk-ant-test-e2e-0000-good'
const BROKE_KEY = 'sk-ant-test-e2e-0000-broke'
const PARAGRAPH = 'Đoạn văn của bài viết dùng để kiểm tra việc trích toàn văn từ trang gốc. '.repeat(4)
const PARAGRAPHS = [PARAGRAPH, PARAGRAPH, PARAGRAPH]
/** Đủ dài để tóm tắt được khi không lấy được toàn văn. */
const LONG_DESCRIPTION = 'Mô tả đầy đủ của bài viết ngay trong feed. '.repeat(8)

let server: FixtureServer
let userData: string
let app: ElectronApplication
let page: Page

function fakeAnthropic({ headers, body }: FixtureRequest) {
  if (headers.authorization === `Bearer ${BROKE_KEY}`) {
    return {
      status: 402,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'error', error: { type: 'billing_error', message: 'x' } }),
    }
  }
  if (headers.authorization !== `Bearer ${KEY}`) {
    return {
      status: 401,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'x' } }),
    }
  }
  const { model } = JSON.parse(body) as { model: string }
  return {
    headers: { 'content-type': 'text/event-stream' },
    body: sseMessage({ text: JSON.stringify(BRIEF_OUTPUT), model }),
  }
}

/** Trang chỉ có nội dung sau khi script chạy, nên tải đơn giản không đủ. */
const scriptedPage = (title: string) => ({
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html><head><title>${title}</title></head><body><article></article><script>
    document.querySelector('article').innerHTML = ${JSON.stringify(
      `<h1>${title}</h1>${PARAGRAPHS.map((text) => `<p>${text}</p>`).join('')}`,
    )}
  </script></body></html>`,
})

const feed = (name: string, entries: { title: string; path: string; content: string }[]) =>
  rssFeed(
    entries.map(({ title, path, content }) => ({
      title,
      link: server.url(path),
      guid: path,
      publishedAt: new Date(),
      content,
    })),
    name,
  )

test.beforeEach(async () => {
  server = await startFixtureServer()
  server.route('/v1/messages', fakeAnthropic)
  server.route('/full', articlePage({ title: 'Bài tải thường', paragraphs: PARAGRAPHS }))
  server.route('/scripted', scriptedPage('Bài cần trình duyệt'))
  server.route('/blocked', { status: 403 })
  server.route(
    '/a',
    feed('Nguồn A', [
      { title: 'Bài tải thường', path: '/full', content: 'Mô tả ngắn.' },
      { title: 'Bài cần trình duyệt', path: '/scripted', content: 'Mô tả ngắn.' },
      { title: 'Bài bị chặn', path: '/blocked', content: LONG_DESCRIPTION },
    ]),
  )
  server.route(
    '/b',
    feed(
      'Nguồn B',
      [1, 2, 3, 4, 5].map((n) => ({
        title: `Bài mới ${n}`,
        path: `/new-${n}`,
        content: LONG_DESCRIPTION,
      })),
    ),
  )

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

test('nhập key, tóm tắt toàn văn, dự phòng, giới hạn, key sai và đổi model', async () => {
  // Mỗi yêu cầu tới cùng một host cách nhau 2 giây.
  test.setTimeout(150_000)
  const slow = { timeout: 45_000 }
  const show = (screen: string) =>
    page.getByRole('navigation').getByRole('button', { name: screen, exact: true }).click()
  const status = page.getByRole('status')
  const rows = page.getByRole('region', { name: 'Danh sách bài' }).getByRole('listitem')
  const summarized = rows.filter({ hasText: 'Đã tóm tắt' })
  const article = page.getByRole('article')
  const brief = article.getByRole('region', { name: 'Tin ngắn' })
  const open = (title: string) => rows.filter({ hasText: title }).getByRole('button').click()

  async function saveKey(key: string) {
    await show('Cài đặt')
    await page.getByLabel('API key', { exact: true }).fill(key)
    await page.getByRole('button', { name: 'Lưu key' }).click()
    await expect(status).toHaveText('Đã lưu API key.')
  }
  async function addSource(path: string) {
    await show('Nguồn')
    await page.getByLabel('Địa chỉ feed').fill(server.url(path))
    await page.getByRole('button', { name: 'Kiểm tra và thêm' }).click()
    await expect(page.getByLabel('Địa chỉ feed')).toHaveValue('')
  }
  async function crawl() {
    await show('Tin')
    await page.getByRole('button', { name: 'Crawl ngay' }).click()
  }

  await saveKey(KEY)
  await expect(page.getByText('Đã lưu key kết thúc bằng …good.')).toBeVisible()
  await page.getByRole('button', { name: 'Kiểm tra kết nối' }).click()
  await expect(status).toHaveText('Kết nối được.')

  await addSource('/a')
  await crawl()
  await expect(summarized).toHaveCount(3, slow)

  await open('Bài tải thường')
  await expect(brief).toContainText(BRIEF_OUTPUT.title)
  await expect(brief).toContainText('Tạo từ toàn văn · Haiku 5.5 · effort high')
  await open('Bài cần trình duyệt')
  await expect(article.getByRole('heading', { name: 'Bài cần trình duyệt' })).toBeVisible()
  await expect(brief).toContainText('Tạo từ toàn văn')
  await open('Bài bị chặn')
  await expect(brief).toContainText('Tạo từ nội dung feed')
  await expect(article).toContainText('Không lấy được toàn văn: trang chặn truy cập.')
  await expect(article.getByRole('button', { name: 'Xác minh trong ứng dụng' })).toBeVisible()

  await show('Cài đặt')
  const limit = page.getByLabel('Số bài tối đa mỗi lần crawl')
  await limit.fill('2')
  await limit.blur()
  await expect(status).toHaveText('Đã lưu.')
  await addSource('/b')
  await crawl()
  await expect(summarized).toHaveCount(5, slow)
  const summarizeAll = page.getByRole('button', { name: 'Tóm tắt tất cả (3)' })
  await expect(summarizeAll).toBeEnabled()

  await saveKey('sk-ant-test-e2e-0000-wrong')
  await show('Tin')
  await summarizeAll.click()
  await page.getByRole('button', { name: 'Tóm tắt 3 bài' }).click()
  await expect(page.getByRole('alert')).toContainText('API key không hợp lệ', slow)
  await expect(rows.filter({ hasText: 'Lỗi' })).toHaveCount(0)
  await expect(rows.filter({ hasText: 'Đang tóm tắt' })).toHaveCount(0)
  await expect(summarizeAll).toBeEnabled()

  // Hết credit thì gợi ý phương thức không cần API key, không tự chuyển (FR-028).
  await saveKey(BROKE_KEY)
  await show('Tin')
  await summarizeAll.click()
  await page.getByRole('button', { name: 'Tóm tắt 3 bài' }).click()
  await expect(page.getByRole('alert')).toContainText('chuyển sang Claude Code', slow)
  await show('Cài đặt')
  await expect(page.getByLabel('Phương thức LLM')).toHaveValue('anthropic-api')

  await saveKey(KEY)
  await page.getByLabel('Model').selectOption({ label: 'Sonnet 5.6' })
  await page.getByLabel('Effort').selectOption('low')
  await expect(page.getByLabel('Effort')).toHaveValue('low')
  await show('Tin')
  await open('Bài tải thường')
  await article.getByRole('button', { name: 'Tạo lại' }).click()
  await expect(brief).toContainText('Sonnet 5.6 · effort low', slow)
  await open('Bài cần trình duyệt')
  await expect(brief).toContainText('Haiku 5.5 · effort high')
})
