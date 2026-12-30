import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

const APP_URL = 'app://bundle/index.html'
const root = resolve(import.meta.dirname, '../..')

let userData: string
let app: ElectronApplication
let page: Page

// Không để biến của `npm run dev` khiến ứng dụng tải từ dev server.
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL',
  ),
)
const args = () => ['.', `--user-data-dir=${userData}`]

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'signaldesk-e2e-'))
  // Playwright tắt sandbox theo mặc định; bật lại để chạy đúng cấu hình phát hành.
  app = await _electron.launch({ args: args(), cwd: root, env, chromiumSandbox: true })
  page = await app.firstWindow()
  await expect(page.getByRole('navigation')).toBeVisible()
})

test.afterEach(async () => {
  await app.close()
  // Windows có thể còn giữ khóa file một lúc sau khi ứng dụng đóng.
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

test('mở được giao diện với bốn màn hình và database', async () => {
  await expect(page).toHaveURL(APP_URL)
  await expect(page).toHaveTitle('SignalDesk')
  await expect(page.getByRole('navigation').getByRole('button')).toHaveText([
    'Tin',
    'Nguồn',
    'Template',
    'Cài đặt',
  ])

  await page.getByRole('button', { name: 'Cài đặt' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cài đặt')
  await expect(page.getByRole('button', { name: 'Cài đặt' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  expect(existsSync(join(userData, 'signaldesk.db'))).toBe(true)

  // Router IPC so sánh đúng giá trị này.
  const origin = await app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.mainFrame.origin,
  )
  expect(origin).toBe('app://bundle')
})

test('Renderer không có Node và chỉ thấy API của preload', async () => {
  const globals = await page.evaluate(() =>
    Object.fromEntries(
      ['require', 'process', 'module', 'Buffer', 'ipcRenderer', 'signaldesk'].map((name) => [
        name,
        typeof (window as unknown as Record<string, unknown>)[name],
      ]),
    ),
  )
  expect(globals).toEqual({
    require: 'undefined',
    process: 'undefined',
    module: 'undefined',
    Buffer: 'undefined',
    ipcRenderer: 'undefined',
    signaldesk: 'object',
  })
})

test('CSP, điều hướng và cửa sổ mới bị chặn', async () => {
  const csp = await page.evaluate(async () =>
    (await fetch(window.location.href)).headers.get('content-security-policy'),
  )
  expect(csp).toContain("default-src 'self'")

  const inlineRan = await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.inlineRan = true'
    document.head.append(script)
    return 'inlineRan' in window
  })
  expect(inlineRan).toBe(false)

  const opened = await page.evaluate(() => {
    Object.assign(window, { stillHere: true })
    const popup = window.open('https://example.invalid/')
    window.location.href = 'https://example.invalid/'
    return popup !== null
  })
  expect(opened).toBe(false)
  // Không có sự kiện nào báo điều hướng đã bị chặn, nên chờ đủ lâu để nó kịp xảy ra nếu được phép.
  await page.waitForTimeout(1_000)
  expect(page.url()).toBe(APP_URL)
  expect(await page.evaluate(() => 'stillHere' in window)).toBe(true)
  expect(app.windows()).toHaveLength(1)
})

test('lần mở thứ hai đưa cửa sổ đang có lên trước', async () => {
  const isVisible = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())
  await expect.poll(isVisible).toBe(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide())
  await expect.poll(isVisible).toBe(false)

  const executable = await app.evaluate(() => process.execPath)
  const second = spawn(executable, args(), { cwd: root, env, stdio: 'ignore' })
  try {
    const exitCode = await new Promise<number | null>((done, reject) => {
      second.once('error', reject)
      second.once('exit', done)
    })
    expect(exitCode).toBe(0)
  } finally {
    second.kill()
  }

  await expect.poll(isVisible).toBe(true)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
})
