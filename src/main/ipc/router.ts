// Mọi IPC đi qua đây: kiểm tra sender, validate input bằng Zod, đổi kết quả và lỗi thành `Result`.

import type * as z from 'zod'
import type { ChannelMap } from '../../shared/ipc'
import type { LlmErrorCode } from '../../shared/llm'
import { fail, ok, type ErrorCode, type Result } from '../../shared/result'
import { AppError, LlmError, SchedulerError, SourceError } from '../core/errors'
import type { Logger } from '../logging'

export type Handlers<M extends ChannelMap> = {
  [Name in keyof M]: (
    input: z.output<M[Name]['input']>,
  ) => z.output<M[Name]['output']> | Promise<z.output<M[Name]['output']>>
}

export interface SenderEvent {
  senderFrame: { origin: string } | null
}

/** Phần của `ipcMain` mà router dùng. */
export interface IpcRegistrar {
  handle(
    channel: string,
    listener: (event: SenderEvent, ...args: unknown[]) => Promise<Result<unknown>>,
  ): void
}

export interface RouterOptions {
  /** Origin của giao diện; yêu cầu từ nơi khác bị từ chối. */
  allowedOrigin: string
  logger: Logger
}

// Thông báo cố định cho lỗi của connector: thông báo gốc có thể chứa chi tiết không được gửi đi.
// `invalid_output` và `refused` chỉ xảy ra với từng bài trong hàng đợi nên không có mã IPC.
const LLM_FAILURES: Partial<Record<LlmErrorCode, readonly [ErrorCode, string]>> = {
  auth: ['LLM_AUTH', 'API key không hợp lệ hoặc đã hết hạn.'],
  billing: ['LLM_BILLING', 'Tài khoản đã hết credit hoặc chạm giới hạn chi tiêu.'],
  model_unavailable: ['LLM_MODEL_UNAVAILABLE', 'Tài khoản không dùng được model đã chọn.'],
  not_installed: ['LLM_NOT_INSTALLED', 'Chưa tìm thấy Claude Code trên máy.'],
  not_logged_in: ['LLM_NOT_LOGGED_IN', 'Claude Code chưa đăng nhập.'],
  unsupported_version: ['LLM_UNSUPPORTED_VERSION', 'Phiên bản Claude Code này chưa được hỗ trợ.'],
  rate_limited: ['LLM_RATE_LIMITED', 'Đang bị giới hạn tần suất. Hãy thử lại sau.'],
  unavailable: ['LLM_UNAVAILABLE', 'Không kết nối được tới dịch vụ LLM.'],
}

function knownFailure(error: unknown): readonly [ErrorCode, string] | undefined {
  if (error instanceof AppError) return [error.code, error.message]
  if (error instanceof LlmError) return LLM_FAILURES[error.code]
  if (error instanceof SourceError) {
    return error.code === 'network'
      ? ['NETWORK', 'Không tải được địa chỉ nguồn.']
      : ['NOT_A_FEED', 'Địa chỉ này không phải feed RSS hoặc Atom.']
  }
  if (error instanceof SchedulerError) {
    return ['SCHEDULER_FAILED', 'Không cập nhật được lịch chạy nền.']
  }
  return undefined
}

export function registerHandlers<M extends ChannelMap>(
  ipc: IpcRegistrar,
  channels: M,
  handlers: Handlers<M>,
  { allowedOrigin, logger }: RouterOptions,
): void {
  for (const [channel, { input }] of Object.entries(channels)) {
    const handler = handlers[channel] as (input: unknown) => unknown

    ipc.handle(channel, async (event, ...args) => {
      const origin = event.senderFrame?.origin
      if (origin !== allowedOrigin) {
        logger.warn('Từ chối IPC từ sender không hợp lệ', { channel, origin })
        return fail('INVALID_INPUT', 'Yêu cầu không được chấp nhận.')
      }

      // Không đưa chi tiết của Zod vào thông báo: chúng có thể lặp lại dữ liệu như API key.
      const parsed = args.length <= 1 ? input.safeParse(args[0]) : undefined
      if (!parsed?.success) return fail('INVALID_INPUT', 'Dữ liệu gửi lên không hợp lệ.')

      try {
        return ok(await handler(parsed.data))
      } catch (error) {
        const failure = knownFailure(error)
        if (failure) return fail(...failure)
        logger.error('Lỗi khi xử lý IPC', {
          channel,
          error: error instanceof Error ? error : String(error),
        })
        return fail('INTERNAL', 'Đã xảy ra lỗi. Xem log để biết chi tiết.')
      }
    })
  }
}
