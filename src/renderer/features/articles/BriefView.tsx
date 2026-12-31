// Tin ngắn của một bài, lý do khi không tóm tắt hay không lấy được toàn văn, và các thao tác
// (FR-014, FR-017, FR-036).

import { useState } from 'react'
import type { ArticleDetail, ContentFailure } from '../../../shared/article'
import { MODEL_IDS, MODELS } from '../../../shared/llm'
import { api, unwrap } from '../../lib/api'

const CONTENT_FAILURE_LABELS: Record<ContentFailure, string> = {
  blocked: 'trang chặn truy cập',
  challenge: 'trang yêu cầu xác minh',
  paywall: 'bài cần trả phí',
  timeout: 'trang không trả lời kịp',
  http_error: 'trang trả lỗi hoặc không kết nối được',
  not_article: 'không tìm thấy nội dung bài trên trang',
  no_url: 'bài không có địa chỉ gốc',
}

const STATUS_REASONS: Record<string, string> = {
  invalid_output: 'Model trả kết quả không đúng mẫu.',
  refused: 'Model từ chối tóm tắt bài này.',
  internal: 'Có lỗi khi tóm tắt. Xem log để biết chi tiết.',
}

const modelName = (model: string) => {
  const known = MODEL_IDS.find((id) => id === model)
  return known ? MODELS[known].displayName : model
}

export function BriefView({
  article,
  onError,
}: {
  article: ArticleDetail
  onError: (cause: unknown) => void
}) {
  // Bản của bài lúc bấm "Lấy lại toàn văn": nhận được bản mới nghĩa là Main đã làm xong.
  const [fetchingFrom, setFetchingFrom] = useState<ArticleDetail | null>(null)
  const fetching = fetchingFrom === article

  const { id, brief, status, statusReason, contentFailure } = article
  const running = status === 'summarizing'
  const reason = statusReason && STATUS_REASONS[statusReason]
  const blocked = contentFailure === 'blocked' || contentFailure === 'challenge'

  return (
    <>
      <div className="actions">
        <button
          type="button"
          className="button primary"
          disabled={running}
          onClick={() => void unwrap(api.summaries.run({ articleId: id })).catch(onError)}
        >
          {running
            ? 'Đang tóm tắt…'
            : brief
              ? 'Tạo lại'
              : status === 'failed'
                ? 'Thử lại'
                : 'Tóm tắt'}
        </button>
        <button
          type="button"
          className="button"
          disabled={!article.url || running || fetching}
          onClick={() => {
            setFetchingFrom(article)
            void unwrap(api.articles.refetch({ id })).catch((cause: unknown) => {
              setFetchingFrom(null)
              onError(cause)
            })
          }}
        >
          {fetching ? 'Đang lấy lại…' : 'Lấy lại toàn văn'}
        </button>
        {blocked && (
          <button
            type="button"
            className="button"
            onClick={() => void unwrap(api.articles.verifyInApp({ id })).catch(onError)}
          >
            Xác minh trong ứng dụng
          </button>
        )}
      </div>

      {contentFailure && (
        <p className="warning-text">
          {article.contentKind === 'full'
            ? 'Lần lấy lại gần nhất thất bại'
            : 'Không lấy được toàn văn'}
          : {CONTENT_FAILURE_LABELS[contentFailure]}.
        </p>
      )}
      {status === 'insufficient' && <p className="muted">Nội dung quá ngắn để tóm tắt.</p>}
      {reason && (
        <p className="error-text">
          {brief ? 'Lần tạo lại gần nhất thất bại. ' : ''}
          {reason}
        </p>
      )}

      {brief && (
        <section className="brief" aria-label="Tin ngắn">
          {brief.fields.map((field) => (
            <div key={field.label}>
              <h3>{field.label}</h3>
              {Array.isArray(field.value) ? (
                <ul>
                  {field.value.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p>{field.value}</p>
              )}
            </div>
          ))}
          <div className="detail-meta muted">
            Tạo từ {brief.contentKind === 'full' ? 'toàn văn' : 'nội dung feed'} ·{' '}
            {modelName(brief.model)} · effort {brief.effort}
            {brief.truncated && ' · bài quá dài nên chỉ tóm tắt phần đầu'}
          </div>
        </section>
      )}
    </>
  )
}
