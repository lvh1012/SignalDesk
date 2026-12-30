// Kiểu trả về chung của mọi IPC channel (contracts/ipc.md).

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'DUPLICATE_SOURCE'
  | 'NOT_A_FEED'
  | 'NETWORK'
  | 'CRAWL_RUNNING'
  | 'SCHEDULER_FAILED'
  | 'INTERNAL'
  | 'LLM_NOT_CONFIGURED'
  | 'LLM_AUTH'
  | 'LLM_BILLING'
  | 'LLM_MODEL_UNAVAILABLE'
  | 'LLM_NOT_INSTALLED'
  | 'LLM_NOT_LOGGED_IN'
  | 'LLM_UNSUPPORTED_VERSION'
  | 'LLM_RATE_LIMITED'
  | 'LLM_UNAVAILABLE'

export interface ErrorInfo {
  code: ErrorCode
  /** Hiển thị cho người dùng: không chứa API key, đường dẫn hệ thống hay stack trace. */
  message: string
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: ErrorInfo }

export function ok<T>(data: T): Result<T> {
  return { ok: true, data }
}

export function fail(code: ErrorCode, message: string): Result<never> {
  return { ok: false, error: { code, message } }
}
