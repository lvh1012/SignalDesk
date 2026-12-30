import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import * as z from 'zod'
import { AppError, LlmError, SchedulerError, SourceError } from '../../src/main/core/errors'
import { registerHandlers, type Handlers, type SenderEvent } from '../../src/main/ipc/router'
import type { ChannelApi, ChannelMap } from '../../src/shared/ipc'
import type { Result } from '../../src/shared/result'

const channels = {
  'items.get': {
    input: z.strictObject({ id: z.int().positive() }),
    output: z.strictObject({ id: z.number(), name: z.string() }),
  },
  'items.list': { input: z.undefined(), output: z.array(z.string()) },
} satisfies ChannelMap

type Listener = (event: SenderEvent, ...args: unknown[]) => Promise<Result<unknown>>

const APP: SenderEvent = { senderFrame: { origin: 'app://bundle' } }

function setup(overrides: Partial<Handlers<typeof channels>> = {}) {
  const listeners = new Map<string, Listener>()
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const handlers = {
    'items.get': vi.fn(overrides['items.get'] ?? (({ id }) => ({ id, name: 'a' }))),
    'items.list': vi.fn(overrides['items.list'] ?? (() => ['a'])),
  } satisfies Handlers<typeof channels>

  registerHandlers(
    { handle: (channel, listener) => void listeners.set(channel, listener) },
    channels,
    handlers,
    { allowedOrigin: 'app://bundle', logger },
  )

  const invoke = (channel: string, event: SenderEvent, ...args: unknown[]) => {
    const listener = listeners.get(channel)
    if (!listener) throw new Error(`chưa đăng ký ${channel}`)
    return listener(event, ...args)
  }
  return { invoke, handlers, logger, listeners }
}

const INVALID = { ok: false, error: { code: 'INVALID_INPUT' } }

describe('router IPC', () => {
  it('đăng ký đúng các channel đã định nghĩa', () => {
    expect([...setup().listeners.keys()]).toEqual(['items.get', 'items.list'])
  })

  it('input hợp lệ: gọi handler và trả Result thành công', async () => {
    const { invoke, handlers } = setup()
    await expect(invoke('items.get', APP, { id: 2 })).resolves.toEqual({
      ok: true,
      data: { id: 2, name: 'a' },
    })
    await expect(invoke('items.list', APP, undefined)).resolves.toEqual({ ok: true, data: ['a'] })
    await expect(invoke('items.list', APP)).resolves.toMatchObject({ ok: true })
    expect(handlers['items.get']).toHaveBeenCalledWith({ id: 2 })
  })

  it.each([
    ['sai kiểu', [{ id: '2' }]],
    ['ngoài miền', [{ id: 0 }]],
    ['thừa trường', [{ id: 2, extra: true }]],
    ['thiếu input', []],
    ['không phải object', ['2']],
    ['thừa đối số', [{ id: 2 }, 'x']],
  ])('input %s bị từ chối, handler không chạy', async (_name, args) => {
    const { invoke, handlers } = setup()
    await expect(invoke('items.get', APP, ...args)).resolves.toMatchObject(INVALID)
    expect(handlers['items.get']).not.toHaveBeenCalled()
  })

  it('channel không nhận input từ chối dữ liệu gửi kèm', async () => {
    const { invoke, handlers } = setup()
    await expect(invoke('items.list', APP, { any: 1 })).resolves.toMatchObject(INVALID)
    expect(handlers['items.list']).not.toHaveBeenCalled()
  })

  it.each([
    ['trang ngoài', { senderFrame: { origin: 'https://example.com' } }],
    ['origin mờ', { senderFrame: { origin: 'null' } }],
    ['giả tiền tố', { senderFrame: { origin: 'app://bundle.example.com' } }],
    ['frame đã mất', { senderFrame: null }],
  ])('sender là %s bị từ chối, handler không chạy', async (_name, event) => {
    const { invoke, handlers, logger } = setup()
    await expect(invoke('items.get', event, { id: 2 })).resolves.toMatchObject(INVALID)
    expect(handlers['items.get']).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalled()
  })

  it('thông báo input không hợp lệ không lặp lại dữ liệu gửi lên', async () => {
    const { invoke } = setup()
    const result = await invoke('items.get', APP, { id: 'sk-ant-bi-mat' })
    expect(JSON.stringify(result)).not.toContain('bi-mat')
  })

  it('lỗi nội bộ không lộ chi tiết nhưng được ghi log', async () => {
    const error = new Error('ENOENT: /home/ai-do/secret.db')
    const { invoke, logger } = setup({
      'items.list': () => {
        throw error
      },
    })
    const result = await invoke('items.list', APP)
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } })
    expect(JSON.stringify(result)).not.toContain('ai-do')
    expect(logger.error).toHaveBeenCalledWith(expect.any(String), {
      channel: 'items.list',
      error,
    })
  })

  it('AppError giữ nguyên mã và thông báo, kể cả từ promise bị từ chối', async () => {
    const { invoke } = setup({
      'items.list': async () => {
        throw new AppError('DUPLICATE_SOURCE', 'Nguồn này đã có.')
      },
    })
    await expect(invoke('items.list', APP)).resolves.toEqual({
      ok: false,
      error: { code: 'DUPLICATE_SOURCE', message: 'Nguồn này đã có.' },
    })
  })

  it.each([
    [new LlmError('auth', 'chi tiết'), 'LLM_AUTH'],
    [new LlmError('billing', 'chi tiết'), 'LLM_BILLING'],
    [new LlmError('rate_limited', 'chi tiết'), 'LLM_RATE_LIMITED'],
    [new LlmError('not_logged_in', 'chi tiết'), 'LLM_NOT_LOGGED_IN'],
    [new LlmError('refused', 'chi tiết'), 'INTERNAL'],
    [new SourceError('network', 'chi tiết'), 'NETWORK'],
    [new SourceError('not_a_feed', 'chi tiết'), 'NOT_A_FEED'],
    [new SchedulerError('chi tiết'), 'SCHEDULER_FAILED'],
  ])('%s được đổi thành %s với thông báo cố định', async (error, code) => {
    const { invoke } = setup({
      'items.list': () => {
        throw error
      },
    })
    const result = await invoke('items.list', APP)
    expect(result).toMatchObject({ ok: false, error: { code } })
    expect(JSON.stringify(result)).not.toContain('chi tiết"')
    expect(result.ok ? '' : result.error.message).not.toBe('chi tiết')
  })

  it('suy ra type của API phía Renderer từ định nghĩa channel', () => {
    type Api = ChannelApi<typeof channels>
    expectTypeOf<Parameters<Api['items']['list']>>().toEqualTypeOf<[]>()
    expectTypeOf<Parameters<Api['items']['get']>>().toEqualTypeOf<[input: { id: number }]>()
    expectTypeOf<ReturnType<Api['items']['get']>>().toEqualTypeOf<
      Promise<Result<{ id: number; name: string }>>
    >()
  })
})
