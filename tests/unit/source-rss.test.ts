import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createRssSource } from '../../src/main/connectors/source-rss'
import { startFixtureServer, type FixtureServer } from '../fixtures/server'

const fixture = (name: string) => readFileSync(join(import.meta.dirname, '../fixtures/feeds', name))

let server: FixtureServer
const rss = createRssSource()
const signal = () => new AbortController().signal

beforeAll(async () => {
  server = await startFixtureServer()
})
afterAll(() => server.close())
beforeEach(() => server.reset())

function serve(name: string, contentType = 'application/xml'): string {
  server.route('/feed', { headers: { 'content-type': contentType }, body: fixture(name) })
  return server.url('/feed')
}

const fetchItems = (url: string) => rss.fetchItems(url, signal())

describe('connector rss', () => {
  it('RSS 2.0: ưu tiên content:encoded, chuyển về văn bản thuần, không giữ script', async () => {
    const { items, warnings } = await fetchItems(serve('rss2.xml'))
    expect(warnings).toEqual([])
    expect(items[0]).toEqual({
      guid: 'mn-1',
      url: 'https://manguon.example.org/bai/1?utm_source=rss',
      title: 'Runtime mới & nhanh hơn',
      publishedAt: Date.UTC(2026, 11, 30, 8, 12),
      content: 'Đoạn một & hết.\nÝ A\nÝ B',
    })
  })

  it('RSS 2.0: guid là permalink dùng làm URL, đọc dc:date và HTML đã escape', async () => {
    const { items } = await fetchItems(serve('rss2.xml'))
    expect(items[1]).toEqual({
      guid: 'https://manguon.example.org/bai/2',
      url: 'https://manguon.example.org/bai/2',
      title: '2024',
      publishedAt: Date.UTC(2026, 11, 29, 10),
      content: 'Dòng một\nDòng hai é',
    })
  })

  it('bỏ URL không phải http, giải URL tương đối theo địa chỉ feed, đọc HTML không escape', async () => {
    const { items } = await fetchItems(serve('rss2.xml'))
    expect(items[2]).toMatchObject({ guid: 'mn-3', url: null, publishedAt: null, content: '' })
    expect(items[3]).toMatchObject({
      guid: null,
      url: server.url('/bai/4'),
      content: 'HTML không escape',
    })
  })

  it('Atom: chọn link alternate, content xhtml, tiêu đề và văn bản có ký tự <', async () => {
    const { items } = await fetchItems(serve('atom.xml', 'application/atom+xml'))
    expect(items).toEqual([
      {
        guid: 'urn:cloud:1',
        url: server.url('/tin/1'),
        title: 'Giá lưu trữ & phí đọc',
        publishedAt: Date.UTC(2026, 11, 30, 7, 45),
        content: 'Một hai ba.\nBốn.',
      },
      {
        guid: 'urn:cloud:2',
        url: 'https://cloud.example.com/tin/2',
        title: 'Thẻ <template> trong HTML',
        publishedAt: Date.UTC(2026, 11, 29, 22, 40),
        content: 'Dùng <template> & slot.',
      },
    ])
  })

  it('Atom của YouTube: lấy mô tả video trong media:group', async () => {
    server.route('/feed', {
      body:
        '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">' +
        '<title>Kênh</title><entry><id>v</id><title>Video</title><media:group>' +
        '<media:description>Dòng một: a &amp; b &lt; c\nDòng hai</media:description>' +
        '</media:group></entry></feed>',
    })
    const { items } = await fetchItems(server.url('/feed'))
    expect(items[0]!.content).toBe('Dòng một: a & b < c\nDòng hai')
  })

  it('mục thiếu GUID và URL vẫn được trả về để lõi đếm số bỏ qua', async () => {
    const { items } = await fetchItems(serve('no-guid.xml'))
    expect(items.map(({ guid, url }) => [guid, url])).toEqual([
      [null, 'https://example.com/a'],
      [null, null],
    ])
  })

  it.each([
    ['khai báo trong XML', 'application/xml'],
    ['header Content-Type', 'application/xml; charset=ISO-8859-1'],
  ])('đọc encoding khác UTF-8 theo %s', async (_name, contentType) => {
    const url = serve('latin1.xml', contentType)
    await expect(rss.probe(url, signal())).resolves.toEqual({ title: 'Café Zürich' })
    const { items } = await fetchItems(url)
    expect(items[0]).toMatchObject({ title: 'Été à Genève', content: 'Déjà vu' })
  })

  it('sai định dạng một phần: vẫn lấy bài đọc được và cảnh báo', async () => {
    const { items, warnings } = await fetchItems(serve('partial.xml'))
    expect(items[0]).toMatchObject({ title: 'Bài đọc được' })
    expect(warnings).toEqual([expect.stringContaining('sai định dạng')])
  })

  it('probe trả tên feed', async () => {
    await expect(rss.probe(serve('atom.xml'), signal())).resolves.toEqual({
      title: 'Bản tin Đám Mây',
    })
  })

  it.each(['not-feed.html', 'rỗng'])('%s không phải feed', async (name) => {
    server.route('/feed', { body: name === 'rỗng' ? '' : fixture(name) })
    await expect(rss.probe(server.url('/feed'), signal())).rejects.toMatchObject({
      name: 'SourceError',
      code: 'not_a_feed',
    })
  })

  it.each([
    ['mã 404', { status: 404 }, '404'],
    ['đóng kết nối', { destroy: true }, 'kết nối'],
    ['lớn hơn 10 MB', { body: Buffer.alloc(10 * 1024 * 1024 + 1, 'a') }, '10 MB'],
  ])('lỗi mạng khi %s', async (_name, route, message) => {
    server.route('/feed', route)
    await expect(fetchItems(server.url('/feed'))).rejects.toMatchObject({
      code: 'network',
      message: expect.stringContaining(message),
    })
  })

  it('dừng được qua AbortSignal khi phản hồi quá chậm', async () => {
    server.route('/feed', { delayMs: 5_000, body: 'x' })
    await expect(rss.fetchItems(server.url('/feed'), AbortSignal.timeout(100))).rejects.toMatchObject(
      { code: 'network', message: expect.stringContaining('thời gian chờ') },
    )
  })

  it('không tải địa chỉ không phải http', async () => {
    await expect(fetchItems('file:///c:/windows/win.ini')).rejects.toMatchObject({
      code: 'network',
    })
  })
})
