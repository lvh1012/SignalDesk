// Màn hình Tin: danh sách bài bên trái, nội dung bài bên phải (FR-037).

import { useEffect, useRef, useState } from 'react'
import type {
  ArticleDetail,
  ArticleFilter,
  ArticlePage,
  ArticleStatus,
} from '../../../shared/article'
import type { Source } from '../../../shared/source'
import { api, errorMessage, unwrap } from '../../lib/api'
import { formatTime } from '../../lib/format'
import { BriefView } from './BriefView'
import { CrawlBar } from './CrawlBar'
import { SummaryBar } from './SummaryBar'

const PAGE_SIZE = 50
const MAX_PAGE_SIZE = 100

const STATUS_LABELS: Record<ArticleStatus, string> = {
  pending: 'Chưa tóm tắt',
  summarizing: 'Đang tóm tắt',
  summarized: 'Đã tóm tắt',
  failed: 'Lỗi',
  insufficient: 'Không đủ nội dung',
}
/** `summarizing` chỉ là trạng thái tạm nên không lọc theo nó. */
const FILTER_STATUSES = ['pending', 'summarized', 'failed', 'insufficient'] as const

type Filter = Pick<ArticleFilter, 'sourceId' | 'status'>

export function ArticlesPage({
  onShowSources,
  onShowSettings,
}: {
  onShowSources: () => void
  onShowSettings: () => void
}) {
  const [sources, setSources] = useState<Source[]>([])
  const [filter, setFilter] = useState<Filter>({})
  const [page, setPage] = useState<ArticlePage | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [detail, setDetail] = useState<ArticleDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Tăng khi Main báo danh sách bài thay đổi. */
  const [version, setVersion] = useState(0)
  /** Tăng mỗi lần tải lại danh sách, để bỏ kết quả của yêu cầu cũ. */
  const generation = useRef(0)
  const loadedCount = useRef(0)
  /** Bài đang đọc; giữ bài cũ tới khi tải xong bài vừa chọn để không nhấp nháy. */
  const shown = selectedId === null ? null : detail

  const report = (cause: unknown) => setError(errorMessage(cause))

  useEffect(() => api.events.onArticlesChanged(() => setVersion((value) => value + 1)), [])

  useEffect(() => {
    unwrap(api.sources.list()).then(setSources, report)
  }, [])

  useEffect(() => {
    loadedCount.current = page?.items.length ?? 0
  }, [page])

  useEffect(() => {
    const current = ++generation.current
    const limit = Math.min(MAX_PAGE_SIZE, Math.max(PAGE_SIZE, loadedCount.current))
    unwrap(api.articles.list({ ...filter, limit })).then((result) => {
      if (current !== generation.current) return
      setPage(result)
      // Giữ nguyên bài đang đọc khi có bài mới chèn lên đầu danh sách.
      setSelectedId((id) => id ?? result.items[0]?.id ?? null)
    }, report)
  }, [filter, version])

  useEffect(() => {
    if (selectedId === null) return
    let stale = false
    unwrap(api.articles.get({ id: selectedId })).then((article) => {
      if (!stale) setDetail(article)
    }, report)
    return () => {
      stale = true
    }
  }, [selectedId, version])

  function changeFilter(next: Filter) {
    loadedCount.current = 0
    setSelectedId(null)
    setPage(null)
    setError(null)
    setFilter(next)
  }

  async function loadMore() {
    if (!page?.nextCursor) return
    const current = generation.current
    try {
      const next = await unwrap(
        api.articles.list({ ...filter, cursor: page.nextCursor, limit: PAGE_SIZE }),
      )
      if (current !== generation.current) return
      setPage({ items: [...page.items, ...next.items], nextCursor: next.nextCursor })
    } catch (cause) {
      report(cause)
    }
  }

  function openOriginal(id: number) {
    setError(null)
    unwrap(api.articles.openOriginal({ id })).catch(report)
  }

  const filtered = filter.sourceId !== undefined || filter.status !== undefined

  return (
    <div className="screen">
      <section className="list-column" aria-label="Danh sách bài">
        <div className="list-header">
          <CrawlBar onShowSources={onShowSources} />
          <SummaryBar version={version} onShowSettings={onShowSettings} />
          <div className="filters">
            <label>
              Nguồn
              <select
                value={filter.sourceId ?? ''}
                onChange={(event) =>
                  changeFilter({ ...filter, sourceId: Number(event.target.value) || undefined })
                }
              >
                <option value="">Tất cả</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Trạng thái
              <select
                value={filter.status ?? ''}
                onChange={(event) =>
                  changeFilter({
                    ...filter,
                    status: FILTER_STATUSES.find((status) => status === event.target.value),
                  })
                }
              >
                <option value="">Tất cả</option>
                {FILTER_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="list-scroll">
          <ul className="article-list">
            {page?.items.map((article) => (
              <li key={article.id}>
                <button
                  type="button"
                  className="row"
                  aria-current={article.id === selectedId ? 'true' : undefined}
                  onClick={() => setSelectedId(article.id)}
                >
                  <span className="row-title">{article.title}</span>
                  <span className="row-meta">
                    {article.sourceName} · {formatTime(article.publishedAt)}
                    {article.status !== 'pending' && ` · ${STATUS_LABELS[article.status]}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {page?.items.length === 0 && (
            <p className="empty muted">
              {filtered
                ? 'Không có bài nào khớp bộ lọc.'
                : 'Chưa có bài nào. Thêm nguồn ở màn hình Nguồn rồi bấm “Crawl ngay”.'}
            </p>
          )}
          {page?.nextCursor && (
            <div className="load-more">
              <button type="button" className="button" onClick={() => void loadMore()}>
                Tải thêm
              </button>
            </div>
          )}
        </div>
      </section>

      {/* `key` để cuộn về đầu khi chuyển bài. */}
      <main className="detail" key={shown?.id}>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {shown ? (
          <article>
            <div className="detail-meta muted">
              {shown.sourceName} · {formatTime(shown.publishedAt)}
            </div>
            <h2>{shown.title}</h2>
            <div className="chips">
              <span className="chip">{STATUS_LABELS[shown.status]}</span>
              <span className="chip">
                {shown.contentKind === 'full' ? 'Toàn văn' : 'Nội dung từ feed'}
              </span>
              <button
                type="button"
                className="button outline"
                disabled={!shown.url}
                onClick={() => openOriginal(shown.id)}
              >
                Mở bài gốc
              </button>
            </div>
            <BriefView article={shown} onError={report} />
            <hr />
            {shown.content ? (
              shown.content.split('\n').map((paragraph, index) => <p key={index}>{paragraph}</p>)
            ) : (
              <p className="muted">Feed không có nội dung cho bài này.</p>
            )}
          </article>
        ) : (
          <p className="muted">Chọn một bài để đọc.</p>
        )}
      </main>
    </div>
  )
}
