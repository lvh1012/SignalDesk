// Quickstart kịch bản 1: nguồn và crawl (US1).

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { rssFeed, startFixtureServer, type FixtureServer } from '../fixtures/server'

const root = resolve(import.meta.dirname, '../..')
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL',
  ),
)

let server: FixtureServer
let userData: string
let app: ElectronApplication
let page: Page

const feed = (name: string, ids: string[]) =>
  rssFeed(
    ids.map((id) => ({
      title: `Bài ${id}`,
      link: `https://example.com/${id}`,
      guid: id,
      publishedAt: new Date(),
      content: `<p>Nội dung ${id}</p><img src=x onerror="window.injected = true">`,
    })),
    name,
  )

async function launch() {
  app = await _electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    cwd: root,
    env,
    chromiumSandbox: true,
  })
  page = await app.firstWindow()
}

test.beforeEach(async () => {
  server = await startFixtureServer()
  server.route('/a', feed('Nguồn A', ['A1', 'A2']))
  server.route('/b', feed('Nguồn B', ['B1']))
  server.route('/page', { body: '<!doctype html><html><body>Trang web</body></html>' })
  userData = mkdtempSync(join(tmpdir(), 'signaldesk-e2e-'))
  await launch()
})

test.afterEach(async () => {
  await app.close()
  await server.close()
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

test('thêm, tắt, crawl, đọc, lỗi và xóa nguồn', async () => {
  const show = (screen: string) =>
    page.getByRole('navigation').getByRole('button', { name: screen }).click()
  const feedUrl = page.getByLabel('Địa chỉ feed')
  const submit = page.getByRole('button', { name: 'Kiểm tra và thêm' })
  const add = async (path: string) => {
    await feedUrl.fill(server.url(path))
    await submit.click()
  }
  const sources = page.getByRole('main').getByRole('listitem')
  const rows = page.getByRole('region', { name: 'Danh sách bài' }).getByRole('listitem')
  const status = page.getByRole('status')
  const crawl = () => page.getByRole('button', { name: 'Crawl ngay' }).click()

  await show('Nguồn')
  await add('/a')
  await expect(sources).toHaveCount(1)
  await add('/b')
  await expect(sources).toHaveCount(2)

  await add('/page')
  await expect(page.getByRole('alert')).toHaveText('Địa chỉ này không phải feed RSS hoặc Atom.')
  await expect(feedUrl).toHaveAttribute('aria-invalid', 'true')
  await add('/a')
  await expect(page.getByRole('alert')).toContainText('đã có trong danh sách: Nguồn A')
  await expect(sources).toHaveCount(2)

  const switchB = page.getByRole('switch', { name: 'Bật Nguồn B' })
  await switchB.click()
  await expect(switchB).toHaveAttribute('aria-checked', 'false')

  await show('Tin')
  await crawl()
  await expect(status).toContainText('2 mới · 0 trùng · 0 bỏ qua')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Nguồn B' })).toHaveCount(0)
  await crawl()
  await expect(status).toContainText('0 mới · 2 trùng · 0 bỏ qua')
  await expect(rows).toHaveCount(2)

  // Nội dung feed hiển thị dạng văn bản thuần; liên kết gốc mở bên ngoài ứng dụng.
  await rows.filter({ hasText: 'Bài A1' }).getByRole('button').click()
  const article = page.getByRole('article')
  await expect(article.getByRole('heading', { name: 'Bài A1' })).toBeVisible()
  await expect(article).toContainText('Nội dung A1')
  await expect(article.locator('img')).toHaveCount(0)
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => void Object.assign(globalThis, { opened: url })
  })
  await article.getByRole('button', { name: 'Mở bài gốc' }).click()
  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string }).opened))
    .toBe('https://example.com/A1')

  // Một nguồn lỗi không làm dừng nguồn còn lại.
  server.route('/a', { destroy: true })
  await show('Nguồn')
  await switchB.click()
  await expect(switchB).toHaveAttribute('aria-checked', 'true')
  await show('Tin')
  await crawl()
  await expect(status).toContainText('1 mới')
  await expect(rows).toHaveCount(3)
  await status.getByRole('button', { name: '1 nguồn lỗi: Nguồn A' }).click()
  await expect(sources.filter({ hasText: 'Nguồn A' })).toContainText('Lỗi lúc')

  const remove = page.getByRole('button', { name: 'Xóa Nguồn A' })
  const dialog = page.getByRole('alertdialog')
  await remove.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(remove).toBeFocused()
  await remove.click()
  await dialog.getByRole('button', { name: 'Xóa nguồn' }).click()
  await expect(sources).toHaveCount(1)
  await show('Tin')
  await expect(rows).toHaveCount(3)

  // Dữ liệu còn nguyên sau khi khởi động lại.
  await app.close()
  await launch()
  // Locator gắn với cửa sổ cũ nên phải tạo lại.
  const reopened = page.getByRole('region', { name: 'Danh sách bài' })
  await expect(reopened.getByRole('listitem')).toHaveCount(3)
  await expect(page.getByRole('status')).toContainText('1 mới')
})
