// Định nghĩa mọi IPC channel và sự kiện (contracts/ipc.md). Preload tạo `window.signaldesk` từ đây.

import * as z from 'zod'
import { articleDetailSchema, articleFilterSchema, articlePageSchema } from './article'
import { crawlProgressSchema, crawlStatusSchema } from './crawl'
import type { Result } from './result'
import { sourceCreateSchema, sourceSchema, sourceUpdateSchema } from './source'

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
const id = z.int().positive()
const byId = z.strictObject({ id })

export const channels = {
  'sources.list': { input: z.undefined(), output: z.array(sourceSchema) },
  'sources.create': { input: sourceCreateSchema, output: sourceSchema },
  'sources.update': { input: sourceUpdateSchema, output: sourceSchema },
  'sources.setEnabled': {
    input: z.strictObject({ id, enabled: z.boolean() }),
    output: sourceSchema,
  },
  'sources.remove': { input: byId, output: z.null() },
  'crawl.start': { input: z.undefined(), output: z.strictObject({ runId: id }) },
  'crawl.status': { input: z.undefined(), output: crawlStatusSchema },
  'articles.list': { input: articleFilterSchema, output: articlePageSchema },
  'articles.get': { input: byId, output: articleDetailSchema },
  'articles.openOriginal': { input: byId, output: z.null() },
} satisfies ChannelMap

export const events = {
  onCrawlProgress: crawlProgressSchema,
  onArticlesChanged: z.strictObject({ ids: z.array(id) }),
} satisfies EventMap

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
