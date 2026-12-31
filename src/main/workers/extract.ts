// Worker trích nội dung bài bằng Readability (research.md R7). HTML là dữ liệu không đáng tin.

import { parentPort, workerData } from 'node:worker_threads'
import { Readability } from '@mozilla/readability'
import { JSDOM, VirtualConsole } from 'jsdom'
import type { ExtractedPage } from '../core/content/extractor'
import { toPlainText } from '../core/content/plain-text'

export function extractPage(html: string, url: string): ExtractedPage {
  // Mặc định jsdom không chạy script và không tải tài nguyên. Console rỗng để CSS hỏng không in ra ngoài.
  const dom = new JSDOM(html, { url, virtualConsole: new VirtualConsole() })
  const { document } = dom.window
  const pageTitle = document.title
  const headings = [...document.querySelectorAll('h1')].map((node) => node.textContent ?? '')
  // Readability sửa cây DOM, nên đọc mọi thứ khác trước.
  const article = new Readability(document).parse()
  dom.window.close()
  return {
    text: toPlainText(article?.content ?? ''),
    pageTitle,
    titles: [pageTitle, article?.title ?? '', ...headings],
  }
}

const job = (workerData as { extract?: { html: string; url: string } } | null)?.extract
if (job) parentPort?.postMessage(extractPage(job.html, job.url))
