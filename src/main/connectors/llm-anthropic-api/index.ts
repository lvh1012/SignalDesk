// Gọi Claude qua Anthropic API bằng API key (contracts/connectors.md, research.md R8).

import Anthropic, { APIConnectionError, APIError, APIUserAbortError } from '@anthropic-ai/sdk'
import { MODELS } from '../../../shared/llm'
import { LlmError } from '../../core/errors'
import type { LlmConnector } from '../../core/ports'

const SPEND_LIMIT_CODES = new Set(['enforced_spend_limit_reached', 'contract_spend_limit_reached'])
const UNUSABLE_STOPS = new Set([
  'max_tokens',
  'schema_enforcement_failed',
  'model_context_window_exceeded',
])

/**
 * SDK chọn lớp lỗi theo mã HTTP, còn lỗi giữa stream chỉ có `type`, nên phân loại theo cả hai.
 * Lỗi không thuộc bảng được giữ nguyên để hàng đợi ghi log.
 */
function toLlmError(error: unknown): unknown {
  if (error instanceof APIUserAbortError || !(error instanceof APIError)) return error
  const fail = (code: LlmError['code'], message: string, retryAfterMs?: number) =>
    new LlmError(code, message, { cause: error, ...(retryAfterMs && { retryAfterMs }) })
  if (error instanceof APIConnectionError) {
    return fail('unavailable', 'Không kết nối được tới Anthropic.')
  }

  const { status, type, errorCode } = error
  // Hết hạn mức chi tiêu cũng trả 429, nhưng chờ rồi thử lại không giúp được.
  if (status === 402 || type === 'billing_error' || SPEND_LIMIT_CODES.has(errorCode ?? '')) {
    return fail('billing', 'Tài khoản Anthropic hết số dư hoặc đã chạm hạn mức chi tiêu.')
  }
  if (status === 401 || status === 403 || type === 'authentication_error') {
    return fail('auth', 'API key không được chấp nhận.')
  }
  if (status === 404 || type === 'not_found_error') {
    return fail('model_unavailable', 'Tài khoản không dùng được model này.')
  }
  if (status === 429 || type === 'rate_limit_error') {
    const seconds = Number(error.headers?.get('retry-after'))
    return fail('rate_limited', 'Anthropic đang giới hạn tần suất.', seconds > 0 ? seconds * 1000 : 0)
  }
  if ((status ?? 0) >= 500 || type === 'overloaded_error' || type === 'api_error') {
    return fail('unavailable', 'Anthropic đang quá tải hoặc gặp lỗi.')
  }
  return error
}

function rethrow(error: unknown): never {
  throw toLlmError(error)
}

export function createAnthropicApiLlm(options: {
  getApiKey(): Promise<string | null>
  fetch?: typeof globalThis.fetch
  /** Chỉ để test trỏ tới server giả. */
  baseURL?: string | undefined
  maxRetries?: number
}): LlmConnector {
  async function connect(): Promise<Anthropic> {
    const apiKey = await options.getApiKey()
    if (!apiKey) throw new LlmError('auth', 'Chưa có API key.')
    return new Anthropic({
      apiKey,
      // SDK tự đọc ANTHROPIC_AUTH_TOKEN và ANTHROPIC_BASE_URL; key của người dùng không được đi nơi khác.
      authToken: null,
      baseURL: options.baseURL ?? 'https://api.anthropic.com',
      fetch: options.fetch,
      maxRetries: options.maxRetries,
      logLevel: 'off',
    })
  }

  return {
    kind: 'llm',
    id: 'anthropic-api',
    displayName: 'Anthropic API key',
    usesApiKey: true,
    concurrency: 2,

    async checkReady(model, signal) {
      const client = await connect()
      await client.messages
        .create(
          {
            model,
            max_tokens: 16,
            messages: [{ role: 'user', content: 'ping' }],
            output_config: { effort: 'low' },
          },
          { signal },
        )
        .catch(rethrow)
    },

    async generate({ system, content, schema, model, effort }, signal) {
      const client = await connect()
      const message = await client.beta.messages
        .stream(
          {
            model,
            max_tokens: 32_000,
            system,
            messages: [{ role: 'user', content }],
            output_config: { effort, format: { type: 'json_schema', schema: { ...schema } } },
            ...(MODELS[model].supportsFallbacks && {
              betas: ['server-side-fallback-2026-07-01'],
              fallbacks: 'default' as const,
            }),
          },
          { signal },
        )
        .finalMessage()
        .catch(rethrow)

      if (message.stop_reason === 'refusal') {
        throw new LlmError('refused', 'Model từ chối tóm tắt bài này.')
      }
      const invalid = () => new LlmError('invalid_output', 'Model trả kết quả không dùng được.')
      if (UNUSABLE_STOPS.has(message.stop_reason ?? '')) throw invalid()
      // Sau fallback có thể còn đoạn text dở của model đã từ chối, nên lấy khối cuối.
      const block = message.content.findLast((item) => item.type === 'text')
      try {
        return { output: JSON.parse(block?.text ?? '') as unknown, model: message.model }
      } catch {
        throw invalid()
      }
    },
  }
}
