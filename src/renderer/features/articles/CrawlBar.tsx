// Tiêu đề màn hình Tin kèm nút crawl, tiến độ và kết quả lần crawl gần nhất (FR-011).

import { useCallback, useEffect, useState } from 'react'
import type { CrawlStatus } from '../../../shared/crawl'
import { api, errorMessage, unwrap } from '../../lib/api'
import { formatTime } from '../../lib/format'
import { STOP_MESSAGES } from './SummaryBar'

export function CrawlBar({ onShowSources }: { onShowSources: () => void }) {
  const [status, setStatus] = useState<CrawlStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(
    () =>
      unwrap(api.crawl.status()).then(setStatus, (cause: unknown) => setError(errorMessage(cause))),
    [],
  )

  useEffect(() => {
    void refresh()
    return api.events.onCrawlProgress(() => void refresh())
  }, [refresh])

  async function start() {
    setError(null)
    try {
      await unwrap(api.crawl.start())
    } catch (cause) {
      setError(errorMessage(cause))
    }
    await refresh()
  }

  const current = status?.current
  const last = status?.recent[0]
  /** Lần chạy theo lịch diễn ra khi người dùng không nhìn, nên nói rõ (FR-011). */
  const background = last?.trigger === 'scheduled'

  return (
    <>
      <div className="title-row">
        <h1>Tin</h1>
        <button
          type="button"
          className="button primary"
          disabled={!status || !!current}
          onClick={() => void start()}
        >
          {current ? 'Đang crawl…' : 'Crawl ngay'}
        </button>
      </div>
      <div className="crawl-status" role="status">
        {current ? (
          <>
            <progress
              aria-label="Tiến độ crawl"
              value={current.doneSources}
              max={current.totalSources || 1}
            />
            <span>
              Đã đọc {current.doneSources}/{current.totalSources} nguồn · {current.newCount} bài mới
            </span>
          </>
        ) : last?.state === 'completed' ? (
          <>
            <span>
              {background ? 'Crawl nền' : 'Crawl'} lúc {formatTime(last.startedAt)}:{' '}
              <strong>{last.newCount} mới</strong> · {last.duplicateCount} trùng ·{' '}
              {last.skippedCount} bỏ qua
            </span>
            {last.sourceErrors.length > 0 && (
              <button type="button" className="link danger-text" onClick={onShowSources}>
                {last.sourceErrors.length} nguồn lỗi:{' '}
                {last.sourceErrors.map((failure) => failure.sourceName).join(', ')}
              </button>
            )}
            {background && last.summaryStopReason && (
              <span className="danger-text">{STOP_MESSAGES[last.summaryStopReason]}</span>
            )}
          </>
        ) : (
          status && (
            <span>
              {last
                ? `Lần crawl ${background ? 'nền ' : ''}lúc ${formatTime(last.startedAt)} ` +
                  'bị gián đoạn.'
                : 'Chưa crawl lần nào.'}
            </span>
          )
        )}
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
