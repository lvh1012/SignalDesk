// Lỗi có kiểu của lõi và connector. Router IPC đổi chúng thành `Result`.

import type { LlmErrorCode } from '../../shared/llm'
import type { ErrorCode } from '../../shared/result'

/** Lỗi nghiệp vụ. `message` được gửi nguyên văn cho người dùng, nên không chứa dữ liệu nhạy cảm. */
export class AppError extends Error {
  override readonly name = 'AppError'
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.code = code
  }
}

export class LlmError extends Error {
  override readonly name = 'LlmError'
  readonly code: LlmErrorCode
  /** Chỉ có ở `rate_limited` và `unavailable`. */
  readonly retryAfterMs: number | undefined

  constructor(
    code: LlmErrorCode,
    message: string,
    options?: ErrorOptions & { retryAfterMs?: number },
  ) {
    super(message, options)
    this.code = code
    this.retryAfterMs = options?.retryAfterMs
  }
}

export type SourceErrorCode = 'network' | 'not_a_feed'

export class SourceError extends Error {
  override readonly name = 'SourceError'
  readonly code: SourceErrorCode

  constructor(code: SourceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.code = code
  }
}

export class SchedulerError extends Error {
  override readonly name = 'SchedulerError'
}
