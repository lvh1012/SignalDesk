import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LlmError } from '../../src/main/core/errors'
import type { LlmErrorCode } from '../../src/shared/llm'
import { createSummaryCore, fakeLlm, reply } from '../fixtures/summary'

const MINUTE = 60_000

let dir: string
let file: string
let cores: ReturnType<typeof createSummaryCore>[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'signaldesk-queue-'))
  file = join(dir, 'app.db')
})

afterEach(() => {
  vi.useRealTimers()
  for (const core of cores.splice(0)) {
    core.queue.cancel()
    if (core.db.isOpen) core.db.close()
  }
  rmSync(dir, { recursive: true, force: true })
})

function open(llm = fakeLlm()) {
  const core = createSummaryCore(file, llm)
  cores.push(core)
  return { ...core, llm }
}

const failing = (code: LlmErrorCode, retryAfterMs?: number) =>
  Promise.reject(new LlmError(code, code, { retryAfterMs }))

describe('tự động tóm tắt sau crawl', () => {
  it('chỉ tóm tắt các bài mới nhất tới giới hạn', async () => {
    const core = open()
    core.settings.update({ 'summary.maxPerCrawl': 2 })
    const ids = core.addArticles(5)
    core.queue.afterCrawl(core.runs.start('manual', Date.now()), 'manual', ids)
    await core.queue.idle()

    expect(core.statuses(ids)).toEqual([
      'pending',
      'pending',
      'pending',
      'summarized',
      'summarized',
    ])
    expect(core.queue.countPending()).toBe(3)
  })

  it('không làm gì khi đã tắt tự động', async () => {
    const core = open()
    core.settings.update({ 'summary.auto': false })
    core.queue.afterCrawl(core.runs.start('manual', Date.now()), 'manual', core.addArticles(2))
    await core.queue.idle()
    expect(core.llm.generate).not.toHaveBeenCalled()
  })

  it('bỏ qua bài đã tóm tắt', async () => {
    const core = open()
    const ids = core.addArticles(1)
    core.queue.run(ids[0]!)
    await core.queue.idle()
    core.queue.afterCrawl(core.runs.start('manual', Date.now()), 'manual', ids)
    await core.queue.idle()
    expect(core.llm.generate).toHaveBeenCalledOnce()
  })

  it('chưa cấu hình LLM thì ghi lý do vào lần crawl và giữ bài', async () => {
    const core = open()
    core.active.llm = null
    const ids = core.addArticles(1)
    core.queue.afterCrawl(core.runs.start('manual', Date.now()), 'manual', ids)

    expect(core.runs.recent(1)[0]!.summaryStopReason).toBe('not_configured')
    expect(core.onStopped).toHaveBeenCalledWith('not_configured')
    expect(core.statuses(ids)).toEqual(['pending'])
    expect(() => core.queue.run(ids[0]!)).toThrow(
      expect.objectContaining({ code: 'LLM_NOT_CONFIGURED' }),
    )
    expect(() => core.queue.runAllPending(1)).toThrow(
      expect.objectContaining({ code: 'LLM_NOT_CONFIGURED' }),
    )
  })
})

