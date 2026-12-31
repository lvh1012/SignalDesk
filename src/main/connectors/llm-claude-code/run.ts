// Chạy claude.exe như tiến trình con (contracts/connectors.md "Lệnh Claude Code", research.md R8).

import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LlmError } from '../../core/errors'

// Ba biến này được Claude Code ưu tiên hơn phiên đăng nhập của người dùng.
const CREDENTIALS = new Set([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
])

// CLI từ chối cờ lạ trước khi làm gì, nên bản cũ thiếu cờ cách ly không bao giờ chạy mà thiếu cách ly.
const REJECTED_ARGUMENT = /^error: (unknown option|unknown command|option .+ is invalid)/m

export interface RunOptions {
  env: NodeJS.ProcessEnv
  signal: AbortSignal
  timeoutMs: number
  /** Ghi ra file ngoài thư mục làm việc rồi truyền qua `--system-prompt-file`. */
  systemPrompt?: string
  input?: string
}

/** Lỗi khi tiến trình dừng mà không trả JSON. Không kèm output thô vì nó có thể chứa email (FR-038). */
export function cliFailure(stderr: string): LlmError {
  return REJECTED_ARGUMENT.test(stderr)
    ? new LlmError('unsupported_version', 'Phiên bản Claude Code này thiếu cờ cần dùng.')
    : new LlmError('unavailable', 'Claude Code dừng mà không trả kết quả.')
}

export async function runClaude(
  [file, ...prefix]: readonly string[],
  args: readonly string[],
  { env, signal, timeoutMs, systemPrompt, input = '' }: RunOptions,
): Promise<{ stdout: string; stderr: string }> {
  const directory = await mkdtemp(join(tmpdir(), 'signaldesk-claude-'))
  try {
    const cwd = join(directory, 'cwd')
    await mkdir(cwd)
    const argv = [...prefix, ...args]
    if (systemPrompt !== undefined) {
      const promptFile = join(directory, 'system.txt')
      await writeFile(promptFile, systemPrompt)
      argv.push('--system-prompt-file', promptFile)
    }
    signal.throwIfAborted()

    const timeout = AbortSignal.timeout(timeoutMs)
    const abort = AbortSignal.any([signal, timeout])
    const { error, stdout, stderr } = await new Promise<{
      error: { code?: unknown } | null
      stdout: string
      stderr: string
    }>((resolve) => {
      // shortcut: schema đi qua dòng lệnh, Windows giới hạn 32.767 ký tự; template cực dài sẽ lỗi ở đây.
      const child = execFile(
        file!,
        argv,
        {
          cwd,
          env: Object.fromEntries(
            Object.entries(env).filter(([name]) => !CREDENTIALS.has(name.toUpperCase())),
          ),
          windowsHide: true,
          maxBuffer: 10 * 1024 * 1024,
        },
        (error, stdout, stderr) => resolve({ error, stdout, stderr }),
      )
      // Không truyền `signal` cho execFile: nó báo xong trước khi tiến trình thoát hẳn, khi thư mục còn bị giữ.
      abort.addEventListener('abort', () => child.kill(), { once: true })
      // Tiến trình thoát trước khi đọc hết stdin không được làm sập ứng dụng.
      child.stdin!.on('error', () => {})
      child.stdin!.end(input)
    })

    signal.throwIfAborted()
    if (timeout.aborted) throw new LlmError('unavailable', 'Claude Code không trả lời kịp.')
    if (error?.code === 'ENOENT') {
      throw new LlmError('not_installed', 'Chưa tìm thấy Claude Code trên máy.')
    }
    return { stdout, stderr }
  } finally {
    // Dọn không được thì bỏ qua: thư mục chỉ chứa chỉ dẫn, không chứa bài viết.
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(
      () => {},
    )
  }
}
