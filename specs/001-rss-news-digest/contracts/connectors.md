# Contract: Connector

Interface nằm ở `src/main/core/ports`. Lõi chỉ biết các interface này và lấy hiện thực qua registry.

```ts
interface Connector { readonly id: string }

interface SourceConnector extends Connector {
  readonly kind: 'source'
  /** Dùng khi lưu nguồn: xác nhận địa chỉ đọc được và lấy tên. */
  probe(url: string, signal: AbortSignal): Promise<{ title: string }>
  fetchItems(url: string, signal: AbortSignal): Promise<{ items: FeedItem[]; warnings: string[] }>
}

interface ContentConnector extends Connector {
  readonly kind: 'content'
  /** Thứ tự thử, số nhỏ chạy trước. */
  readonly order: number
  fetchHtml(url: string, signal: AbortSignal): Promise<ContentResult>
  /** Mở trang để người dùng tự xác minh; hoàn tất khi họ đóng cửa sổ. Chỉ `browser` hỗ trợ. */
  verifyInteractively?(url: string): Promise<void>
}
type ContentResult =
  | { ok: true; html: string; finalUrl: string }
  | { ok: false; reason: ContentFailure }

interface LlmConnector extends Connector {
  readonly kind: 'llm'
  /** Ném LlmError nếu chưa sẵn sàng, gồm cả khi tài khoản không dùng được model này. */
  checkReady(model: ModelId, signal: AbortSignal): Promise<void>
  generate(request: LlmRequest, signal: AbortSignal): Promise<LlmResponse>
}
interface LlmRequest {
  system: string
  content: string
  schema: JsonSchema
  model: ModelId
  effort: Effort
}
interface LlmResponse { output: unknown; model: string }

interface SchedulerConnector extends Connector {
  readonly kind: 'scheduler'
  enable(intervalMinutes: number): Promise<void>
  disable(): Promise<void>
  isEnabled(): Promise<boolean>
}
```

## Quy tắc

- Connector ném lỗi có kiểu. `LlmError.code` là một trong `auth`, `billing`, `rate_limited`, `unavailable`,
  `invalid_output`, `refused`, `model_unavailable`, `not_installed`, `not_logged_in`.
- `output` là `unknown`; lõi kiểm tra bằng Zod, connector không tự coi là hợp lệ.
- Mọi thao tác dừng được qua `AbortSignal`.
- Lỗi của một connector không làm dừng nguồn hoặc bài khác, trừ `auth` và `billing` dừng hàng đợi tóm tắt.
- Thêm connector: tạo thư mục mới và thêm một dòng trong `register.ts`.

## Hiện thực trong MVP

| `id` | Loại | Ghi chú |
|---|---|---|
| `rss` | source | RSS 2.0 và Atom; tối đa 10 MB; timeout 15 giây; 5 nguồn song song |
| `http` | content | `order` 10; timeout 15 giây; tối đa 5 MB |
| `browser` | content | `order` 20; một cửa sổ ẩn; timeout 30 giây |
| `anthropic-api` | llm | 2 bài song song |
| `claude-code` | llm | 1 bài tại một thời điểm; timeout 300 giây |
| `windows-task` | scheduler | chỉ đăng ký trên Windows |

Khi phát triển trên Linux, không có scheduler nào được đăng ký và giao diện báo crawl nền không khả dụng.

## Lệnh Claude Code

Chạy bằng `spawn` với đường dẫn tuyệt đối tới `claude.exe`, `shell: false`, thư mục làm việc là một thư mục tạm
rỗng, nội dung bài viết qua stdin:

```text
claude.exe -p --output-format json --json-schema <schema>
  --system-prompt-file <file> --model <model> --effort <effort>
  --tools "" --disallowedTools "mcp__*" --strict-mcp-config
  --restricted --safe-mode --disable-slash-commands --no-session-persistence
```

- Tìm `claude.exe` theo thứ tự: `%USERPROFILE%\.local\bin`, rồi `PATH`. Không chạy file `.cmd`.
- Bộ cờ này lấy từ Claude Code 2.1.358 và cần kiểm chứng ở V2. Thiếu cờ cách ly nào thì connector báo
  "phiên bản chưa hỗ trợ" thay vì chạy không cách ly.
