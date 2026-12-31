// Màn hình Nguồn: danh sách nguồn và form thêm hoặc sửa (FR-001 đến FR-004).

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Source } from '../../../shared/source'
import { api, errorMessage, unwrap } from '../../lib/api'
import { formatTime } from '../../lib/format'

export function SourcesPage() {
  const [sources, setSources] = useState<Source[] | null>(null)
  const [editing, setEditing] = useState<Source | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Nút đã mở hộp xác nhận, để trả focus về khi hủy. */
  const deleteButton = useRef<HTMLButtonElement | null>(null)

  const load = useCallback(
    () =>
      unwrap(api.sources.list()).then(setSources, (cause: unknown) =>
        setError(errorMessage(cause)),
      ),
    [],
  )

  useEffect(() => {
    void load()
    // Crawl cập nhật lỗi, cảnh báo và thời điểm của từng nguồn.
    return api.events.onCrawlProgress(() => void load())
  }, [load])

  async function act(action: Promise<unknown>) {
    setError(null)
    try {
      await action
    } catch (cause) {
      setError(errorMessage(cause))
    }
    await load()
  }

  function cancelDelete() {
    setDeletingId(null)
    deleteButton.current?.focus()
  }

  function remove(id: number) {
    setDeletingId(null)
    if (editing?.id === id) setEditing(null)
    void act(unwrap(api.sources.remove({ id })))
  }

  return (
    <div className="screen">
      <main className="source-column">
        <h1>Nguồn</h1>
        {sources && (
          <div className="muted">
            {sources.length} nguồn · {sources.filter((source) => source.enabled).length} đang bật
          </div>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {sources?.length === 0 && (
          <p className="muted">Chưa có nguồn nào. Thêm địa chỉ feed ở khung bên phải.</p>
        )}
        {!!sources?.length && (
          <ul className="source-list">
            {sources.map((source) => (
              <li key={source.id}>
                <div className="source">
                  <button
                    type="button"
                    role="switch"
                    className="switch"
                    aria-checked={source.enabled}
                    aria-label={`Bật ${source.name}`}
                    onClick={() =>
                      void act(
                        unwrap(
                          api.sources.setEnabled({ id: source.id, enabled: !source.enabled }),
                        ),
                      )
                    }
                  >
                    <span />
                  </button>
                  <div className="source-info">
                    <div className="source-name">{source.name}</div>
                    <div className="source-detail muted">{source.feedUrl}</div>
                    <SourceState source={source} />
                  </div>
                  <div className="source-actions">
                    <button
                      type="button"
                      className="button"
                      aria-label={`Sửa ${source.name}`}
                      onClick={() => setEditing(source)}
                    >
                      Sửa
                    </button>
                    <button
                      type="button"
                      className="button"
                      aria-label={`Xóa ${source.name}`}
                      onClick={(event) => {
                        deleteButton.current = event.currentTarget
                        setDeletingId(source.id)
                      }}
                    >
                      Xóa
                    </button>
                  </div>
                </div>
                {deletingId === source.id && (
                  <div
                    className="confirm"
                    role="alertdialog"
                    aria-label="Xác nhận xóa nguồn"
                    onKeyDown={(event) => event.key === 'Escape' && cancelDelete()}
                  >
                    <span>Xóa “{source.name}”? Bài đã crawl vẫn được giữ.</span>
                    <button type="button" className="button" autoFocus onClick={cancelDelete}>
                      Hủy
                    </button>
                    <button
                      type="button"
                      className="button destructive"
                      onClick={() => remove(source.id)}
                    >
                      Xóa nguồn
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>

      <aside className="source-panel">
        {/* `key` để form nạp lại giá trị khi đổi nguồn đang sửa. */}
        <SourceForm
          key={editing?.id ?? 'new'}
          editing={editing}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
          onCancel={() => setEditing(null)}
        />
      </aside>
    </div>
  )
}

function SourceState({ source }: { source: Source }) {
  const at = source.lastCrawledAt === null ? '' : formatTime(source.lastCrawledAt)
  if (source.lastError) {
    return (
      <div className="source-state danger-text">
        Lỗi lúc {at}: {source.lastError}
      </div>
    )
  }
  if (source.lastWarning) {
    return (
      <div className="source-state">
        <span className="muted">Crawl lúc {at} · </span>
        <span className="warning-text">Cảnh báo: {source.lastWarning}</span>
      </div>
    )
  }
  return <div className="source-state muted">{at ? `Crawl lúc ${at}` : 'Chưa crawl'}</div>
}

function SourceForm({
  editing,
  onSaved,
  onCancel,
}: {
  editing: Source | null
  onSaved: () => void
  onCancel: () => void
}) {
  const [feedUrl, setFeedUrl] = useState(editing?.feedUrl ?? '')
  const [name, setName] = useState(editing?.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const urlInput = useRef<HTMLInputElement>(null)

  async function submit() {
    setSaving(true)
    setError(null)
    const input = { feedUrl: feedUrl.trim(), name: name.trim() || undefined }
    try {
      await unwrap(
        editing ? api.sources.update({ id: editing.id, ...input }) : api.sources.create(input),
      )
      setFeedUrl('')
      setName('')
      onSaved()
    } catch (cause) {
      setError(errorMessage(cause))
      urlInput.current?.focus()
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <h2>{editing ? 'Sửa nguồn' : 'Thêm nguồn'}</h2>
      <label>
        Địa chỉ feed
        <input
          ref={urlInput}
          type="url"
          required
          pattern="\s*[Hh][Tt][Tt][Pp][Ss]?://.+"
          title="Địa chỉ bắt đầu bằng http:// hoặc https://"
          maxLength={2000}
          value={feedUrl}
          aria-invalid={error !== null}
          aria-describedby={error ? 'source-error' : undefined}
          onChange={(event) => setFeedUrl(event.target.value)}
        />
      </label>
      {error && (
        <div id="source-error" className="error-text" role="alert">
          {error}
        </div>
      )}
      <label>
        Tên (không bắt buộc)
        <input
          type="text"
          maxLength={200}
          placeholder={editing ? 'Giữ tên cũ nếu để trống' : 'Lấy từ feed nếu để trống'}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button type="submit" className="button primary" disabled={saving}>
        {saving ? 'Đang kiểm tra…' : editing ? 'Lưu' : 'Kiểm tra và thêm'}
      </button>
      {editing && (
        <button type="button" className="button" onClick={onCancel}>
          Hủy sửa
        </button>
      )}
      <p className="help muted">Hệ thống đọc thử feed trước khi lưu. Hỗ trợ RSS 2.0 và Atom.</p>
    </form>
  )
}
