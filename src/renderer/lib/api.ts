// Cầu nối tới Main cho các màn hình.

import type { ErrorCode, ErrorInfo, Result } from '../../shared/result'

export const api = window.signaldesk

export class ApiError extends Error {
  override readonly name = 'ApiError'
  readonly code: ErrorCode

  constructor({ code, message }: ErrorInfo) {
    super(message)
    this.code = code
  }
}

/** Thông báo để hiển thị: chỉ thông báo từ Main được viết cho người dùng. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Đã xảy ra lỗi.'
}

/** Trả về dữ liệu của `Result`, ném `ApiError` khi thất bại. */
export async function unwrap<T>(pending: Promise<Result<T>>): Promise<T> {
  const result = await pending
  if (!result.ok) throw new ApiError(result.error)
  return result.data
}
