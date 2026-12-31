// SC-004, SC-006, SC-009 trên 50 bài thật, chạy bằng ứng dụng đã build với thư mục dữ liệu tạm.
// Chạy: npm run build && node tests/manual/measure-quality.ts <nguồn.json>
// File nguồn có dạng {"rss": [{"url": "https://…"}]}.
// Không đặt SIGNALDESK_TEST_API_KEY thì chỉ đo SC-009, không tốn tiền. Có key thì gọi LLM thật.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron } from '@playwright/test'
import { invoke } from '../fixtures/ipc.ts'

const SAMPLE = 50
/** Giá Haiku 5.5, model mặc định, theo research.md R8 (USD mỗi triệu token). */
const PRICE = { input: 0.1, output: 0.5 }
const DEADLINE_MS = 30 * 60_000
/** Chỉ để thử script này với server giả. */
const UPSTREAM = process.env['SIGNALDESK_UPSTREAM_URL'] ?? 'https://api.anthropic.com'

const feedsPath = process.argv[2]
if (!feedsPath) throw new Error('Thiếu đường dẫn file nguồn.')
const { rss } = JSON.parse(readFileSync(feedsPath, 'utf8')) as { rss: { url: string }[] }
const apiKey = process.env['SIGNALDESK_TEST_API_KEY']

// Ứng dụng không lưu số token, nên đếm ở một proxy cục bộ đứng giữa nó và API.
const tokens = { input: 0, output: 0 }
const proxy = createServer(async (request, response) => {
  try {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const headers = new Headers()
    for (const name of ['authorization', 'x-api-key', 'anthropic-version', 'anthropic-beta', 'content-type']) {
      const value = request.headers[name]
      if (typeof value === 'string') headers.set(name, value)
    }
    const upstream = await fetch(new URL(request.url ?? '/', UPSTREAM), {
      method: request.method ?? 'POST',
      headers,
      body: Buffer.concat(chunks),
    })
    const body = await upstream.text()
    for (const line of body.split('\n')) {
      if (!line.startsWith('data:')) continue
      const event = JSON.parse(line.slice(5)) as {
        type: string
        message?: { usage?: { input_tokens?: number } }
        usage?: { output_tokens?: number }
      }
      if (event.type === 'message_start') tokens.input += event.message?.usage?.input_tokens ?? 0
      if (event.type === 'message_delta') tokens.output += event.usage?.output_tokens ?? 0
    }
    const retryAfter = upstream.headers.get('retry-after')
    response
      .writeHead(upstream.status, {
        'content-type': upstream.headers.get('content-type') ?? 'application/json',
        ...(retryAfter && { 'retry-after': retryAfter }),
      })
      .end(body)
  } catch {
    response.writeHead(502).end()
  }
})
await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done))

