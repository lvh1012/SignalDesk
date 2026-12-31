// Connector nguồn RSS 2.0 và Atom (contracts/connectors.md).

import { isWebUrl } from '../../../shared/url'
import { decodeText } from '../../core/content/decode'
import { SourceError } from '../../core/errors'
import type { SourceConnector } from '../../core/ports'
import { parseFeed, type Feed } from './parse'

const MAX_BYTES = 10 * 1024 * 1024
const TIMEOUT_MS = 15_000

/** `net.fetch` của Electron dùng được proxy hệ thống; test dùng `fetch` của Node. */
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

async function download(fetch: Fetch, url: string, signal: AbortSignal): Promise<Feed> {
  if (!isWebUrl(url)) {
    throw new SourceError('network', 'địa chỉ không phải http hoặc https')
  }

  const abort = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
  try {
    const response = await fetch(url, {
      signal: abort,
      headers: {
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.1',
      },
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new SourceError('network', `máy chủ trả mã ${response.status}`)
    }

    const chunks: Uint8Array[] = []
    let size = 0
    // Đọc theo từng phần để dừng sớm, vì `content-length` có thể thiếu hoặc sai.
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength
      if (size > MAX_BYTES) throw new SourceError('network', 'feed lớn hơn 10 MB')
      chunks.push(chunk)
    }
    const xml = decodeText(Buffer.concat(chunks), response.headers.get('content-type'))
    return parseFeed(xml, response.url || url)
  } catch (error) {
    if (error instanceof SourceError) throw error
    throw new SourceError(
      'network',
      abort.aborted ? 'hết thời gian chờ' : 'không kết nối được',
      { cause: error },
    )
  }
}

export function createRssSource(fetch: Fetch = globalThis.fetch): SourceConnector {
  return {
    kind: 'source',
    id: 'rss',
    async probe(url, signal) {
      const { title } = await download(fetch, url, signal)
      return { title }
    },
    async fetchItems(url, signal) {
      const { items, warnings } = await download(fetch, url, signal)
      return { items, warnings }
    },
  }
}
