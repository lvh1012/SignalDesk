import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SchedulerError } from '../../src/main/core/errors'
import { ConnectorRegistry } from '../../src/main/core/registry'
import { createScheduleService } from '../../src/main/core/settings/schedule-service'
import { registerHandlers, type SenderEvent } from '../../src/main/ipc/router'
import { createUs2Handlers } from '../../src/main/ipc/us2-handlers'
import { createSecretStore } from '../../src/main/security/secret-store'
import { events, us2Channels } from '../../src/shared/ipc'
import type { Result } from '../../src/shared/result'
import { fakeScheduler } from '../fixtures/scheduler'
import { createSummaryCore, fakeLlm } from '../fixtures/summary'

type Listener = (event: SenderEvent, ...args: unknown[]) => Promise<Result<unknown>>
type Channel = keyof typeof us2Channels

const APP: SenderEvent = { senderFrame: { origin: 'app://bundle' } }
const KEY = 'sk-ant-test-secret-abcd'

// Mã hóa giả: đủ để thấy giá trị lưu xuống không phải văn bản gốc.
const crypto = {
  encryptStringAsync: async (text: string) => Buffer.from(Buffer.from(text).map((byte) => byte ^ 0x5a)),
  decryptStringAsync: async (data: Buffer) => ({
    result: Buffer.from(data.map((byte) => byte ^ 0x5a)).toString(),
    shouldReEncrypt: false,
  }),
}

let dir: string
let core: ReturnType<typeof createSummaryCore>
let secrets: ReturnType<typeof createSecretStore>
let scheduler: ReturnType<typeof fakeScheduler>
let articleId: number
const listeners = new Map<string, Listener>()
const responses: string[] = []

const keyed = fakeLlm({ id: 'keyed', usesApiKey: true })
const keyless = fakeLlm({ id: 'keyless', usesApiKey: false })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'signaldesk-us2-'))
  core = createSummaryCore(join(dir, 'app.db'), keyless)
  secrets = createSecretStore(core.db, crypto)
  const registry = new ConnectorRegistry()
  registry.register(keyed)
  registry.register(keyless)
  articleId = core.addArticles(3)[0]!
  responses.length = 0
  scheduler = fakeScheduler()
  const schedule = createScheduleService({ settings: core.settings, scheduler, appPath: 'x' })
  registerHandlers(
    { handle: (channel, listener) => void listeners.set(channel, listener) },
    us2Channels,
    createUs2Handlers({ ...core, schedule, secrets, registry }),
    { allowedOrigin: 'app://bundle', logger: core.logger },
  )
})

afterEach(() => {
  core.queue.cancel()
  core.db.close()
  rmSync(dir, { recursive: true, force: true })
})

async function invoke(channel: Channel, input?: unknown, event = APP) {
  const result = await listeners.get(channel)!(event, input)
  responses.push(JSON.stringify(result))
  return result
}

async function data<T = Record<string, unknown>>(channel: Channel, input?: unknown): Promise<T> {
  const result = await invoke(channel, input)
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.data as T
}

const snapshot = () =>
  JSON.stringify(
    ['articles', 'briefs', 'settings', 'secrets'].map((table) =>
      core.db.prepare(`SELECT * FROM ${table}`).all(),
    ),
  )

const error = (code: string) => ({ ok: false, error: { code } })

const VALID: Record<Channel, unknown> = {
  'summaries.status': undefined,
  'summaries.run': { articleId: 1 },
  'summaries.countPending': undefined,
  'summaries.runAllPending': { confirmedCount: 1 },
  'summaries.cancel': undefined,
  'settings.get': undefined,
  'settings.update': { 'summary.auto': false },
  'llm.setApiKey': { apiKey: KEY },
  'llm.clearApiKey': undefined,
  'llm.listMethods': undefined,
  'llm.testConnection': { method: 'keyless' },
  'articles.refetch': { id: 1 },
  'articles.verifyInApp': { id: 1 },
}

const WRONG_TYPE: [Channel, unknown][] = [
  ['summaries.status', {}],
  ['summaries.run', { articleId: 0 }],
  ['summaries.run', { id: 1 }],
  ['summaries.countPending', 1],
  ['summaries.runAllPending', { confirmedCount: 0 }],
  ['summaries.runAllPending', { confirmedCount: 1.5 }],
  ['summaries.cancel', {}],
  ['settings.get', {}],
  ['settings.update', { 'llm.model': 'gpt-5' }],
  ['settings.update', { 'llm.effort': 'cao' }],
  ['settings.update', { 'summary.maxPerCrawl': 201 }],
  ['settings.update', { 'summary.language': '  ' }],
  ['settings.update', { 'schedule.intervalMinutes': 14 }],
  ['settings.update', { 'llm.method': 'khong-co' }],
  ['llm.setApiKey', { apiKey: '   ' }],
  ['llm.setApiKey', { apiKey: 12345678 }],
  ['llm.clearApiKey', {}],
  ['llm.listMethods', {}],
  ['llm.testConnection', { method: 'khong-co' }],
  ['articles.refetch', { id: '1' }],
  ['articles.verifyInApp', { id: -1 }],
]

