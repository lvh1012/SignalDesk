// Định nghĩa mọi IPC channel và sự kiện (contracts/ipc.md). Preload tạo `window.signaldesk` từ đây.

import type * as z from 'zod'
import type { Result } from './result'

/**
 * `input` được validate ở Main; object phải dùng `z.strictObject`, channel không nhận input dùng
 * `z.undefined()`. `output` chỉ để suy ra type.
 */
export interface ChannelDefinition {
  input: z.ZodType
  output: z.ZodType
}
export type ChannelMap = Record<string, ChannelDefinition>
/** Tên hàm đăng ký, ví dụ `onCrawlProgress`, ứng với schema của dữ liệu sự kiện. */
export type EventMap = Record<string, z.ZodType>

/** Tên channel dạng `<nhóm>.<hàm>`: `sources.list` thành `window.signaldesk.sources.list()`. */
export const channels = {} satisfies ChannelMap
export const events = {} satisfies EventMap

export function eventChannel(name: string): string {
  return `event:${name}`
}

type Group<Name> = Name extends `${infer Prefix}.${string}` ? Prefix : never
type InvokeArgs<Input> = [Input] extends [undefined] ? [] : [input: Input]

export type ChannelApi<M extends ChannelMap> = {
  [G in Group<keyof M & string>]: {
    [Name in keyof M & string as Name extends `${G}.${infer Method}` ? Method : never]: (
      ...args: InvokeArgs<z.input<M[Name]['input']>>
    ) => Promise<Result<z.output<M[Name]['output']>>>
  }
}

export type EventApi<E extends EventMap> = {
  /** Trả về hàm hủy đăng ký. */
  [Name in keyof E]: (callback: (data: z.output<E[Name]>) => void) => () => void
}

export type SignalDeskApi = ChannelApi<typeof channels> & { events: EventApi<typeof events> }
