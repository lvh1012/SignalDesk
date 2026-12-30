import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  articlePage,
  atomFeed,
  challengePage,
  rssFeed,
  startFixtureServer,
  type FixtureServer,
} from '../fixtures/server'

describe('server fixture', () => {
  let server: FixtureServer

  beforeEach(async () => {
    server = await startFixtureServer()
  })
  afterEach(() => server.close())

  it('phục vụ feed, trang báo và trang chặn theo đường dẫn', async () => {
    server.route('/feed.xml', rssFeed([{ title: 'A & <B>', link: server.url('/a'), guid: '1' }]))
    server.route('/atom.xml', atomFeed([{ title: 'C', link: server.url('/c'), guid: '2' }]))
    server.route('/a', articlePage({ title: 'Bài A', paragraphs: ['Đoạn một.'] }))
    server.route('/blocked', challengePage())

    const feed = await fetch(server.url('/feed.xml'))
    expect(feed.headers.get('content-type')).toContain('application/rss+xml')
    const xml = await feed.text()
    expect(xml).toContain('<title>A &amp; &lt;B&gt;</title>')
    expect(xml).toContain('<guid isPermaLink="false">1</guid>')

    await expect((await fetch(server.url('/atom.xml'))).text()).resolves.toContain('<entry>')
    await expect((await fetch(server.url('/a'))).text()).resolves.toContain('<p>Đoạn một.</p>')
    await expect((await fetch(server.url('/blocked'))).text()).resolves.toContain('cf-challenge')
    expect(server.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  })

  it('trả 404 cho đường dẫn chưa khai báo và ghi lại yêu cầu', async () => {
    const response = await fetch(server.url('/khong-co?x=1'), { headers: { 'x-test': 'co' } })
    expect(response.status).toBe(404)
    expect(server.requests).toMatchObject([
      { method: 'GET', path: '/khong-co?x=1', headers: { 'x-test': 'co' } },
    ])
    server.reset()
    expect(server.requests).toEqual([])
  })

  it('kịch bản có thể đổi theo từng lần gọi', async () => {
    let calls = 0
    server.route('/flaky', () => (++calls === 1 ? { status: 503 } : { body: 'ổn' }))

    expect((await fetch(server.url('/flaky'))).status).toBe(503)
    await expect((await fetch(server.url('/flaky?lan=2'))).text()).resolves.toBe('ổn')
  })

  it('giả lập phản hồi chậm và lỗi kết nối', async () => {
    server.route('/slow', { body: 'muộn', delayMs: 2_000 })
    server.route('/drop', { destroy: true })

    await expect(fetch(server.url('/slow'), { signal: AbortSignal.timeout(100) })).rejects.toThrow()
    await expect(fetch(server.url('/drop'))).rejects.toThrow()
  })

  it('chuyển hướng', async () => {
    server.route('/old', { status: 302, headers: { location: '/new' } })
    server.route('/new', { body: 'đích' })
    await expect((await fetch(server.url('/old'))).text()).resolves.toBe('đích')
  })

  it('đóng được khi còn phản hồi đang chờ', async () => {
    const other = await startFixtureServer()
    other.route('/slow', { delayMs: 60_000 })
    const pending = fetch(other.url('/slow')).catch(() => 'đã ngắt')
    await expect.poll(() => other.requests.length).toBe(1)

    await other.close()
    await expect(pending).resolves.toBe('đã ngắt')
  })
})
