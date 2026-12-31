import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrate'
import { migrations } from '../../src/main/db/migrations'
import { createSettingsRepo } from '../../src/main/db/settings-repo'
import { registerHandlers, type SenderEvent } from '../../src/main/ipc/router'
import { createUs4Handlers } from '../../src/main/ipc/us4-handlers'
import { us4Channels } from '../../src/shared/ipc'
import type { Result } from '../../src/shared/result'
import { DEFAULT_TEMPLATE, type Template, type TemplateField } from '../../src/shared/template'

type Listener = (event: SenderEvent, ...args: unknown[]) => Promise<Result<unknown>>
type Channel = keyof typeof us4Channels

const APP: SenderEvent = { senderFrame: { origin: 'app://bundle' } }

const field = (overrides: Partial<TemplateField> = {}): TemplateField => ({
  id: 'market',
  label: 'Tác động tới thị trường',
  instruction: '1–2 câu về tác động.',
  kind: 'paragraph',
  required: true,
  ...overrides,
})
const custom: Template = { instructions: 'Ngắn gọn.', fields: [field()] }

let dir: string
let db: ReturnType<typeof openDatabase>
const listeners = new Map<string, Listener>()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'signaldesk-us4-'))
  db = openDatabase(join(dir, 'app.db'))
  migrate(db, migrations)
  registerHandlers(
    { handle: (channel, listener) => void listeners.set(channel, listener) },
    us4Channels,
    createUs4Handlers(createSettingsRepo(db)),
    { allowedOrigin: 'app://bundle', logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
  )
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const invoke = (channel: Channel, input?: unknown, event = APP) =>
  listeners.get(channel)!(event, input)

async function data(channel: Channel, input?: unknown): Promise<Template> {
  const result = await invoke(channel, input)
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.data as Template
}

const snapshot = () => JSON.stringify(db.prepare('SELECT * FROM settings').all())
const INVALID = { ok: false, error: { code: 'INVALID_INPUT' } }

const BAD_TEMPLATES: [string, unknown][] = [
  ['không có input', undefined],
  ['template rỗng', { instructions: '', fields: [] }],
  [
    'trùng nhãn khác hoa thường',
    { ...custom, fields: [field(), field({ id: 'b', label: ' TÁC ĐỘNG TỚI THỊ TRƯỜNG ' })] },
  ],
  [
    'trùng nhãn khác dạng Unicode',
    { ...custom, fields: [field(), field({ id: 'b', label: field().label.normalize('NFD') })] },
  ],
  ['trùng id', { ...custom, fields: [field(), field({ label: 'Khác' })] }],
  ['không có trường bắt buộc', { ...custom, fields: [field({ required: false })] }],
  ['nhãn trống', { ...custom, fields: [field({ label: '   ' })] }],
  ['dạng nội dung lạ', { ...custom, fields: [{ ...field(), kind: 'table' }] }],
  ['thừa trường', { ...custom, thua: 1 }],
  ['thừa trường trong field', { ...custom, fields: [{ ...field(), thua: 1 }] }],
  [
    'quá 20 trường',
    { ...custom, fields: Array.from({ length: 21 }, (_, n) => field({ id: `${n}`, label: `${n}` })) },
  ],
]

describe('contract: channel của US4', () => {
  it('định nghĩa đúng các channel của contracts/ipc.md', () => {
    expect([...listeners.keys()].sort()).toEqual(['template.get', 'template.reset', 'template.save'])
  })

  it('get trả template mặc định khi chưa lưu gì', async () => {
    await expect(data('template.get')).resolves.toEqual(DEFAULT_TEMPLATE)
  })

  it('save giữ thứ tự và id, get đọc lại đúng', async () => {
    const template: Template = {
      instructions: '',
      fields: [field(), ...DEFAULT_TEMPLATE.fields.toReversed()],
    }
    await expect(data('template.save', template)).resolves.toEqual(template)
    await expect(data('template.get')).resolves.toEqual(template)
  })

  it('reset khôi phục mặc định', async () => {
    await data('template.save', custom)
    await expect(data('template.reset')).resolves.toEqual(DEFAULT_TEMPLATE)
    await expect(data('template.get')).resolves.toEqual(DEFAULT_TEMPLATE)
  })

  it.each(BAD_TEMPLATES)('save từ chối %s và không đổi database', async (_name, input) => {
    await data('template.save', custom)
    const before = snapshot()
    await expect(invoke('template.save', input)).resolves.toMatchObject(INVALID)
    expect(snapshot()).toBe(before)
  })

  it.each(['template.get', 'template.reset'] as const)('%s từ chối input thừa', async (channel) => {
    await data('template.save', custom)
    const before = snapshot()
    await expect(invoke(channel, {})).resolves.toMatchObject(INVALID)
    expect(snapshot()).toBe(before)
  })

  it.each([
    ['template.get', undefined],
    ['template.save', DEFAULT_TEMPLATE],
    ['template.reset', undefined],
  ] as const)('%s từ chối sender ngoài app://', async (channel, input) => {
    await data('template.save', custom)
    const before = snapshot()
    await expect(
      invoke(channel, input, { senderFrame: { origin: 'https://example.com' } }),
    ).resolves.toMatchObject(INVALID)
    expect(snapshot()).toBe(before)
  })
})
