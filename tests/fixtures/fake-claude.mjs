// Chương trình giả lập claude.exe: ghi lại cách được gọi và trả kết quả theo kịch bản.

import { appendFileSync, readdirSync, readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const scenario = process.env.FAKE_CLAUDE_SCENARIO ?? 'success'
const isAuth = args[0] === 'auth'
const promptAt = args.indexOf('--system-prompt-file')

let stdin = ''
if (!isAuth) for await (const chunk of process.stdin.setEncoding('utf8')) stdin += chunk

appendFileSync(
  process.env.FAKE_CLAUDE_LOG,
  `${JSON.stringify({
    args,
    envNames: Object.keys(process.env),
    cwd: process.cwd(),
    files: readdirSync('.'),
    stdin,
    systemPrompt: promptAt < 0 ? null : readFileSync(args[promptAt + 1], 'utf8'),
    pid: process.pid,
  })}\n`,
)

if (scenario === 'hang') {
  setInterval(() => {}, 1000)
} else if (scenario === 'unknown_option') {
  process.stderr.write("error: unknown option '--safe-mode'\n")
  process.exitCode = 1
} else if (isAuth) {
  const loggedIn = scenario !== 'logged_out'
  const status = { loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none', email: 'a@example.com' }
  process.stdout.write(JSON.stringify(status))
  process.exitCode = loggedIn ? 0 : 1
} else {
  const override = JSON.parse(process.env.FAKE_CLAUDE_RESULT ?? '{}')
  const output = { title: 'Tiêu đề', summary: 'Tóm tắt', key_points: ['a'], topics: ['b'] }
  const result = {
    type: 'result',
    subtype: 'success',
    is_error: false,
    stop_reason: 'end_turn',
    api_error_status: null,
    result: '',
    modelUsage: { 'claude-haiku-5-5': {} },
    // CLI thật không trả `structured_output` khi lỗi.
    ...(!override.is_error && { structured_output: output }),
    ...override,
  }
  process.stdout.write(JSON.stringify(result))
  process.exitCode = result.is_error ? 1 : 0
}
