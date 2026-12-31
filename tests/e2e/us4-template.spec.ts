// Quickstart kịch bản 4: template và ngôn ngữ (US4). LLM là server giả nên không tốn gì.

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
import { sseMessage } from '../fixtures/sse'

const root = resolve(import.meta.dirname, '../..')
const PARAGRAPH = 'Đoạn văn của bài viết dùng để kiểm tra template của tin ngắn. '.repeat(4)

let server: FixtureServer
let userData: string
let app: ElectronApplication
let page: Page

/** Điền đúng các trường mà schema yêu cầu, bằng ngôn ngữ mà prompt yêu cầu. */
function fakeAnthropic({ body }: FixtureRequest) {
  const { model, system, output_config } = JSON.parse(body) as {
    model: string
    system: string
    output_config: { format: { schema: { properties: Record<string, { description: string }> } } }
  }
  const language = system.includes('English') ? 'EN' : 'VI'
  const output = Object.fromEntries(
    Object.entries(output_config.format.schema.properties).map(([id, property]) => {
      const text = `${language} ${property.description.split(':')[0]}`
      return [id, JSON.stringify(property).includes('"array"') ? [text] : text]
    }),
  )
  return {
    headers: { 'content-type': 'text/event-stream' },
    body: sseMessage({ text: JSON.stringify(output), model }),
  }
}

test.beforeEach(async () => {
  server = await startFixtureServer()
  server.route('/v1/messages', fakeAnthropic)
  for (const [path, title] of [
    ['old', 'Bài trước khi đổi'],
    ['new', 'Bài sau khi đổi'],
  ] as const) {
    server.route(`/${path}`, articlePage({ title, paragraphs: [PARAGRAPH, PARAGRAPH, PARAGRAPH] }))
    server.route(
      `/feed-${path}`,
      rssFeed(
        [{ title, link: server.url(`/${path}`), guid: path, publishedAt: new Date(), content: 'x' }],
        `Nguồn ${path}`,
      ),
    )
  }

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

test('thêm trường, giữ tin cũ, tạo lại bằng tiếng Anh và khôi phục mặc định', async () => {
  test.setTimeout(120_000)
  const slow = { timeout: 45_000 }
  const show = (screen: string) =>
    page.getByRole('navigation').getByRole('button', { name: screen, exact: true }).click()
  const status = page.getByRole('status')
  const rows = page.getByRole('region', { name: 'Danh sách bài' }).getByRole('listitem')
  const article = page.getByRole('article')
  const brief = article.getByRole('region', { name: 'Tin ngắn' })
  const open = (title: string) => rows.filter({ hasText: title }).getByRole('button').click()
  const fields = page.getByRole('group')
  const field = (n: number) => page.getByRole('group', { name: `Trường ${n}`, exact: true })
  const save = () => page.getByRole('button', { name: 'Lưu template' }).click()

  async function crawlNewSource(path: string) {
    await show('Nguồn')
    await page.getByLabel('Địa chỉ feed').fill(server.url(path))
    await page.getByRole('button', { name: 'Kiểm tra và thêm' }).click()
    await expect(page.getByLabel('Địa chỉ feed')).toHaveValue('')
    await show('Tin')
    await page.getByRole('button', { name: 'Crawl ngay' }).click()
  }

  await show('Cài đặt')
  await page.getByLabel('API key', { exact: true }).fill('sk-ant-test-e2e-template')
  await page.getByRole('button', { name: 'Lưu key' }).click()
  await expect(status).toHaveText('Đã lưu API key.')

  await crawlNewSource('/feed-old')
  await open('Bài trước khi đổi')
  await expect(brief).toContainText('VI Tóm tắt', slow)

  await show('Template')
  await expect(fields).toHaveCount(4)
  await page.evaluate(() => {
    const violations: string[] = []
    Object.assign(window, { violations })
    document.addEventListener('securitypolicyviolation', (event) =>
      violations.push(event.violatedDirective),
    )
  })
  await page.getByRole('button', { name: 'Thêm trường' }).click()
  const added = field(5)
  await expect(added.getByLabel('Tên trường')).toBeFocused()

  // Lỗi được chỉ ra ở đúng ô và không có gì được lưu.
  await save()
  await expect(added).toContainText('Nhập tên trường.')
  await expect(added).toContainText('Nhập hướng dẫn cho trường.')
  await expect(added.getByLabel('Tên trường')).toBeFocused()
  await added.getByLabel('Tên trường').fill('tóm TẮT')
  await added.getByLabel('Hướng dẫn cho LLM').fill('1–2 câu về tác động tới thị trường.')
  await save()
  await expect(added).toContainText('Tên trường bị trùng.')

  await added.getByLabel('Tên trường').fill('Tác động tới thị trường')
  await added.getByLabel('Bắt buộc').check()
  const up = page.getByRole('button', { name: 'Chuyển Tác động tới thị trường lên' })
  await up.click()
  await expect(up).toBeFocused()
  await expect(field(4).getByLabel('Tên trường')).toHaveValue('Tác động tới thị trường')
  await save()
  await expect(status).toHaveText('Đã lưu. Template áp dụng cho tin ngắn tạo từ bây giờ.')

  await crawlNewSource('/feed-new')
  await open('Bài sau khi đổi')
  await expect(brief).toContainText('VI Tác động tới thị trường', slow)
  await open('Bài trước khi đổi')
  await expect(brief).toContainText('VI Tóm tắt')
  await expect(brief).not.toContainText('Tác động tới thị trường')

  await show('Cài đặt')
  const language = page.getByLabel('Ngôn ngữ tin ngắn')
  await language.fill('English')
  await language.blur()
  await expect(status).toHaveText('Đã lưu.')
  await show('Tin')
  await open('Bài trước khi đổi')
  await article.getByRole('button', { name: 'Tạo lại' }).click()
  await expect(brief).toContainText('EN Tác động tới thị trường', slow)

  // Template đã lưu vẫn còn khi mở lại màn hình.
  await show('Template')
  await expect(fields).toHaveCount(5)
  await page.getByRole('button', { name: 'Khôi phục mặc định' }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.getByRole('button', { name: 'Khôi phục', exact: true }).click()
  await expect(status).toHaveText('Đã khôi phục template mặc định.')
  await expect(fields).toHaveCount(4)

  // CSP chặn `eval`; validate ở Renderer không được gây vi phạm.
  expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual(
    [],
  )
})
