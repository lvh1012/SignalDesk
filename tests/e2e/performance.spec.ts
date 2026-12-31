// SC-002 và SC-007: 20 nguồn cục bộ, 50.000 bài có sẵn, đo trong lúc crawl và tóm tắt cùng chạy.
// LLM là server giả nên không tốn gì.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { createArticlesRepo, type NewArticle } from '../../src/main/db/articles-repo'
import { createBriefsRepo } from '../../src/main/db/briefs-repo'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrate'
import { migrations } from '../../src/main/db/migrations'
import { createSourcesRepo } from '../../src/main/db/sources-repo'
import { invoke } from '../fixtures/ipc'
import { rssFeed, startFixtureServer, type FixtureServer } from '../fixtures/server'
import { BRIEF_OUTPUT, sseMessage } from '../fixtures/sse'

const root = resolve(import.meta.dirname, '../..')
const SOURCES = 20
const EXISTING_PER_SOURCE = 2_500
/** Feed thật trên máy thử trung bình hơn 200 mục. */
const ITEMS_PER_FEED = 200
/** Đủ chậm để còn đo được trong lúc crawl đang chạy. */
const FEED_DELAY_MS = 2_000
const SUMMARIZED = 60
const TO_SUMMARIZE = 500

const PARAGRAPH = 'Đoạn văn của bài viết dùng để đo hiệu năng khi crawl và tóm tắt. '.repeat(6)
const HTML = `<p>${PARAGRAPH}</p>`.repeat(4)

let server: FixtureServer
let userData: string
let app: ElectronApplication | undefined

const number = (n: number) => String(n).padStart(2, '0')

function article(key: string, title: string, publishedAt: number): NewArticle {
  const url = server.url(`/old/${key}`)
  return { guid: key, url, canonicalUrl: url, title, publishedAt, content: PARAGRAPH }
}

/** 50.000 bài chưa tóm tắt, thêm vài bài mới nhất đã có tin ngắn để mở trong lúc đo. */
function seed(): void {
  const db = openDatabase(join(userData, 'signaldesk.db'))
  migrate(db, migrations)
  const sources = createSourcesRepo(db)
  const articles = createArticlesRepo(db)
  const briefs = createBriefsRepo(db)
  const yesterday = Date.now() - 24 * 3_600_000

  for (let s = 0; s < SOURCES; s++) {
    const id = sources.insert(`Nguồn ${number(s)}`, server.url(`/feed/${s}`))
    articles.insertNew(
      id,
      Array.from({ length: EXISTING_PER_SOURCE }, (_, k) =>
        article(`${s}-${k}`, `Bài cũ ${s}-${k}`, yesterday - (k * SOURCES + s) * 1_000),
      ),
      yesterday,
    )
  }
  // Có sẵn toàn văn để hàng đợi gọi LLM ngay, không tải trang.
  db.exec('BEGIN')
  for (const id of articles.pendingIds(TO_SUMMARIZE)) articles.setFullContent(id, PARAGRAPH)
  db.exec('COMMIT')

  for (let n = 1; n <= SUMMARIZED; n++) {
    const [id] = articles.insertNew(
      1,
      [article(`brief-${n}`, `Tin đã tóm tắt #${number(n)}`, Date.now() - n * 1_000)],
      Date.now(),
    ).ids
    briefs.save(id!, {
      fields: [{ label: 'Tóm tắt', kind: 'paragraph', value: `Nội dung tin #${number(n)}` }],
      language: 'Tiếng Việt',
      method: 'anthropic-api',
      model: 'claude-haiku-5-5',
      effort: 'high',
      contentKind: 'feed',
      truncated: false,
      createdAt: Date.now(),
    })
    articles.setStatus(id!, 'summarized', null)
  }
  db.close()
}

test.beforeEach(async () => {
  server = await startFixtureServer()
  userData = mkdtempSync(join(tmpdir(), 'signaldesk-e2e-'))
})