describe('tin ngắn', () => {
  it('lưu trường theo template, model, effort, ngôn ngữ và loại nội dung', async () => {
    const core = open()
    core.settings.update({ 'llm.effort': 'low', 'summary.language': 'English' })
    const [id] = core.addArticles(1)
    core.queue.run(id!)
    await core.queue.idle()

    expect(core.articles.get(id!)!.brief).toMatchObject({
      language: 'English',
      method: 'fake',
      model: 'claude-haiku-5-5',
      effort: 'low',
      contentKind: 'feed',
      truncated: false,
    })
    expect(core.articles.get(id!)!.brief!.fields.map((field) => field.label)).toContain('Tóm tắt')
    expect(core.llm.generate.mock.calls[0]![0]).toMatchObject({
      model: 'claude-haiku-5-5',
      effort: 'low',
    })
    expect(core.content.fetch).toHaveBeenCalledOnce()
  })

  it('nội dung dưới 200 ký tự thành insufficient mà không gọi LLM', async () => {
    const core = open()
    const [id] = core.addArticles(1, 'Ngắn.')
    core.queue.run(id!)
    await core.queue.idle()
    expect(core.statuses([id!])).toEqual(['insufficient'])
    expect(core.llm.generate).not.toHaveBeenCalled()
  })

  it.each([
    ['invalid_output', 2],
    ['refused', 1],
  ] as const)('%s: bài lỗi sau %i lần gọi, hàng đợi chạy tiếp', async (code, calls) => {
    const core = open()
    const ids = core.addArticles(2)
    for (let i = 0; i < calls; i++) core.llm.generate.mockImplementationOnce(() => failing(code))
    core.queue.run(ids[0]!)
    core.queue.run(ids[1]!)
    await core.queue.idle()

    expect(core.statuses(ids)).toEqual(['failed', 'summarized'])
    expect(core.articles.get(ids[0]!)!.statusReason).toBe(code)
    expect(core.llm.generate).toHaveBeenCalledTimes(calls + 1)
  })

  it('đầu ra sai template được thử lại một lần', async () => {
    const core = open()
    core.llm.generate.mockImplementationOnce(async () => ({ output: {}, model: 'x' }))
    const [id] = core.addArticles(1)
    core.queue.run(id!)
    await core.queue.idle()
    expect(core.statuses([id!])).toEqual(['summarized'])
    expect(core.llm.generate).toHaveBeenCalledTimes(2)
  })

  it('tạo lại thất bại vẫn giữ tin cũ', async () => {
    const core = open()
    const [id] = core.addArticles(1)
    core.queue.run(id!)
    await core.queue.idle()
    const brief = core.articles.get(id!)!.brief

    core.llm.generate.mockImplementation(() => failing('refused'))
    core.queue.run(id!)
    await core.queue.idle()

    expect(core.articles.get(id!)).toMatchObject({
      status: 'summarized',
      statusReason: 'refused',
      brief,
    })
    expect(core.queue.countPending()).toBe(0)
  })

  it('lấy lại toàn văn thất bại giữ tin cũ, thành công thì tạo lại', async () => {
    const core = open()
    const [id] = core.addArticles(1)
    core.queue.run(id!)
    await core.queue.idle()

    core.queue.refetch(id!)
    await core.queue.idle()
    expect(core.llm.generate).toHaveBeenCalledOnce()
    expect(core.statuses([id!])).toEqual(['summarized'])

    core.content.fetch.mockResolvedValueOnce(true)
    core.queue.refetch(id!)
    await core.queue.idle()
    expect(core.llm.generate).toHaveBeenCalledTimes(2)
  })
})

