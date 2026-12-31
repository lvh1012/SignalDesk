// Tìm claude.exe đã cài và xem nó đã đăng nhập chưa.

import { existsSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import * as z from 'zod'
import { LlmError } from '../../core/errors'
import { cliFailure, runClaude, type RunOptions } from './run'

/** Chỉ nhận `claude.exe`: file `.cmd` phải chạy qua shell (contracts/connectors.md). */
export function findClaude(env: NodeJS.ProcessEnv): string | null {
  const home = env['USERPROFILE']
  const path = env['PATH'] ?? env['Path'] ?? ''
  const folders = [home && join(home, '.local', 'bin'), ...path.split(delimiter)]
  for (const folder of folders) {
    const directory = folder?.replaceAll('"', '')
    // Mục tương đối trỏ theo thư mục hiện hành, nơi ai đó có thể đặt sẵn một claude.exe.
    if (!directory || !isAbsolute(directory)) continue
    const file = join(directory, 'claude.exe')
    if (existsSync(file)) return file
  }
  return null
}

// Output còn chứa email và tổ chức, nên chỉ lấy trường cần dùng (research.md R8).
const statusSchema = z.object({ loggedIn: z.boolean() })

export async function checkLogin(
  command: readonly string[],
  options: RunOptions,
): Promise<void> {
  const { stdout, stderr } = await runClaude(command, ['auth', 'status', '--json'], options)
  let status
  try {
    status = statusSchema.parse(JSON.parse(stdout))
  } catch {
    throw cliFailure(stderr)
  }
  if (!status.loggedIn) throw new LlmError('not_logged_in', 'Claude Code chưa đăng nhập.')
}
