// Gọi Claude qua Claude Code người dùng đã cài và đăng nhập (contracts/connectors.md, research.md R8).

import * as z from 'zod'
import { LlmError } from '../../core/errors'
import type { LlmConnector } from '../../core/ports'
import { checkLogin, findClaude } from './locate'
import { cliFailure, runClaude } from './run'

// Nội dung bài không đáng tin: không cấp công cụ, không nạp MCP, settings, hook hay CLAUDE.md (FR-039).
const ISOLATION = [
  '--tools',
  '',
  '--disallowedTools',
  'mcp__*',
  '--strict-mcp-config',
  '--restricted',
  '--safe-mode',
  '--disable-slash-commands',
  '--no-session-persistence',
]

const PING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ok'],
  properties: { ok: { type: 'boolean' } },
}

const resultSchema = z.object({
  is_error: z.boolean(),
  subtype: z.string(),
  stop_reason: z.string().nullish(),
  api_error_status: z.number().nullish(),
  api_error: z.string().nullish(),
  // Kết quả lỗi không có trường này, mà Zod coi `unknown` không optional là bắt buộc.
  structured_output: z.unknown().optional(),
  modelUsage: z.record(z.string(), z.unknown()).default({}),
})

const invalidOutput = () => new LlmError('invalid_output', 'Model trả kết quả không dùng được.')

/** Phân loại theo mã, không so chuỗi thông báo. */
function failure(result: z.infer<typeof resultSchema>): Error {
  const status = result.api_error_status
  if (result.subtype === 'error_max_structured_output_retries') return invalidOutput()
  if (result.api_error === 'no_credential' || status === 401 || status === 403) {
    return new LlmError('not_logged_in', 'Claude Code chưa đăng nhập hoặc phiên đã hết hạn.')
  }
  if (status === 402) {
    return new LlmError('billing', 'Tài khoản hết số dư hoặc đã chạm hạn mức chi tiêu.')
  }
  if (status === 404) {
    return new LlmError('model_unavailable', 'Tài khoản không dùng được model này.')
  }
  if (status === 429) return new LlmError('rate_limited', 'Đã chạm hạn mức sử dụng.')
  // Lỗi 4xx khác là do chính yêu cầu này, nên chỉ làm hỏng bài đang xử lý.
  if (status && status < 500) return new Error(`Claude Code báo lỗi HTTP ${status}`)
  return new LlmError('unavailable', 'Claude Code không gọi được model.')
}

export function createClaudeCodeLlm({
  env = process.env,
  command = () => {
    const file = findClaude(env)
    return file ? [file] : null
  },
  timeoutMs = 300_000,
}: {
  env?: NodeJS.ProcessEnv
  /** Chỉ để test thay bằng chương trình giả. */
  command?: () => readonly string[] | null
  timeoutMs?: number
} = {}): LlmConnector {
  function locate(): readonly string[] {
    const found = command()
    if (!found) throw new LlmError('not_installed', 'Chưa tìm thấy Claude Code trên máy.')
    return found
  }

  const generate: LlmConnector['generate'] = async (
    { system, content, schema, model, effort },
    signal,
  ) => {
    const { stdout, stderr } = await runClaude(
      locate(),
      [
        '-p',
        '--output-format',
        'json',
        '--json-schema',
        JSON.stringify(schema),
        '--model',
        model,
        '--effort',
        effort,
        ...ISOLATION,
      ],
      { env, signal, timeoutMs, systemPrompt: system, input: content },
    )

    let result
    try {
      result = resultSchema.parse(JSON.parse(stdout))
    } catch {
      throw cliFailure(stderr)
    }
    if (result.stop_reason === 'refusal') {
      throw new LlmError('refused', 'Model từ chối tóm tắt bài này.')
    }
    // `is_error` xét trước: `subtype` vẫn có thể là `success` khi lỗi.
    if (result.is_error) throw failure(result)
    if (result.structured_output === undefined || result.structured_output === null) {
      throw invalidOutput()
    }
    const used = Object.keys(result.modelUsage)
    return {
      output: result.structured_output,
      // Tên trong `modelUsage` có thể kèm hậu tố, nên so theo tiền tố.
      model: used.some((name) => name.startsWith(model)) ? model : (used[0] ?? model),
    }
  }

  return {
    kind: 'llm',
    id: 'claude-code',
    displayName: 'Claude Code',
    usesApiKey: false,
    concurrency: 1,
    generate,

    async checkReady(model, signal) {
      await checkLogin(locate(), { env, signal, timeoutMs })
      // Chỉ một yêu cầu thật mới phát hiện thiếu cờ, hết hạn mức hoặc không dùng được model.
      await generate(
        { system: 'Trả lời ok.', content: 'ping', schema: PING_SCHEMA, model, effort: 'low' },
        signal,
      )
    },
  }
}
