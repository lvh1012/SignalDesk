// Gọi IPC của ứng dụng từ test, qua đúng API mà preload expose. Chỉ import type, nên script chạy
// thẳng bằng `node` cũng nạp được.

import type { Page } from '@playwright/test'
import type * as z from 'zod'
import type { channels } from '../../src/shared/ipc'
import type { Result } from '../../src/shared/result'

type Channels = typeof channels
type Method = (input: unknown) => Promise<Result<unknown>>

/** Trả về dữ liệu của `Result`, ném lỗi khi thất bại. */
export async function invoke<C extends keyof Channels>(
  page: Page,
  channel: C,
  ...[input]: [z.input<Channels[C]['input']>] extends [undefined]
    ? []
    : [z.input<Channels[C]['input']>]
): Promise<z.output<Channels[C]['output']>> {
  const result = await page.evaluate(
    ([name, data]) => {
      const [group, method] = name.split('.') as [string, string]
      const { signaldesk } = window as unknown as {
        signaldesk: Record<string, Record<string, Method>>
      }
      return signaldesk[group]![method]!(data)
    },
    [channel as string, input as unknown] as const,
  )
  if (!result.ok) throw new Error(`${channel}: ${result.error.message}`)
  return result.data as z.output<Channels[C]['output']>
}
