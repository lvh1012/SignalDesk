// Gọi worker trích nội dung, để trang lớn không làm đứng giao diện (research.md R7).

import { Worker } from 'node:worker_threads'

export interface ExtractedPage {
  /** Nội dung bài dạng văn bản thuần; rỗng nếu không tìm được. */
  text: string
  pageTitle: string
  /** `<title>`, tiêu đề Readability và các `h1`, để so với tiêu đề trong feed. */
  titles: string[]
}

/** null nếu không trích được: trang quá lớn, quá lâu hoặc làm hỏng worker. */
export type Extract = (
  html: string,
  url: string,
  signal: AbortSignal,
) => Promise<ExtractedPage | null>

const MAX_BYTES = 5 * 1024 * 1024
const TIMEOUT_MS = 20_000

export function createWorkerExtract(workerPath: string): Extract {
  return async (html, url, signal) => {
    signal.throwIfAborted()
    if (Buffer.byteLength(html) > MAX_BYTES) return null

    const abort = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
    const worker = new Worker(workerPath, { workerData: { extract: { html, url } } })
    try {
      return await new Promise<ExtractedPage | null>((resolve) => {
        abort.addEventListener('abort', () => resolve(null), { once: true })
        worker.once('message', resolve)
        worker.once('error', () => resolve(null))
        worker.once('exit', () => resolve(null))
      })
    } finally {
      void worker.terminate()
      signal.throwIfAborted()
    }
  }
}
