// Server HTTP cục bộ cho test: feed, trang báo, trang chặn, phản hồi chậm và lỗi theo kịch bản.

import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface FixtureResponse {
  status?: number
  headers?: Record<string, string>
  body?: string | Uint8Array
  /** Chờ trước khi trả lời, để giả lập phản hồi chậm. */
  delayMs?: number
  /** Đóng kết nối mà không trả lời, để giả lập lỗi mạng. */
  destroy?: boolean
}

export interface FixtureRequest {
  method: string
  /** Gồm cả query. */
  path: string
  headers: IncomingHttpHeaders
  body: string
}

export type FixtureRoute = FixtureResponse | ((request: FixtureRequest) => FixtureResponse)

export interface FixtureServer {
  readonly origin: string
  readonly requests: readonly FixtureRequest[]
  url(path: string): string
  /** Khớp đường dẫn kèm query trước, sau đó khớp đường dẫn không query. */
  route(path: string, route: FixtureRoute): void
  reset(): void
  close(): Promise<void>
}

export async function startFixtureServer(): Promise<FixtureServer> {
  const routes = new Map<string, FixtureRoute>()
  const requests: FixtureRequest[] = []
  const timers = new Set<NodeJS.Timeout>()

  const server = createServer(async (incoming, response) => {
    const path = incoming.url ?? '/'
    const chunks: Buffer[] = []
    for await (const chunk of incoming) chunks.push(chunk as Buffer)
    const request = {
      method: incoming.method ?? 'GET',
      path,
      headers: incoming.headers,
      body: Buffer.concat(chunks).toString(),
    }
    requests.push(request)

    const route = routes.get(path) ?? routes.get(path.split('?')[0] ?? path) ?? { status: 404 }
    const reply = typeof route === 'function' ? route(request) : route
    const send = () => {
      if (reply.destroy) return void incoming.socket.destroy()
      response.writeHead(reply.status ?? 200, reply.headers).end(reply.body)
    }
    if (reply.delayMs === undefined) return send()
    const timer = setTimeout(() => {
      timers.delete(timer)
      send()
    }, reply.delayMs)
    timers.add(timer)
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  return {
    origin,
    requests,
    url: (path) => new URL(path, origin).href,
    route: (path, route) => void routes.set(path, route),
    reset() {
      routes.clear()
      requests.length = 0
    },
    async close() {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
    },
  }
}

export interface FeedEntry {
  title: string
  link?: string
  guid?: string
  publishedAt?: Date
  content?: string
}

const escapeXml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

const element = (name: string, value: string | undefined, attributes = '') =>
  value === undefined ? '' : `<${name}${attributes}>${escapeXml(value)}</${name}>`

const document = (contentType: string, body: string): FixtureResponse => ({
  headers: { 'content-type': `${contentType}; charset=utf-8` },
  body,
})

export function rssFeed(entries: FeedEntry[], title = 'Feed thử nghiệm'): FixtureResponse {
  const items = entries.map(
    (entry) =>
      `<item>${element('title', entry.title)}${element('link', entry.link)}` +
      element('guid', entry.guid, ' isPermaLink="false"') +
      element('pubDate', entry.publishedAt?.toUTCString()) +
      `${element('description', entry.content)}</item>`,
  )
  return document(
    'application/rss+xml',
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>${element('title', title)}${items.join('')}</channel></rss>`,
  )
}

export function atomFeed(entries: FeedEntry[], title = 'Feed thử nghiệm'): FixtureResponse {
  const items = entries.map((entry) => {
    const link = entry.link === undefined ? '' : `<link href="${escapeXml(entry.link)}"/>`
    return (
      `<entry>${element('title', entry.title)}${link}${element('id', entry.guid)}` +
      element('updated', entry.publishedAt?.toISOString()) +
      `${element('content', entry.content, ' type="text"')}</entry>`
    )
  })
  return document(
    'application/atom+xml',
    `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">${element('title', title)}${items.join('')}</feed>`,
  )
}

export function articlePage(article: { title: string; paragraphs: string[] }): FixtureResponse {
  const body = article.paragraphs.map((paragraph) => element('p', paragraph)).join('')
  return document(
    'text/html',
    `<!doctype html><html><head>${element('title', article.title)}</head><body>` +
      `<nav><a href="/">Trang chủ</a></nav><article>${element('h1', article.title)}${body}</article>` +
      `<footer>Liên hệ</footer></body></html>`,
  )
}

/** Trang thử thách chống bot trả mã 200, không phải bài viết. */
export function challengePage(): FixtureResponse {
  return document(
    'text/html',
    '<!doctype html><html><head><title>Just a moment...</title></head><body>' +
      '<div class="cf-challenge">Checking your browser before accessing this site.</div></body></html>',
  )
}
