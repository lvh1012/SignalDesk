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
  fetchHtml(request: ContentRequest, signal: AbortSignal): Promise<ContentResult>
  /** Mở trang để người dùng tự xác minh; hoàn tất khi họ đóng cửa sổ. Chỉ `browser` hỗ trợ. */
  verifyInteractively?(request: ContentRequest): Promise<void>
}
interface ContentRequest {
  url: string
  /** Host nội bộ được phép, chỉ có khi feed của bài cũng ở host đó. */
  allowedPrivateHost: string | null
}
type ContentResult =
  | { ok: true; html: string; finalUrl: string }
  | { ok: false; reason: ContentFailure }

interface LlmConnector extends Connector {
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
  `invalid_output`, `refused`, `model_unavailable`, `not_installed`, `not_logged_in`, `unsupported_version`. Lỗi
  `rate_limited` và `unavailable` có thể kèm `retryAfterMs`.
- `output` là `unknown`; lõi kiểm tra bằng Zod, connector không tự coi là hợp lệ.
- Mọi thao tác dừng được qua `AbortSignal`.
- Lỗi của một connector không làm dừng nguồn hoặc bài khác, trừ các lỗi LLM dừng hàng đợi nêu dưới đây.
- Thêm connector: tạo thư mục mới và thêm một dòng trong `register.ts`. Lõi, settings và giao diện lấy danh sách phương
  thức LLM từ registry, không khai báo cứng `id` nào.
- Danh sách model là của riêng Anthropic, vì spec chỉ hỗ trợ nhà cung cấp này (FR-021).

## Lỗi LLM và hàng đợi

| `LlmError.code` | Hàng đợi | Bài đang xử lý |
|---|---|---|
| `auth`, `billing`, `model_unavailable`, `not_installed`, `not_logged_in`, `unsupported_version` | dừng ngay | về trạng thái trước đó |
| `rate_limited`, `unavailable` | chờ rồi thử lại; quá hạn mức chờ thì dừng | về trạng thái trước đó |
| `invalid_output` | chạy tiếp | thử lại một lần, sau đó `failed` |
| `refused` | chạy tiếp | `failed` |

**Hạn mức chờ**: dùng `retryAfterMs` nếu có, nếu không thì 1, 2 rồi 4 phút. Tổng thời gian chờ liên tiếp tối đa 10
phút; `retryAfterMs` dài hơn phần còn lại thì dừng ngay. Một bài thành công đặt lại bộ đếm. Quy tắc giống nhau khi chạy
nền và khi mở giao diện.

`SummaryStopReason` gồm mọi mã dừng hàng đợi ở bảng trên và `not_configured` khi chưa chọn phương thức LLM.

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
- Bộ cờ này đã kiểm chứng ở V2 với Claude Code 2.1.358 (research.md). Thiếu cờ cách ly nào thì connector báo
  "phiên bản chưa hỗ trợ" thay vì chạy không cách ly.
