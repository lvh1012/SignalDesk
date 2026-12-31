import { describe, expect, it, vi } from 'vitest'
import { createAnthropicApiLlm } from '../../src/main/connectors/llm-anthropic-api'
import { LlmError } from '../../src/main/core/errors'
import type { LlmRequest } from '../../src/main/core/ports'
import { BRIEF_OUTPUT, sseMessage, type FakeMessage } from '../fixtures/sse'

const KEY = 'sk-ant-test-0000000000000000'

const request: LlmRequest = {
  system: 'Chỉ dẫn',
  content: 'Bài viết',
  schema: { type: 'object', additionalProperties: false, required: [], properties: {} },
  model: 'claude-haiku-5-5',
  effort: 'high',
}

const stream = (message: FakeMessage) =>
  new Response(sseMessage(message), { headers: { 'content-type': 'text/event-stream' } })

const failure = (
  status: number,
  type: string,
  headers: Record<string, string> = {},
  details?: object,
) =>
  new Response(JSON.stringify({ type: 'error', error: { type, message: 'lỗi', details } }), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

function setup(respond: () => Response | Promise<Response>, key: string | null = KEY) {
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => respond())
  const llm = createAnthropicApiLlm({ getApiKey: async () => key, fetch, maxRetries: 0 })
  const sent = () => {
    const [url, init] = fetch.mock.calls[0]!
    return {
      url: String(url),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    }
  }
  const generate = (overrides: Partial<LlmRequest> = {}) =>
    llm.generate({ ...request, ...overrides }, new AbortController().signal)
  return { llm, fetch, sent, generate }
}

describe('connector anthropic-api', () => {
  it('khai báo cho registry', () => {
    expect(setup(() => new Response()).llm).toMatchObject({
      kind: 'llm',
      id: 'anthropic-api',
      usesApiKey: true,
      concurrency: 2,
    })
  })

  it('đọc khối text theo loại và trả model đã trả lời', async () => {
    const { generate, sent } = setup(() => stream({ text: JSON.stringify(BRIEF_OUTPUT) }))

    await expect(generate()).resolves.toEqual({ output: BRIEF_OUTPUT, model: 'claude-haiku-5-5' })

    const { url, headers, body } = sent()
    expect(url.startsWith('https://api.anthropic.com/v1/messages')).toBe(true)
    // API version 2026-10-21 gửi API key dưới dạng Bearer.
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`)
    expect(body).toMatchObject({
      model: 'claude-haiku-5-5',
      max_tokens: 32_000,
      stream: true,
      system: 'Chỉ dẫn',
      messages: [{ role: 'user', content: 'Bài viết' }],
      output_config: { effort: 'high', format: { type: 'json_schema', schema: request.schema } },
    })
    for (const name of ['temperature', 'top_p', 'top_k', 'thinking', 'fallbacks']) {
      expect(body).not.toHaveProperty(name)
    }
  })

  it.each(['claude-sonnet-5-6', 'claude-opus-5-6'] as const)(
    'gửi fallbacks cho %s',
    async (model) => {
      const { generate, sent } = setup(() => stream({ text: '{}', model }))
      await generate({ model })
      expect(sent().body['fallbacks']).toBe('default')
      expect(sent().headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01')
    },
  )

  it.each([
    ['401', () => failure(401, 'authentication_error'), 'auth'],
    ['403', () => failure(403, 'permission_error'), 'auth'],
    ['404', () => failure(404, 'not_found_error'), 'model_unavailable'],
    ['402', () => failure(402, 'billing_error'), 'billing'],
    [
      '429 hết hạn mức chi tiêu',
      () => failure(429, 'rate_limit_error', {}, { error_code: 'enforced_spend_limit_reached' }),
      'billing',
    ],
    ['429', () => failure(429, 'rate_limit_error'), 'rate_limited'],
    ['500', () => failure(500, 'api_error'), 'unavailable'],
    ['529', () => failure(529, 'overloaded_error'), 'unavailable'],
    ['max_tokens', () => stream({ text: '{', stopReason: 'max_tokens' }), 'invalid_output'],
    [
      'schema_enforcement_failed',
      () => stream({ text: '{}', stopReason: 'schema_enforcement_failed' }),
      'invalid_output',
    ],
    ['JSON hỏng', () => stream({ text: 'không phải JSON' }), 'invalid_output'],
    ['refusal', () => stream({ text: '', stopReason: 'refusal' }), 'refused'],
  ])('%s thành LlmError %s', async (_name, respond, code) => {
    const error = await setup(respond).generate().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(LlmError)
    expect((error as LlmError).code).toBe(code)
    expect((error as LlmError).message).not.toContain(KEY)
  })

  it('lỗi mạng thành unavailable', async () => {
    const { generate } = setup(() => Promise.reject(new TypeError('fetch failed')))
    await expect(generate()).rejects.toMatchObject({ code: 'unavailable' })
  })

  it('giữ retry-after', async () => {
    const { generate } = setup(() => failure(429, 'rate_limit_error', { 'retry-after': '30' }))
    await expect(generate()).rejects.toMatchObject({ retryAfterMs: 30_000 })
  })

  it('không có API key thì báo auth mà không gửi gì', async () => {
    const { generate, fetch } = setup(() => new Response(), null)
    await expect(generate()).rejects.toMatchObject({ code: 'auth' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('kiểm tra kết nối bằng một yêu cầu thật rất ngắn', async () => {
    const reply = () =>
      new Response(
        JSON.stringify({
          id: 'msg',
          type: 'message',
          role: 'assistant',
          model: 'claude-haiku-5-5',
          content: [],
          stop_reason: 'max_tokens',
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { headers: { 'content-type': 'application/json' } },
      )
    const { llm, sent } = setup(reply)
    await expect(
      llm.checkReady('claude-haiku-5-5', new AbortController().signal),
    ).resolves.toBeUndefined()
    expect(sent().body['max_tokens']).toBeLessThanOrEqual(16)

    const broke = setup(() => failure(402, 'billing_error'))
    await expect(
      broke.llm.checkReady('claude-haiku-5-5', new AbortController().signal),
    ).rejects.toMatchObject({ code: 'billing' })
  })
})
