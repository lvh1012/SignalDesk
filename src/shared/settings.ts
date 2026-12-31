// Cài đặt và giá trị mặc định (data-model.md, Settings). Khóa trùng với cột `key` của bảng `settings`.

import * as z from 'zod'
import { EFFORTS, MODEL_IDS } from './llm'

export const settingsShape = {
  'llm.method': z.string().min(1).max(50).nullable(),
  'llm.model': z.enum(MODEL_IDS),
  'llm.effort': z.enum(EFFORTS),
  'summary.auto': z.boolean(),
  'summary.maxPerCrawl': z.int().min(1).max(200),
  'summary.language': z.string().trim().min(1).max(50),
  'schedule.enabled': z.boolean(),
  'schedule.intervalMinutes': z.int().min(15).max(1440),
}

const settingsSchema = z.strictObject(settingsShape)
export type Settings = z.infer<typeof settingsSchema>

export const DEFAULT_SETTINGS: Settings = {
  'llm.method': null,
  'llm.model': 'claude-haiku-5-5',
  'llm.effort': 'high',
  'summary.auto': true,
  'summary.maxPerCrawl': 20,
  'summary.language': 'Tiếng Việt',
  'schedule.enabled': false,
  'schedule.intervalMinutes': 60,
}

export const settingsUpdateSchema = settingsSchema.partial()

/** Cài đặt gửi sang Renderer: API key chỉ hiện qua 4 ký tự cuối. */
export const settingsViewSchema = settingsSchema.extend({
  hasApiKey: z.boolean(),
  apiKeyHint: z.string().nullable(),
  /** False khi hệ điều hành chưa có lịch chạy nền. */
  scheduleAvailable: z.boolean(),
})
export type SettingsView = z.infer<typeof settingsViewSchema>
