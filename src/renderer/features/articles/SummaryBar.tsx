// "Tóm tắt tất cả", tiến độ và lý do hàng đợi dừng (FR-025, FR-026, FR-028).

import { useCallback, useEffect, useState } from 'react'
import type { SummaryStatus } from '../../../shared/brief'
import type { SummaryStopReason } from '../../../shared/llm'
import { api, errorMessage, unwrap } from '../../lib/api'
import { formatTime } from '../../lib/format'

export const STOP_MESSAGES: Record<SummaryStopReason, string> = {
  auth: 'Đã dừng tóm tắt: API key không hợp lệ hoặc đã hết hạn.',
  billing: 'Đã dừng tóm tắt: tài khoản đã hết credit hoặc chạm giới hạn chi tiêu.',
  model_unavailable: 'Đã dừng tóm tắt: tài khoản không dùng được model đã chọn.',
  not_installed: 'Đã dừng tóm tắt: chưa tìm thấy Claude Code trên máy.',
  not_logged_in: 'Đã dừng tóm tắt: Claude Code chưa đăng nhập.',
  unsupported_version: 'Đã dừng tóm tắt: phiên bản Claude Code chưa được hỗ trợ.',
  rate_limited: 'Đã dừng tóm tắt: vẫn bị giới hạn tần suất sau nhiều lần chờ. Hãy thử lại sau.',
  unavailable: 'Đã dừng tóm tắt: không kết nối được tới dịch vụ LLM. Hãy thử lại sau.',
  not_configured: 'Bài mới chưa được tóm tắt vì chưa cấu hình LLM.',
}

export function SummaryBar({
  version,
  onShowSettings,
}: {
  /** Đổi khi danh sách bài thay đổi. */
  version: number
  onShowSettings: () => void
}) {
  const [status, setStatus] = useState<SummaryStatus | null>(null)
  const [pending, setPending] = useState(0)
  const [configured, setConfigured] = useState(true)
  /** Phương thức không cần API key, gợi ý khi phương thức đang dùng API key hết credit. */
  const [alternative, setAlternative] = useState<string | null>(null)
  /** Số bài đang chờ người dùng xác nhận gửi đi. */
  const [confirming, setConfirming] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const report = useCallback((cause: unknown) => setError(errorMessage(cause)), [])
  const refresh = useCallback(
    () => unwrap(api.summaries.status()).then(setStatus, report),
    [report],
  )

  useEffect(() => {
    void refresh()
    const offProgress = api.events.onSummaryProgress(() => void refresh())
    const offStopped = api.events.onSummaryStopped(() => void refresh())
    return () => {
      offProgress()
      offStopped()
    }
  }, [refresh])

  useEffect(() => {
    unwrap(api.summaries.countPending()).then(({ count }) => setPending(count), report)
  }, [version, report])

  useEffect(() => {
    Promise.all([unwrap(api.settings.get()), unwrap(api.llm.listMethods())]).then(
      ([settings, methods]) => {
        const current = methods.find((method) => method.id === settings['llm.method'])
        const other = methods.find((method) => !method.usesApiKey)
        setConfigured(!!settings['llm.method'])
        setAlternative(current?.usesApiKey ? (other?.displayName ?? null) : null)
      },
      report,
    )
  }, [report])

  async function confirm(confirmedCount: number) {
    setConfirming(null)
    setError(null)
    await unwrap(api.summaries.runAllPending({ confirmedCount })).catch(report)
    await refresh()
  }

  const current = status?.current

  return (
    <div className="summary-bar">
      {!configured && (
        <p className="muted">
          Chưa cấu hình LLM.{' '}
          <button type="button" className="link" onClick={onShowSettings}>
            Chọn phương thức
          </button>
        </p>
      )}
      {current ? (
        <>
          <progress
            aria-label="Tiến độ tóm tắt"
            value={current.done}
            max={current.total || 1}
          />
          <span className="muted">
            Đã tóm tắt {current.done}/{current.total} bài
            {current.retryAt !== null && ` · đang chờ, thử lại lúc ${formatTime(current.retryAt)}`}
          </span>
          <button
            type="button"
            className="button"
            onClick={() => void unwrap(api.summaries.cancel()).then(refresh, report)}
          >
            Dừng tóm tắt
          </button>
        </>
      ) : confirming !== null ? (
        <div role="alertdialog" aria-label="Xác nhận tóm tắt tất cả" className="summary-confirm">
          <span>Gửi {confirming} bài tới Anthropic để tóm tắt?</span>
          <button type="button" className="button" autoFocus onClick={() => setConfirming(null)}>
            Hủy
          </button>
          <button type="button" className="button primary" onClick={() => void confirm(confirming)}>
            Tóm tắt {confirming} bài
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="button"
          disabled={!configured || pending === 0}
          onClick={() => setConfirming(pending)}
        >
          Tóm tắt tất cả ({pending})
        </button>
      )}
      {!current && status?.stopReason && status.stopReason !== 'not_configured' && (
        <p className="error-text" role="alert">
          {STOP_MESSAGES[status.stopReason]}
          {status.stopReason === 'billing' && alternative && (
            <>
              {' '}
              Bạn có thể chuyển sang {alternative} ở{' '}
              <button type="button" className="link" onClick={onShowSettings}>
                Cài đặt
              </button>
              .
            </>
          )}
        </p>
      )}
      {status?.stopReason === 'not_configured' && configured && (
        <p className="muted">{STOP_MESSAGES.not_configured}</p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