const userData = mkdtempSync(join(tmpdir(), 'signaldesk-quality-'))
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined &&
      !['ELECTRON_RENDERER_URL', 'SIGNALDESK_TEST_API_KEY'].includes(entry[0]),
  ),
)
const app = await _electron.launch({
  args: ['.', `--user-data-dir=${userData}`],
  cwd: resolve(import.meta.dirname, '../..'),
  env: {
    ...env,
    SIGNALDESK_ANTHROPIC_URL: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`,
  },
  chromiumSandbox: true,
})

try {
  const page = await app.firstWindow()
  const deadline = Date.now() + DEADLINE_MS
  async function until(done: () => Promise<boolean>): Promise<void> {
    while (!(await done())) {
      if (Date.now() > deadline) throw new Error('Quá thời gian chờ.')
      await delay(2_000)
    }
  }

  await invoke(page, 'settings.update', { 'summary.auto': false })
  if (apiKey) await invoke(page, 'llm.setApiKey', { apiKey })
  for (const { url } of rss) {
    await invoke(page, 'sources.create', { feedUrl: url }).catch((error: Error) => {
      console.log(`Bỏ qua ${url}: ${error.message.split('\n')[0]}`)
    })
  }
  await invoke(page, 'crawl.start')
  await until(async () => (await invoke(page, 'crawl.status')).current === null)

  // Lấy xoay vòng mỗi nguồn một bài để mẫu trải trên nhiều trang.
  const perSource = []
  for (const source of await invoke(page, 'sources.list')) {
    const { items } = await invoke(page, 'articles.list', { sourceId: source.id, limit: SAMPLE })
    perSource.push(items)
  }
  const ids: number[] = []
  for (let n = 0; n < SAMPLE && ids.length < SAMPLE; n++) {
    for (const items of perSource) {
      const item = items[n]
      if (item && ids.length < SAMPLE) ids.push(item.id)
    }
  }
  const read = () => Promise.all(ids.map((id) => invoke(page, 'articles.get', { id })))

  console.log(`Đang lấy ${ids.length} bài…`)
  if (apiKey) {
    for (const articleId of ids) await invoke(page, 'summaries.run', { articleId })
    await until(async () => (await invoke(page, 'summaries.status')).current === null)
    const { stopReason } = await invoke(page, 'summaries.status')
    if (stopReason) throw new Error(`Hàng đợi tóm tắt dừng: ${stopReason}`)
  } else {
    for (const id of ids) await invoke(page, 'articles.refetch', { id })
    await until(async () =>
      (await read()).every((article) => article.contentKind === 'full' || article.contentFailure),
    )
  }

  const articles = await read()
  const required = (await invoke(page, 'template.get')).fields.filter((field) => field.required)
  const words = (value: string | string[]) => [value].flat().join(' ').split(/\s+/).filter(Boolean)

  // Đọc lướt bảng này để xác nhận không trang chặn hay trang lỗi nào bị coi là bài viết (SC-009).
  console.log('\n| Trang | Toàn văn | Trạng thái | Số từ tin | Tiêu đề | Đầu nội dung |')
  console.log('|---|---|---|---|---|---|')
  const hosts = new Set<string>()
  for (const article of articles) {
    const host = article.url ? new URL(article.url).host : '(không có địa chỉ)'
    if (article.url) hosts.add(host)
    const length = article.brief?.fields.reduce((sum, field) => sum + words(field.value).length, 0)
    const cell = (text: string) => text.replaceAll('|', '/').replace(/\s+/g, ' ')
    console.log(
      `| ${host} | ${article.contentFailure ?? 'đạt'} | ${article.status} | ${length ?? ''} | ` +
        `${cell(article.title).slice(0, 60)} | ${cell(article.content).slice(0, 100)} |`,
    )
  }

  function report(name: string, passed: number, total: number, target: number): void {
    const ratio = total ? passed / total : 0
    if (ratio < target) process.exitCode = 1
    console.log(
      `${name}: ${passed}/${total} (${(ratio * 100).toFixed(1)}%), cần ít nhất ${target * 100}%`,
    )
  }

  console.log(`\n${articles.length} bài từ ${hosts.size} trang.`)
  if (articles.length < SAMPLE || hosts.size < 10) {
    process.exitCode = 1
    console.log(`Chưa đủ mẫu: cần ${SAMPLE} bài từ ít nhất 10 trang.`)
  }
  const full = articles.filter((article) => article.contentKind === 'full')
  report('SC-009 lấy được toàn văn', full.length, articles.length, 0.85)

  if (apiKey) {
    // Bài `insufficient` không thuộc tập "có đủ nội dung" của SC-004.
    const eligible = articles.filter((article) => article.status !== 'insufficient')
    const complete = eligible.filter((article) =>
      required.every((field) =>
        article.brief?.fields.some(
          (value) => value.label === field.label && words(value.value).length,
        ),
      ),
    )
    report('SC-004 tin đủ trường bắt buộc', complete.length, eligible.length, 0.95)
    const briefs = articles.flatMap((article) => article.brief ?? [])
    // Đếm các cụm cách nhau bằng khoảng trắng; với tiếng Việt là số âm tiết.
    const short = briefs.filter(
      (brief) => brief.fields.reduce((sum, field) => sum + words(field.value).length, 0) <= 200,
    )
    report('SC-006 tin không quá 200 từ', short.length, briefs.length, 0.95)

    const cost = (tokens.input * PRICE.input + tokens.output * PRICE.output) / 1_000_000
    console.log(
      `Token: ${tokens.input} vào, ${tokens.output} ra. Chi phí ${cost.toFixed(4)} USD` +
        (briefs.length ? `, ${(cost / briefs.length).toFixed(5)} USD mỗi tin.` : '.'),
    )
  } else {
    console.log('Bỏ qua SC-004 và SC-006: chưa đặt SIGNALDESK_TEST_API_KEY.')
  }
} finally {
  await app.close()
  proxy.closeAllConnections()
  proxy.close()
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
