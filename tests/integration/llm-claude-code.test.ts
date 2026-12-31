import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createClaudeCodeLlm } from '../../src/main/connectors/llm-claude-code'
import { findClaude } from '../../src/main/connectors/llm-claude-code/locate'
import { LlmError } from '../../src/main/core/errors'
import type { LlmRequest } from '../../src/main/core/ports'
import { createLogger } from '../../src/main/logging'

const FAKE = resolve(import.meta.dirname, '../fixtures/fake-claude.mjs')
const MARKER = 'ca-nhan@example.com'

const request: LlmRequest = {
  system: 'Chỉ dẫn "có dấu ngoặc" \\ và xuống\ndòng',
  content: 'Bài viết tiếng Việt',
  schema: { type: 'object', additionalProperties: false, required: [], properties: {} },
  model: 'claude-haiku-5-5',
  effort: 'high',
}

interface Call {
  args: string[]
  envNames: string[]
  cwd: string
  files: string[]
  stdin: string
  systemPrompt: string | null
  pid: number
}

let directory: string
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'signaldesk-test-'))
})
afterEach(() => {
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

function setup({
  scenario,
  result,
  timeoutMs,
}: { scenario?: string; result?: object; timeoutMs?: number } = {}) {
  const log = join(directory, 'calls.jsonl')
  const llm = createClaudeCodeLlm({
    command: () => [process.execPath, FAKE],
    env: {
      ...process.env,
      FAKE_CLAUDE_LOG: log,
      FAKE_CLAUDE_SCENARIO: scenario,
      FAKE_CLAUDE_RESULT: result && JSON.stringify(result),
      ANTHROPIC_API_KEY: 'key',
      // Tên biến trên Windows không phân biệt hoa thường.
      anthropic_auth_token: 'token',
      CLAUDE_CODE_OAUTH_TOKEN: 'oauth',
    },
    ...(timeoutMs && { timeoutMs }),
  })
  const calls = (): Call[] =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as Call)
      : []
  const generate = (signal = new AbortController().signal) => llm.generate(request, signal)
  return { llm, calls, generate }
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('connector claude-code', () => {
  it('khai báo cho registry', () => {
    expect(setup().llm).toMatchObject({
      kind: 'llm',
      id: 'claude-code',
      displayName: 'Claude Code',
      usesApiKey: false,
      concurrency: 1,
    })
  })

  it('chạy đủ cờ cách ly, bỏ biến credential, trong thư mục tạm rỗng', async () => {
    const { generate, calls } = setup()

    await expect(generate()).resolves.toEqual({
      output: { title: 'Tiêu đề', summary: 'Tóm tắt', key_points: ['a'], topics: ['b'] },
      model: 'claude-haiku-5-5',
    })

    const [call] = calls()
    const promptFile = call!.args.at(-1)!
    expect(call!.args).toEqual([
      '-p',
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(request.schema),
      '--model',
      'claude-haiku-5-5',
      '--effort',
      'high',
      '--tools',
      '',
      '--disallowedTools',
      'mcp__*',
      '--strict-mcp-config',
      '--restricted',
      '--safe-mode',
      '--disable-slash-commands',
      '--no-session-persistence',
      '--system-prompt-file',
      promptFile,
    ])
    expect(call!.stdin).toBe(request.content)
    expect(call!.systemPrompt).toBe(request.system)
    const credential = /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN)$/i
    expect(call!.envNames.filter((name) => credential.test(name))).toEqual([])
    expect(call!.files).toEqual([])
    expect(existsSync(call!.cwd)).toBe(false)
    expect(existsSync(promptFile)).toBe(false)
  })

  it.each([
    ['chưa đăng nhập', { api_error: 'no_credential' }, 'not_logged_in'],
    ['401', { api_error_status: 401 }, 'not_logged_in'],
    ['402', { api_error_status: 402 }, 'billing'],
    ['404', { api_error_status: 404 }, 'model_unavailable'],
    ['429', { api_error_status: 429 }, 'rate_limited'],
    ['529', { api_error_status: 529 }, 'unavailable'],
    ['lỗi không có mã HTTP', {}, 'unavailable'],
  ])('phân loại lỗi khi subtype vẫn là success: %s', async (_name, fields, code) => {
    const { generate } = setup({ result: { is_error: true, ...fields } })

    await expect(generate()).rejects.toMatchObject({ name: 'LlmError', code })
  })

  it('xét is_error trước structured_output', async () => {
    const result = { is_error: true, api_error_status: 429, structured_output: { title: 'x' } }

    await expect(setup({ result }).generate()).rejects.toMatchObject({ code: 'rate_limited' })
  })

  it.each([
    ['từ chối', { stop_reason: 'refusal' }, 'refused'],
    ['thiếu structured_output', { structured_output: null }, 'invalid_output'],
    [
      'hết lượt sửa schema',
      { is_error: true, subtype: 'error_max_structured_output_retries' },
      'invalid_output',
    ],
  ])('%s', async (_name, result, code) => {
    await expect(setup({ result }).generate()).rejects.toMatchObject({ code })
  })

  it('lỗi 400 chỉ làm hỏng bài đang xử lý', async () => {
    const error = await setup({ result: { is_error: true, api_error_status: 400 } })
      .generate()
      .catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(LlmError)
  })

  it('phiên bản thiếu cờ trả unsupported_version', async () => {
    const { llm, generate } = setup({ scenario: 'unknown_option' })

    await expect(generate()).rejects.toMatchObject({ code: 'unsupported_version' })
    await expect(
      llm.checkReady('claude-haiku-5-5', new AbortController().signal),
    ).rejects.toMatchObject({ code: 'unsupported_version' })
  })

  it('quá giờ thì diệt tiến trình', async () => {
    const { generate, calls } = setup({ scenario: 'hang', timeoutMs: 3000 })

    await expect(generate()).rejects.toMatchObject({ code: 'unavailable' })
    expect(isAlive(calls()[0]!.pid)).toBe(false)
  })

  it('bị hủy thì diệt tiến trình và ném lý do hủy', async () => {
    const { generate, calls } = setup({ scenario: 'hang' })
    const controller = new AbortController()
    const running = expect(generate(controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })

    await expect.poll(() => calls().length, { timeout: 5000 }).toBe(1)
    controller.abort()

    await running
    expect(isAlive(calls()[0]!.pid)).toBe(false)
  })

  it('output thô của Claude Code không vào log', async () => {
    const file = join(directory, 'main.log')
    const logger = createLogger(file)

    for (const status of [400, 429]) {
      const { generate } = setup({
        result: { is_error: true, api_error_status: status, result: `lỗi của ${MARKER}` },
      })
      const error = await generate().catch((cause: unknown) => cause as Error)
      expect((error as Error).cause).toBeUndefined()
      logger.error('Lỗi khi tóm tắt', { error: error as Error })
    }

    expect(readFileSync(file, 'utf8')).not.toContain(MARKER)
  })

  it('kiểm tra sẵn sàng: xem đăng nhập rồi gửi một yêu cầu thật ngắn', async () => {
    const { llm, calls } = setup()

    await llm.checkReady('claude-haiku-5-5', new AbortController().signal)

    const [auth, ping] = calls()
    expect(auth!.args).toEqual(['auth', 'status', '--json'])
    expect(ping!.args).toEqual(expect.arrayContaining(['--effort', 'low', '--safe-mode']))
  })

  it('chưa đăng nhập thì không gọi model', async () => {
    const { llm, calls } = setup({ scenario: 'logged_out' })

    await expect(
      llm.checkReady('claude-haiku-5-5', new AbortController().signal),
    ).rejects.toMatchObject({ code: 'not_logged_in' })
    expect(calls()).toHaveLength(1)
  })

  it('không tìm thấy Claude Code', async () => {
    const llm = createClaudeCodeLlm({ command: () => null })
    const signal = new AbortController().signal

    await expect(llm.generate(request, signal)).rejects.toMatchObject({ code: 'not_installed' })
    await expect(llm.checkReady('claude-haiku-5-5', signal)).rejects.toMatchObject({
      code: 'not_installed',
    })
  })
})

describe('tìm claude.exe', () => {
  const install = (...parts: string[]) => {
    const folder = join(directory, ...parts)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'claude.exe'), '')
    return join(folder, 'claude.exe')
  }

  it('ưu tiên .local\\bin rồi tới PATH, bỏ qua file .cmd và mục tương đối', () => {
    const npm = join(directory, 'npm')
    mkdirSync(npm)
    writeFileSync(join(npm, 'claude.cmd'), '')
    const onPath = install('tools')
    const PATH = ['', '.', npm, `"${join(directory, 'tools')}"`].join(delimiter)

    expect(findClaude({ USERPROFILE: directory, PATH })).toBe(onPath)
    const local = install('.local', 'bin')
    expect(findClaude({ USERPROFILE: directory, PATH })).toBe(local)
    expect(findClaude({ PATH: npm })).toBeNull()
  })
})
