// Đọc RSS 2.0 và Atom thành `FeedItem` văn bản thuần. Feed là dữ liệu không đáng tin.

import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { JSDOM } from 'jsdom'
import { isWebUrl } from '../../../shared/url'
import { SourceError } from '../../core/errors'
import type { FeedItem } from '../../core/ports'

export interface Feed {
  title: string
  items: FeedItem[]
  warnings: string[]
}

type Node = Record<string, unknown>

// Giữ nguyên bên trong các phần tử này, vì chúng có thể chứa HTML không escape làm mất thứ tự chữ.
const RAW_ELEMENTS = [
  'rss.channel.item.description',
  'rss.channel.item.content:encoded',
  'feed.entry.summary',
  'feed.entry.content',
]

const parser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  stopNodes: RAW_ELEMENTS,
  isArray: (_name, path) =>
    path === 'rss.channel.item' || path === 'feed.entry' || path === 'feed.entry.link',
})

const BLOCK_ELEMENTS =
  'address,article,aside,blockquote,br,dd,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,tr,ul'

/** `fragment` không chạy script và không tải tài nguyên. */
function toPlainText(html: string): string {
  const fragment = JSDOM.fragment(html)
  for (const node of fragment.querySelectorAll('script,style,noscript,template')) node.remove()
  for (const node of fragment.querySelectorAll(BLOCK_ELEMENTS)) {
    node.before('\n')
    node.after('\n')
  }
  return (fragment.textContent ?? '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[\n ]*/g, '\n')
    .trim()
}

/** Giải mã entity HTML mà không coi `<` trong chuỗi là thẻ. */
function decodeEntities(text: string): string {
  return JSDOM.fragment(text.replaceAll('<', '&lt;')).textContent ?? ''
}

function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return text(value[0])
  const inner = (value as Node | undefined)?.['#text']
  return typeof inner === 'string' ? inner : ''
}

/** Nội dung thô của phần tử trong `RAW_ELEMENTS`: CDATA, HTML đã escape, hoặc markup lồng nhau. */
function markup(value: unknown): string {
  const raw = text(value)
  if (raw.includes('<![CDATA[')) return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  return raw.includes('<') ? raw : decodeEntities(raw)
}

function webUrl(href: string, base: string): string | null {
  const url = href ? URL.parse(href.trim(), base)?.href : undefined
  return url && isWebUrl(url) ? url : null
}

function time(value: unknown): number | null {
  const milliseconds = Date.parse(text(value))
  return Number.isNaN(milliseconds) ? null : milliseconds
}

function title(value: unknown): string {
  return decodeEntities(text(value)).replace(/\s+/g, ' ').trim()
}

function rssItem(item: Node, feedUrl: string): FeedItem {
  const guid = text(item['guid']).trim() || null
  const isPermaLink = (item['guid'] as Node | undefined)?.['@_isPermaLink'] !== 'false'
  const link =
    webUrl(text(item['link']), feedUrl) ??
    (guid && isPermaLink && /^https?:\/\//i.test(guid) ? webUrl(guid, feedUrl) : null)
  return {
    guid,
    url: link,
    title: title(item['title']),
    publishedAt: time(item['pubDate']) ?? time(item['dc:date']),
    content: toPlainText(markup(item['content:encoded']) || markup(item['description'])),
  }
}

function atomItem(entry: Node, feedUrl: string): FeedItem {
  const links = (entry['link'] ?? []) as Node[]
  const link = links.find((node) => (node['@_rel'] ?? 'alternate') === 'alternate')
  const body = entry['content'] ?? entry['summary']
  const type = (body as Node | undefined)?.['@_type']
  const content = markup(body)
  return {
    guid: text(entry['id']).trim() || null,
    url: webUrl(String(link?.['@_href'] ?? ''), feedUrl),
    title: title(entry['title']),
    publishedAt: time(entry['published']) ?? time(entry['updated']),
    // `type="text"` (mặc định) là văn bản, nên `<` trong đó không phải thẻ.
    content: type === 'html' || type === 'xhtml' ? toPlainText(content) : content.trim(),
  }
}

// shortcut: đọc feed ngay trên main thread; chuyển sang worker nếu T098 đo thấy giao diện bị đứng.
export function parseFeed(xml: string, feedUrl: string): Feed {
  let document: Node
  try {
    document = parser.parse(xml) as Node
  } catch (error) {
    throw new SourceError('not_a_feed', 'không phải feed RSS hoặc Atom', { cause: error })
  }

  const channel = (document['rss'] as Node | undefined)?.['channel'] as Node | undefined
  const atom = document['feed'] as Node | undefined
  const root = channel ?? atom
  if (typeof root !== 'object') {
    throw new SourceError('not_a_feed', 'không phải feed RSS hoặc Atom')
  }

  const items = channel
    ? ((channel['item'] ?? []) as Node[]).map((item) => rssItem(item, feedUrl))
    : ((atom?.['entry'] ?? []) as Node[]).map((entry) => atomItem(entry, feedUrl))

  // shortcut: `XMLValidator` bị đánh dấu deprecated ở 5.12; chuyển sang `fast-xml-validator` khi nâng major.
  const malformed = XMLValidator.validate(xml) !== true
  if (malformed && items.length === 0) {
    throw new SourceError('not_a_feed', 'không phải feed RSS hoặc Atom')
  }

  return {
    title: title(root['title']),
    items,
    warnings: malformed ? ['feed sai định dạng một phần, một số bài có thể bị thiếu'] : [],
  }
}

/** Chọn bảng mã theo BOM, header HTTP, rồi khai báo XML (RFC 7303). */
export function decodeFeed(bytes: Uint8Array, contentType: string | null): string {
  const bom =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
          ? 'utf-8'
          : undefined
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200))
  const label =
    bom ??
    contentType?.match(/charset\s*=\s*["']?([\w.:-]+)/i)?.[1] ??
    head.match(/^<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/)?.[1]
  try {
    return new TextDecoder(label ?? 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}
