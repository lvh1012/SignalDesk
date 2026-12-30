// Model, effort và lý do dừng hàng đợi tóm tắt (research.md R8, contracts/connectors.md).

export const MODEL_IDS = ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'] as const
export type ModelId = (typeof MODEL_IDS)[number]

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]

export interface ModelInfo {
  displayName: string
  /** Có server-side `fallbacks` khi model từ chối hay không. */
  supportsFallbacks: boolean
  /** Ghi chú giao diện phải nêu khi người dùng chọn model này. */
  retentionNotice: string | null
}

export const MODELS: Readonly<Record<ModelId, ModelInfo>> = {
  'claude-haiku-5-5': { displayName: 'Haiku 5.5', supportsFallbacks: false, retentionNotice: null },
  'claude-sonnet-5-6': { displayName: 'Sonnet 5.6', supportsFallbacks: true, retentionNotice: null },
  'claude-opus-5-6': {
    displayName: 'Opus 5.6',
    supportsFallbacks: true,
    retentionNotice: 'Anthropic lưu dữ liệu gửi tới Opus 5.6 trong 30 ngày.',
  },
}

/** Mọi lý do làm hàng đợi tóm tắt dừng: các mã lỗi LLM dừng hàng đợi và `not_configured`. */
export const SUMMARY_STOP_REASONS = [
  'auth',
  'billing',
  'model_unavailable',
  'not_installed',
  'not_logged_in',
  'unsupported_version',
  'rate_limited',
  'unavailable',
  'not_configured',
] as const
export type SummaryStopReason = (typeof SUMMARY_STOP_REASONS)[number]

/** `invalid_output` và `refused` chỉ làm hỏng bài đang xử lý, không dừng hàng đợi. */
export type LlmErrorCode =
  | Exclude<SummaryStopReason, 'not_configured'>
  | 'invalid_output'
  | 'refused'