test.afterEach(async () => {
  await app?.close()
  await server.close()
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

test('20 nguồn crawl trong 60 giây, giao diện phản hồi dưới 1 giây', async () => {
  test.setTimeout(150_000)
  server.route('/v1/messages', {
    delayMs: 500,
    headers: { 'content-type': 'text/event-stream' },
    body: sseMessage({ text: JSON.stringify(BRIEF_OUTPUT) }),
  })
  for (let s = 0; s < SOURCES; s++) {
    const entries = Array.from({ length: ITEMS_PER_FEED }, (_, k) => ({
      title: `Bài mới ${s}-${k}`,
      link: server.url(`/new/${s}-${k}`),
      guid: `new-${s}-${k}`,
      publishedAt: new Date(Date.now() - 2 * 3_600_000 - k * 1_000),
      content: HTML,
    }))
    server.route(`/feed/${s}`, { ...rssFeed(entries), delayMs: FEED_DELAY_MS })
  }
  seed()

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
  const page = await app.firstWindow()
  const rows = page.getByRole('region', { name: 'Danh sách bài' }).getByRole('listitem')
  const brief = page.getByRole('article').getByRole('region', { name: 'Tin ngắn' })
  const sourceFilter = page.getByRole('combobox', { name: /^Nguồn/ })
  const statusFilter = page.getByLabel('Trạng thái')
  const crawling = page.getByRole('progressbar', { name: 'Tiến độ crawl' })
  const summarizing = page.getByRole('progressbar', { name: 'Tiến độ tóm tắt' })
  const row = (n: number) => rows.filter({ hasText: `#${number(n)}` })
  const briefOf = (n: number) => brief.getByText(`Nội dung tin #${number(n)}`)

  await expect(rows).toHaveCount(50)
  await invoke(page, 'llm.setApiKey', { apiKey: 'sk-ant-test-perf-0000' })
  await invoke(page, 'summaries.runAllPending', { confirmedCount: TO_SUMMARIZE })
  await expect(summarizing).toBeVisible()

  const latencies: Record<string, number[]> = {}
  // `waitFor` phản ứng ngay khi DOM đổi; `expect` thăm dò theo nhịp nên làm sai số đo.
  const measure = async (name: string, action: () => Promise<unknown>) => {
    const start = performance.now()
    await action()
    ;(latencies[name] ??= []).push(performance.now() - start)
  }

  const crawlStart = performance.now()
  await page.getByRole('button', { name: 'Crawl ngay' }).click()
  await crawling.waitFor()
  while (await crawling.isVisible()) {
    await measure('lọc theo trạng thái', async () => {
      await statusFilter.selectOption('summarized')
      await row(1).waitFor()
    })
    for (const n of [2, 3]) {
      await measure('mở tin ngắn', async () => {
        await row(n).getByRole('button').click()
        await briefOf(n).waitFor()
      })
    }
    await statusFilter.selectOption('')
    await measure('lọc theo nguồn', async () => {
      await sourceFilter.selectOption({ label: 'Nguồn 05' })
      await rows.filter({ hasText: 'Nguồn 05' }).first().waitFor()
    })
    await measure('tải thêm', async () => {
      await page.getByRole('button', { name: 'Tải thêm' }).click()
      await rows.nth(50).waitFor()
    })
    await sourceFilter.selectOption('')
  }
  await expect(page.getByRole('status')).toContainText(`${SOURCES * ITEMS_PER_FEED} mới`, {
    timeout: 60_000,
  })
  const crawlMs = performance.now() - crawlStart
  // Tóm tắt phải còn chạy, nếu không số đo trên chưa đúng điều kiện của SC-007.
  await expect(summarizing).toBeVisible()

  console.log(`SC-002: crawl ${SOURCES} nguồn mất ${(crawlMs / 1000).toFixed(1)} giây`)
  for (const [name, values] of Object.entries(latencies)) {
    console.log(`SC-007: ${name}: ${values.length} lần, lâu nhất ${Math.max(...values).toFixed(0)} ms`)
  }
  expect(crawlMs).toBeLessThan(60_000)
  const all = Object.values(latencies).flat()
  expect(all.length).toBeGreaterThanOrEqual(10)
  expect(Math.max(...all)).toBeLessThan(1_000)
  await invoke(page, 'summaries.cancel')
})