describe('contract: channel của US2', () => {
  it('định nghĩa đúng các channel và sự kiện của contracts/ipc.md', () => {
    expect([...listeners.keys()].sort()).toEqual(Object.keys(VALID).sort())
    expect(Object.keys(events)).toEqual([
      'onCrawlProgress',
      'onArticlesChanged',
      'onSummaryProgress',
      'onSummaryStopped',
    ])
  })

  it.each(WRONG_TYPE)('%s từ chối %j và không đổi database', async (channel, input) => {
    const before = snapshot()
    await expect(invoke(channel, input)).resolves.toMatchObject(error('INVALID_INPUT'))
    expect(snapshot()).toBe(before)
  })

  it.each(Object.entries(VALID).filter(([, input]) => input !== undefined))(
    '%s từ chối trường thừa và không đổi database',
    async (channel, input) => {
      const before = snapshot()
      await expect(
        invoke(channel as Channel, { ...(input as object), thua: 1 }),
      ).resolves.toMatchObject(error('INVALID_INPUT'))
      expect(snapshot()).toBe(before)
    },
  )

  it.each(Object.entries(VALID))('%s từ chối sender ngoài app://', async (channel, input) => {
    const before = snapshot()
    await expect(
      invoke(channel as Channel, input, { senderFrame: { origin: 'https://example.com' } }),
    ).resolves.toMatchObject(error('INVALID_INPUT'))
    expect(snapshot()).toBe(before)
  })

  it('settings.get trả mặc định và không có key', async () => {
    await expect(data('settings.get')).resolves.toEqual({
      'llm.method': null,
      'llm.model': 'claude-haiku-5-5',
      'llm.effort': 'high',
      'summary.auto': true,
      'summary.maxPerCrawl': 20,
      'summary.language': 'Tiếng Việt',
      'schedule.enabled': false,
      'schedule.intervalMinutes': 60,
      hasApiKey: false,
      apiKeyHint: null,
      scheduleAvailable: true,
    })
  })

  it('settings.update bật lịch qua dịch vụ lịch', async () => {
    await expect(data('settings.update', { 'schedule.enabled': true })).resolves.toMatchObject({
      'schedule.enabled': true,
    })
    expect(scheduler.enable).toHaveBeenCalledWith(60)
  })

  it('lịch không tạo được thì trả SCHEDULER_FAILED và không lưu gì', async () => {
    scheduler.enable.mockRejectedValue(new SchedulerError('Access is denied'))
    const before = snapshot()
    await expect(
      invoke('settings.update', { 'schedule.enabled': true, 'summary.auto': false }),
    ).resolves.toMatchObject(error('SCHEDULER_FAILED'))
    expect(snapshot()).toBe(before)
    expect(core.logger.error).toHaveBeenCalled()
    expect(responses.join()).not.toContain('Access is denied')
  })

  it('lưu key đầu tiên tự chọn phương thức; key không xuất hiện trong phản hồi nào', async () => {
    await expect(data('llm.setApiKey', { apiKey: ` ${KEY} ` })).resolves.toEqual({ hint: 'abcd' })
    await expect(data('settings.get')).resolves.toMatchObject({
      'llm.method': 'keyed',
      hasApiKey: true,
      apiKeyHint: 'abcd',
    })
    await data('settings.update', { 'summary.auto': false })
    await data('llm.testConnection', { method: 'keyed' })
    await invoke('llm.setApiKey', { apiKey: KEY, thua: 1 })

    expect(responses.join()).not.toContain('secret')
    expect(JSON.stringify(core.logger.error.mock.calls)).not.toContain('secret')
    const stored = core.db.prepare('SELECT ciphertext FROM secrets').get()!['ciphertext']
    expect(Buffer.from(stored as Uint8Array).toString()).not.toContain('secret')
  })

  it('xóa key đưa phương thức cần key về null, không chạm phương thức khác', async () => {
    await data('llm.setApiKey', { apiKey: KEY })
    await data('llm.clearApiKey')
    await expect(data('settings.get')).resolves.toMatchObject({
      'llm.method': null,
      hasApiKey: false,
    })

    await data('settings.update', { 'llm.method': 'keyless' })
    await data('llm.setApiKey', { apiKey: KEY })
    await data('llm.clearApiKey')
    await expect(data('settings.get')).resolves.toMatchObject({ 'llm.method': 'keyless' })
  })

  it('llm.listMethods lấy từ registry', async () => {
    await expect(data('llm.listMethods')).resolves.toEqual([
      { id: 'keyed', displayName: 'LLM giả', usesApiKey: true },
      { id: 'keyless', displayName: 'LLM giả', usesApiKey: false },
    ])
  })

  it('testConnection với phương thức cần key mà chưa có key', async () => {
    await expect(invoke('llm.testConnection', { method: 'keyed' })).resolves.toMatchObject(
      error('LLM_NOT_CONFIGURED'),
    )
    expect(keyed.checkReady).not.toHaveBeenCalled()
  })

  it('runAllPending không vượt confirmedCount', async () => {
    await expect(data('summaries.countPending')).resolves.toEqual({ count: 3 })
    await expect(data('summaries.runAllPending', { confirmedCount: 2 })).resolves.toEqual({
      queued: 2,
    })
    await core.queue.idle()
    await expect(data('summaries.countPending')).resolves.toEqual({ count: 1 })
  })

  it('summaries.run tóm tắt một bài; bài không tồn tại trả NOT_FOUND', async () => {
    await expect(data('summaries.run', { articleId })).resolves.toBeNull()
    await core.queue.idle()
    expect(core.articles.get(articleId)!.status).toBe('summarized')
    await expect(invoke('summaries.run', { articleId: 99 })).resolves.toMatchObject(
      error('NOT_FOUND'),
    )
  })

  it('verifyInApp mở trang rồi lấy lại toàn văn', async () => {
    await expect(data('articles.verifyInApp', { id: articleId })).resolves.toBeNull()
    expect(core.content.verify).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(core.content.fetch).toHaveBeenCalledOnce())
    await expect(invoke('articles.refetch', { id: 99 })).resolves.toMatchObject(error('NOT_FOUND'))
  })
})
