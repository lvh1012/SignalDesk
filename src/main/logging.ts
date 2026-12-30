// Ghi log ra file, mỗi sự kiện một dòng JSON. Che API key và không ghi output thô của tiến trình con (FR-038).

import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export type LogFields = Readonly<
  Record<string, string | number | boolean | null | undefined | Error>
>

export interface Logger {
  info(message: string, fields?: LogFields): void
  warn(message: string, fields?: LogFields): void
  error(message: string, fields?: LogFields): void
}

const REDACTED = '[đã che]'
const MAX_LENGTH = 2000

const SECRET_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/sk-ant-[A-Za-z0-9_-]+/g, REDACTED],
  [/\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${REDACTED}`],
  [/(x-api-key["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, `$1${REDACTED}`],
]

// Output thô của Claude Code còn chứa email và tổ chức (research.md R8), nên không ghi kể cả khi được truyền vào.
const OMITTED_FIELDS = new Set(['stdout', 'stderr', 'output', 'apiKey'])

function clean(text: string): string {
  // Che trước rồi mới cắt, để điểm cắt không chia đôi một key.
  const redacted = SECRET_PATTERNS.reduce(
    (current, [pattern, replacement]) => current.replace(pattern, replacement),
    text,
  )
  return redacted.length > MAX_LENGTH ? `${redacted.slice(0, MAX_LENGTH)}…` : redacted
}

function serialize(value: LogFields[string]): unknown {
  if (value instanceof Error) {
    // Chỉ lấy các thuộc tính đã biết: lỗi từ SDK và tiến trình con còn mang header, body, stdout.
    const { code } = value as { code?: unknown }
    return {
      name: value.name,
      message: clean(value.message),
      code: typeof code === 'string' || typeof code === 'number' ? code : undefined,
      stack: value.stack && clean(value.stack),
    }
  }
  return typeof value === 'string' ? clean(value) : value
}

export function createLogger(filePath: string): Logger {
  function write(level: keyof Logger, message: string, fields: LogFields = {}): void {
    const entry = {
      time: new Date().toISOString(),
      level,
      message: clean(message),
      fields: Object.fromEntries(
        Object.entries(fields).map(([key, value]) => [
          key,
          OMITTED_FIELDS.has(key) ? REDACTED : serialize(value),
        ]),
      ),
    }
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      appendFileSync(filePath, `${JSON.stringify(entry)}\n`)
    } catch {
      // Đĩa đầy hoặc không có quyền ghi không được làm hỏng ứng dụng.
    }
  }

  return {
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
  }
}