describe('lỗi LLM và hàng đợi', () => {
  it.each([
    'auth',
    'billing',
    'model_unavailable',
    'not_installed',
    'not_logged_in',
    'unsupported_version',
  ] as const)('%s dừng ngay và trả bài về trạng thái cũ', async (code) => {
    const core = open()
    core.llm.generate.mockImplementation(() => failing(code))
    const ids = core.addArticles(3)
    const runId = core.runs.start('manual', Date.now())
    core.queue.afterCrawl(runId, 'manual', ids)
    await core.queue.idle()

    expect(core.statuses(ids)).toEqual(['pending', 'pending', 'pending'])
    expect(core.llm.generate).toHaveBeenCalledOnce()
    expect(core.onStopped).toHaveBeenCalledExactlyOnceWith(code)
    expect(core.queue.status()).toEqual({ current: null, stopReason: code })
    expect(core.runs.recent(1)[0]!.summaryStopReason).toBe(code)
  })

  it('chờ retryAfterMs rồi chạy tiếp', async () => {
    vi.useFakeTimers()
    const core = open()
    core.llm.generate.mockImplementationOnce(() => failing('rate_limited', 30_000))
    const [id] = core.addArticles(1)
    core.queue.run(id!)
    await vi.advanceTimersByTimeAsync(0)

    expect(core.statuses([id!])).toEqual(['pending'])
    expect(core.queue.status().current).toEqual({ done: 0, total: 1, retryAt: Date.now() + 30_000 })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(core.statuses([id!])).toEqual(['summarized'])
  })

  it('chờ 1, 2 rồi 4 phút, quá 10 phút thì dừng', async () => {
    vi.useFakeTimers()
    const core = open()
    core.llm.generate.mockImplementation(() => failing('unavailable'))
    const [id] = core.addArticles(1)
    core.queue.run(id!)
    await vi.advanceTimersByTimeAsync(0)
    for (const [minutes, calls] of [
      [1, 2],
      [2, 3],
      [4, 4],
    ] as const) {
      await vi.advanceTimersByTimeAsync(minutes * MINUTE)
      expect(core.llm.generate).toHaveBeenCalledTimes(calls)
    }
    expect(core.onStopped).toHaveBeenCalledExactlyOnceWith('unavailable')
    expect(core.statuses([id!])).toEqual(['pending'])
  })

  it('retryAfterMs dài hơn phần còn lại thì dừng ngay; bài thành công đặt lại bộ đếm', async () => {
    vi.useFakeTimers()
    const core = open()
    core.llm.generate
      .mockImplementationOnce(() => failing('rate_limited', 8 * MINUTE))
      .mockImplementationOnce(async () => reply())
      .mockImplementationOnce(() => failing('rate_limited', 8 * MINUTE))
      .mockImplementationOnce(() => failing('rate_limited', 3 * MINUTE))
    const ids = core.addArticles(2)
    core.queue.run(ids[0]!)
    core.queue.run(ids[1]!)
    await vi.advanceTimersByTimeAsync(8 * MINUTE)
    await vi.advanceTimersByTimeAsync(8 * MINUTE)

    expect(core.onStopped).toHaveBeenCalledExactlyOnceWith('rate_limited')
    expect(core.statuses(ids)).toEqual(['summarized', 'pending'])
  })
})

describe('tóm tắt tất cả, hủy và khởi động lại', () => {
  it('chạy không quá số đã xác nhận, mới nhất trước', async () => {
    const core = open()
    const ids = core.addArticles(3)
    expect(core.queue.runAllPending(2)).toBe(2)
    await core.queue.idle()
    expect(core.statuses(ids)).toEqual(['pending', 'summarized', 'summarized'])

    // Bài đã nằm trong hàng đợi không được thêm lần nữa.
    expect(core.queue.runAllPending(5)).toBe(1)
    expect(core.queue.runAllPending(5)).toBe(0)
    await core.queue.idle()
    expect(core.llm.generate).toHaveBeenCalledTimes(3)
  })

  it('hủy trả bài dở dang về trạng thái cũ ngay', async () => {
    const core = open()
    core.llm.generate.mockImplementation(
      (_request, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
    )
    const ids = core.addArticles(2)
    core.queue.runAllPending(2)
    await vi.waitFor(() => expect(core.llm.generate).toHaveBeenCalled())
    core.queue.cancel()

    expect(core.statuses(ids)).toEqual(['pending', 'pending'])
    expect(core.queue.status()).toEqual({ current: null, stopReason: null })
    await core.queue.idle()
  })

  it('bài bị ngắt được khôi phục; dữ liệu và cài đặt còn nguyên', async () => {
    const first = open()
    first.settings.update({ 'llm.model': 'claude-opus-5-6', 'summary.language': 'English' })
    const [done, interrupted] = first.addArticles(2)
    first.queue.run(done!)
    await first.queue.idle()
    first.articles.setStatus(done!, 'summarizing', null)
    first.articles.setStatus(interrupted!, 'summarizing', null)
    first.db.close()

    const second = open()
    second.articles.recoverInterrupted()
    expect(second.statuses([done!, interrupted!])).toEqual(['summarized', 'pending'])
    expect(second.articles.get(done!)!.brief).not.toBeNull()
    expect(second.settings.get()).toMatchObject({
      'llm.model': 'claude-opus-5-6',
      'summary.language': 'English',
    })
  })
})
