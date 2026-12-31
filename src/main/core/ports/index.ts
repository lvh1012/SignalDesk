// Interface của bốn loại connector (contracts/connectors.md). Lõi chỉ biết các interface này.

import type { ContentFailure } from '../../../shared/article'
import type { Effort, ModelId } from '../../../shared/llm'

export interface Connector {
  readonly id: string
}

/** Một mục đọc được từ feed. Lõi tự chuẩn hóa URL và chống trùng. */
export interface FeedItem {
  guid: string | null
  url: string | null
  title: string
  /** Mili giây UTC; null nếu feed không ghi. */
  publishedAt: number | null
  /** Văn bản thuần. */
  content: string
}

export interface SourceConnector extends Connector {
  readonly kind: 'source'
  /** Dùng khi lưu nguồn: xác nhận địa chỉ đọc được và lấy tên. */
  probe(url: string, signal: AbortSignal): Promise<{ title: string }>
  fetchItems(url: string, signal: AbortSignal): Promise<{ items: FeedItem[]; warnings: string[] }>
}

export interface ContentRequest {
  url: string
  /** Host nội bộ được phép, chỉ có khi feed của bài cũng ở host đó. */
  allowedPrivateHost: string | null
}

export type ContentResult =
  | { ok: true; html: string; finalUrl: string }
  | { ok: false; reason: ContentFailure }

export interface ContentConnector extends Connector {
  readonly kind: 'content'
  /** Thứ tự thử, số nhỏ chạy trước. */
  readonly order: number
  fetchHtml(request: ContentRequest, signal: AbortSignal): Promise<ContentResult>
  /** Mở trang để người dùng tự xác minh; hoàn tất khi họ đóng cửa sổ. */
  verifyInteractively?(request: ContentRequest): Promise<void>
}

export type JsonSchema = Readonly<Record<string, unknown>>

export interface LlmRequest {
  system: string
  content: string
  schema: JsonSchema
  model: ModelId
  effort: Effort
}

export interface LlmResponse {
  /** Lõi kiểm tra bằng Zod; connector không tự coi là hợp lệ. */
  output: unknown
  /** Model thực tế đã trả lời. */
  model: string
}

export interface LlmConnector extends Connector {
  readonly kind: 'llm'
  readonly displayName: string
  /** Phương thức dùng API key; được chọn tự động khi người dùng lưu key đầu tiên. */
  readonly usesApiKey: boolean
  /** Số bài hàng đợi được gọi song song. */
  readonly concurrency: number
  /** Ném LlmError nếu chưa sẵn sàng, gồm cả khi tài khoản không dùng được model này. */
  checkReady(model: ModelId, signal: AbortSignal): Promise<void>
  generate(request: LlmRequest, signal: AbortSignal): Promise<LlmResponse>
}

export interface SchedulerConnector extends Connector {
  readonly kind: 'scheduler'
  enable(intervalMinutes: number): Promise<void>
  disable(): Promise<void>
  isEnabled(): Promise<boolean>
}
