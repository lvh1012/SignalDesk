// Màn hình Template: hướng dẫn chung và các trường của tin ngắn (FR-031, FR-032, FR-035).

import { useEffect, useRef, useState } from 'react'
import { templateSchema, type Template, type TemplateField } from '../../../shared/template'
import { api, errorMessage, unwrap } from '../../lib/api'

const MAX_FIELDS = 20

/** Khóa là `<id trường>.<tên ô>`, `instructions` hoặc `fields`, nên lỗi đi theo trường khi đổi thứ tự. */
type Errors = Record<string, string>

function toErrors(template: Template, issues: { path: PropertyKey[]; message: string }[]): Errors {
  const errors: Errors = {}
  for (const { path, message } of issues) {
    const [root, index, name] = path
    const key =
      typeof index === 'number'
        ? `${template.fields[index]!.id}.${String(name)}`
        : String(root ?? 'fields')
    errors[key] ??= message
  }
  return errors
}

export function TemplatePage() {
  const [template, setTemplate] = useState<Template | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  /** Trường vừa thêm, để đưa focus vào ô tên. */
  const [addedId, setAddedId] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const resetButton = useRef<HTMLButtonElement>(null)

  const report = (cause: unknown) => setError(errorMessage(cause))

  useEffect(() => {
    unwrap(api.template.get()).then(setTemplate, report)
  }, [])

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [errors])

  if (!template) {
    return (
      <main className="settings">
        <h1>Template</h1>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
      </main>
    )
  }

  const { fields, instructions } = template
  const full = fields.length >= MAX_FIELDS

  function edit(next: Partial<Template>) {
    setTemplate({ ...template!, ...next })
    setNotice(null)
  }

  const editField = (id: string, patch: Partial<TemplateField>) =>
    edit({ fields: fields.map((field) => (field.id === id ? { ...field, ...patch } : field)) })

  function move(from: number, to: number) {
    if (!fields[to]) return
    const next = [...fields]
    ;[next[from], next[to]] = [next[to]!, next[from]!]
    edit({ fields: next })
  }

  function add() {
    if (full) return
    const id = crypto.randomUUID()
    setAddedId(id)
    edit({
      fields: [...fields, { id, label: '', instruction: '', kind: 'paragraph', required: false }],
    })
  }

  function remove(id: string) {
    edit({ fields: fields.filter((field) => field.id !== id) })
    addButton.current?.focus()
  }

  async function save() {
    setError(null)
    setNotice(null)
    const parsed = templateSchema.safeParse(template)
    setErrors(parsed.success ? {} : toErrors(template!, parsed.error.issues))
    if (!parsed.success) return
    try {
      setTemplate(await unwrap(api.template.save(parsed.data)))
      setNotice('Đã lưu. Template áp dụng cho tin ngắn tạo từ bây giờ.')
    } catch (cause) {
      report(cause)
    }
  }

  function closeConfirm() {
    setConfirming(false)
    resetButton.current?.focus()
  }

  async function reset() {
    closeConfirm()
    setError(null)
    setNotice(null)
    try {
      setTemplate(await unwrap(api.template.reset()))
      setErrors({})
      setNotice('Đã khôi phục template mặc định.')
    } catch (cause) {
      report(cause)
    }
  }

  const invalid = (key: string) =>
    errors[key] ? { 'aria-invalid': true, 'aria-describedby': `${key}-error` } : {}
  const fieldError = (key: string) =>
    errors[key] && (
      <p id={`${key}-error`} className="error-text">
        {errors[key]}
      </p>
    )

  return (
    <main className="settings template">
      <h1>Template</h1>
      <p className="muted">
        Tin ngắn đã tạo giữ nguyên. Muốn áp dụng template mới cho một tin cũ, bấm “Tạo lại” ở màn
        hình Tin.
      </p>
      <form
        ref={form}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <label>
          Hướng dẫn chung
          <textarea
            rows={3}
            maxLength={4000}
            value={instructions}
            {...invalid('instructions')}
            onChange={(event) => edit({ instructions: event.target.value })}
          />
        </label>
        {fieldError('instructions')}

        {fields.map((field, index) => {
          const name = field.label.trim() || `trường ${index + 1}`
          return (
            <fieldset key={field.id}>
              <legend>Trường {index + 1}</legend>
              <label>
                Tên trường
                <input
                  type="text"
                  maxLength={80}
                  autoFocus={field.id === addedId}
                  value={field.label}
                  {...invalid(`${field.id}.label`)}
                  onChange={(event) => editField(field.id, { label: event.target.value })}
                />
              </label>
              {fieldError(`${field.id}.label`)}
              <label>
                Hướng dẫn cho LLM
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={field.instruction}
                  {...invalid(`${field.id}.instruction`)}
                  onChange={(event) => editField(field.id, { instruction: event.target.value })}
                />
              </label>
              {fieldError(`${field.id}.instruction`)}
              <label>
                Dạng nội dung
                <select
                  value={field.kind}
                  onChange={(event) =>
                    editField(field.id, { kind: event.target.value as TemplateField['kind'] })
                  }
                >
                  <option value="paragraph">Đoạn văn</option>
                  <option value="list">Danh sách</option>
                </select>
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={field.required}
                  onChange={(event) => editField(field.id, { required: event.target.checked })}
                />
                Bắt buộc
              </label>
              {/* `aria-disabled` thay cho `disabled` để nút không mất focus khi trường tới đầu hay cuối. */}
              <div className="actions">
                <button
                  type="button"
                  className="button"
                  aria-label={`Chuyển ${name} lên`}
                  aria-disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  Lên
                </button>
                <button
                  type="button"
                  className="button"
                  aria-label={`Chuyển ${name} xuống`}
                  aria-disabled={index === fields.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  Xuống
                </button>
                <button
                  type="button"
                  className="button"
                  aria-label={`Xóa ${name}`}
                  onClick={() => remove(field.id)}
                >
                  Xóa
                </button>
              </div>
            </fieldset>
          )
        })}

        <div className="actions">
          <button
            ref={addButton}
            type="button"
            className="button"
            aria-disabled={full}
            onClick={add}
          >
            Thêm trường
          </button>
          {full && <span className="muted">Đã đủ {MAX_FIELDS} trường.</span>}
        </div>

        {Object.keys(errors).length > 0 && (
          <p className="error-text" role="alert">
            {errors['fields'] ?? 'Chưa lưu được. Sửa các ô báo lỗi.'}
          </p>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <p className="muted" role="status">
          {notice}
        </p>
        <div className="actions">
          <button type="submit" className="button primary">
            Lưu template
          </button>
          <button
            ref={resetButton}
            type="button"
            className="button"
            onClick={() => setConfirming(true)}
          >
            Khôi phục mặc định
          </button>
        </div>
        {confirming && (
          <div
            className="confirm"
            role="alertdialog"
            aria-label="Xác nhận khôi phục template"
            onKeyDown={(event) => event.key === 'Escape' && closeConfirm()}
          >
            <span>Khôi phục template mặc định? Các trường và hướng dẫn hiện tại sẽ bị thay.</span>
            <button type="button" className="button" autoFocus onClick={closeConfirm}>
              Hủy
            </button>
            <button type="button" className="button destructive" onClick={() => void reset()}>
              Khôi phục
            </button>
          </div>
        )}
      </form>
    </main>
  )
}
