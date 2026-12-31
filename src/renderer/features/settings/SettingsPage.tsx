// Màn hình Cài đặt: phương thức LLM, API key, model, tóm tắt tự động và crawl tự động
// (FR-006, FR-008, FR-021 đến FR-024, FR-033, FR-040, FR-042).

import { useEffect, useState, type FocusEvent } from 'react'
import { EFFORTS, MODEL_IDS, MODELS } from '../../../shared/llm'
import type { Settings, SettingsView } from '../../../shared/settings'
import { api, errorMessage, unwrap } from '../../lib/api'

type Method = { id: string; displayName: string; usesApiKey: boolean }

export function SettingsPage() {
  const [settings, setSettings] = useState<SettingsView | null>(null)
  const [methods, setMethods] = useState<Method[]>([])
  const [apiKey, setApiKey] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)

  const report = (cause: unknown) => setError(errorMessage(cause))

  useEffect(() => {
    unwrap(api.settings.get()).then(setSettings, report)
    unwrap(api.llm.listMethods()).then(setMethods, report)
  }, [])

  async function act(action: () => Promise<string | null>) {
    setError(null)
    setNotice(null)
    try {
      setNotice(await action())
    } catch (cause) {
      report(cause)
    }
    await unwrap(api.settings.get()).then(setSettings, report)
  }

  const save = (patch: Partial<Settings>) =>
    void act(async () => {
      await unwrap(api.settings.update(patch))
      return 'Đã lưu.'
    })

  /** Ô nhập lưu khi rời đi, nếu hợp lệ và khác giá trị đang có. */
  function saveOnBlur(
    event: FocusEvent<HTMLInputElement>,
    key: 'summary.language' | 'summary.maxPerCrawl' | 'schedule.intervalMinutes',
  ) {
    const input = event.target
    const value = input.type === 'number' ? input.valueAsNumber : input.value.trim()
    if (input.reportValidity() && value !== settings?.[key]) save({ [key]: value })
  }

  if (!settings) {
    return (
      <main className="settings">
        <h1>Cài đặt</h1>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
      </main>
    )
  }

  const method = settings['llm.method']
  const selected = methods.find((candidate) => candidate.id === method)
  const model = MODELS[settings['llm.model']]

  return (
    <main className="settings">
      <h1>Cài đặt</h1>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <p className="muted" role="status">
        {testing ? 'Đang kiểm tra kết nối…' : notice}
      </p>

      <section aria-labelledby="method-heading">
        <h2 id="method-heading">Phương thức tóm tắt</h2>
        <p className="muted">
          Khi tóm tắt, tiêu đề, tên nguồn, thời điểm đăng và nội dung bài viết được gửi tới
          Anthropic.
        </p>
        <label>
          Phương thức LLM
          <select
            value={method ?? ''}
            onChange={(event) => save({ 'llm.method': event.target.value || null })}
          >
            <option value="">Chưa chọn</option>
            {methods.map(({ id, displayName }) => (
              <option key={id} value={id}>
                {displayName}
              </option>
            ))}
          </select>
        </label>
        {selected && !selected.usesApiKey && (
          <p className="muted">
            Cần cài Claude Code bản native (claude.exe) trên máy này, rồi đăng nhập bằng lệnh{' '}
            <code>claude auth login</code>. Bấm “Kiểm tra kết nối” để xác nhận.
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={!method || testing}
            onClick={() => {
              if (!method) return
              setTesting(true)
              void act(async () => {
                await unwrap(api.llm.testConnection({ method }))
                return 'Kết nối được.'
              }).finally(() => setTesting(false))
            }}
          >
            Kiểm tra kết nối
          </button>
        </div>
      </section>

      <section aria-labelledby="key-heading">
        <h2 id="key-heading">Anthropic API key</h2>
        <p>
          {!settings.hasApiKey
            ? 'Chưa có API key.'
            : settings.apiKeyHint
              ? `Đã lưu key kết thúc bằng …${settings.apiKeyHint}.`
              : 'Không đọc được key đã lưu. Hãy nhập lại.'}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void act(async () => {
              await unwrap(api.llm.setApiKey({ apiKey }))
              setApiKey('')
              return 'Đã lưu API key.'
            })
          }}
        >
          <label>
            API key
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              required
              minLength={8}
              maxLength={500}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </label>
          <div className="actions">
            <button type="submit" className="button primary">
              Lưu key
            </button>
            <button
              type="button"
              className="button"
              disabled={!settings.hasApiKey}
              onClick={() =>
                void act(async () => {
                  await unwrap(api.llm.clearApiKey())
                  return 'Đã xóa API key.'
                })
              }
            >
              Xóa key
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="summary-heading">
        <h2 id="summary-heading">Tóm tắt</h2>
        <label>
          Model
          <select
            value={settings['llm.model']}
            onChange={(event) => save({ 'llm.model': event.target.value as Settings['llm.model'] })}
          >
            {MODEL_IDS.map((id) => (
              <option key={id} value={id}>
                {MODELS[id].displayName}
              </option>
            ))}
          </select>
        </label>
        {model.retentionNotice && <p className="warning-text">{model.retentionNotice}</p>}
        <label>
          Effort
          <select
            value={settings['llm.effort']}
            onChange={(event) =>
              save({ 'llm.effort': event.target.value as Settings['llm.effort'] })
            }
          >
            {EFFORTS.map((effort) => (
              <option key={effort} value={effort}>
                {effort}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ngôn ngữ tin ngắn
          <input
            type="text"
            list="languages"
            required
            maxLength={50}
            defaultValue={settings['summary.language']}
            onBlur={(event) => saveOnBlur(event, 'summary.language')}
          />
          <datalist id="languages">
            <option value="Tiếng Việt" />
            <option value="English" />
          </datalist>
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={settings['summary.auto']}
            onChange={(event) => save({ 'summary.auto': event.target.checked })}
          />
          Tự động tóm tắt bài mới sau khi crawl
        </label>
        <label>
          Số bài tối đa mỗi lần crawl
          <input
            type="number"
            required
            min={1}
            max={200}
            defaultValue={settings['summary.maxPerCrawl']}
            onBlur={(event) => saveOnBlur(event, 'summary.maxPerCrawl')}
          />
        </label>
      </section>

      <section aria-labelledby="schedule-heading">
        <h2 id="schedule-heading">Crawl tự động</h2>
        <p className="muted">
          {settings.scheduleAvailable
            ? 'Khi bật, SignalDesk chạy nền theo lịch kể cả khi đã thoát, và tóm tắt bài mới nếu tự động tóm tắt đang bật. Bỏ chọn để gỡ lịch.'
            : 'Crawl tự động chỉ khả dụng trên Windows.'}
        </p>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={settings['schedule.enabled']}
            disabled={!settings.scheduleAvailable}
            onChange={(event) => save({ 'schedule.enabled': event.target.checked })}
          />
          Bật crawl tự động
        </label>
        <label>
          Chu kỳ (phút, từ 15 đến 1440)
          <input
            type="number"
            required
            min={15}
            max={1440}
            disabled={!settings.scheduleAvailable}
            defaultValue={settings['schedule.intervalMinutes']}
            onBlur={(event) => saveOnBlur(event, 'schedule.intervalMinutes')}
          />
        </label>
      </section>
    </main>
  )
}
