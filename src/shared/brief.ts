// Tin ngắn và tiến độ của hàng đợi tóm tắt (data-model.md, Brief).

import * as z from 'zod'
import { EFFORTS, SUMMARY_STOP_REASONS } from './llm'
import { FIELD_KINDS } from './template'

const count = z.int().nonnegative()

export const CONTENT_KINDS = ['full', 'feed'] as const

/** Tự chứa nhãn và dạng, nên tin cũ vẫn hiển thị đúng khi template thay đổi. */
export const briefFieldSchema = z.strictObject({
  label: z.string(),
  kind: z.enum(FIELD_KINDS),
  value: z.union([z.string(), z.array(z.string())]),
})
export type BriefField = z.infer<typeof briefFieldSchema>

export const briefSchema = z.strictObject({
  fields: z.array(briefFieldSchema),
  language: z.string(),
  method: z.string(),
  /** Model thực tế đã trả lời, có thể khác model đã chọn khi server dùng fallback. */
  model: z.string(),
  effort: z.enum(EFFORTS),
  contentKind: z.enum(CONTENT_KINDS),
  truncated: z.boolean(),
  createdAt: z.int(),
})
export type Brief = z.infer<typeof briefSchema>

export const summaryProgressSchema = z.strictObject({
  done: count,
  total: count,
  /** Thời điểm thử lại khi đang chờ vì giới hạn tần suất hoặc lỗi tạm thời. */
  retryAt: z.int().nullable(),
})
export type SummaryProgress = z.infer<typeof summaryProgressSchema>

export const summaryStatusSchema = z.strictObject({
  current: summaryProgressSchema.nullable(),
  /** Lý do hàng đợi dừng gần nhất, giữ tới khi có việc mới. */
  stopReason: z.enum(SUMMARY_STOP_REASONS).nullable(),
})
export type SummaryStatus = z.infer<typeof summaryStatusSchema>
