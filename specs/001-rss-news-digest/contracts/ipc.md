# Contract: IPC giữa Renderer và Main

Preload expose đúng một đối tượng `window.signaldesk`. Mỗi hàm ứng với một channel; không có hàm gửi tới
channel tùy ý. Schema nằm trong `src/shared/ipc.ts`, type suy ra bằng `z.infer`.

## Quy tắc chung

- Main kiểm tra `senderFrame` thuộc `app://`, rồi validate input bằng Zod, sau đó mới xử lý.
- Object dùng `z.strictObject`; `id` là số nguyên dương.
- Mọi hàm trả về `Result<T>`, không ném lỗi qua IPC:

```ts
type Result<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } }
type ErrorCode =
  | 'INVALID_INPUT' | 'NOT_FOUND' | 'DUPLICATE_SOURCE' | 'NOT_A_FEED' | 'NETWORK'
  | 'CRAWL_RUNNING' | 'SCHEDULER_FAILED' | 'INTERNAL'
  | 'LLM_NOT_CONFIGURED' | 'LLM_AUTH' | 'LLM_BILLING' | 'LLM_MODEL_UNAVAILABLE' | 'LLM_NOT_INSTALLED'
  | 'LLM_NOT_LOGGED_IN' | 'LLM_UNSUPPORTED_VERSION' | 'LLM_RATE_LIMITED' | 'LLM_UNAVAILABLE'
```

- `message` không chứa API key, đường dẫn hệ thống hay stack trace.
- Mã `LLM_*` ứng một-một với `LlmError.code` cùng tên, để thêm connector không phải thêm mã lỗi.

## Hàm

| Hàm | Input | Kết quả | Yêu cầu |
|---|---|---|---|
| `sources.list` | – | `Source[]` | FR-004 |
| `sources.create` | `{ feedUrl, name? }` | `Source` | FR-001, FR-002 |
| `sources.update` | `{ id, name?, feedUrl? }` | `Source` | FR-001, FR-002 |
| `sources.setEnabled` | `{ id, enabled }` | `Source` | FR-001 |
| `sources.remove` | `{ id }` | `null` | FR-003 |
| `crawl.start` | – | `{ runId }` | FR-005, FR-009 |
| `crawl.status` | – | `{ current: CrawlProgress \| null, recent: CrawlRun[] }` | FR-011 |
| `summaries.status` | – | `{ current: SummaryProgress \| null, stopReason: SummaryStopReason \| null }` | FR-011, FR-028 |
| `articles.list` | `{ sourceId?, status?, cursor?, limit }` (`limit` 1–100) | `{ items, nextCursor }` | FR-037 |
| `articles.get` | `{ id }` | `ArticleDetail` gồm tin ngắn | FR-017, FR-036 |
| `articles.openOriginal` | `{ id }` | `null` | FR-036 |
| `articles.refetch` | `{ id }` | `null` | FR-017 |
| `articles.verifyInApp` | `{ id }` | `null` | FR-014 |
| `summaries.run` | `{ articleId }` | `null` | FR-025, FR-035 |
| `summaries.countPending` | – | `{ count }` | FR-026 |
| `summaries.runAllPending` | `{ confirmedCount }` | `{ queued }` | FR-025, FR-026 |
| `summaries.cancel` | – | `null` | |
| `template.get` | – | `Template` | FR-030 |
| `template.save` | `Template` | `Template` | FR-031, FR-032 |
| `template.reset` | – | `Template` | FR-035 |
| `settings.get` | – | `Settings` gồm `hasApiKey`, `apiKeyHint`, `scheduleAvailable` | FR-006, FR-033, FR-038 |
| `settings.update` | một phần `Settings` | `Settings` | FR-006, FR-023, FR-024, FR-033, FR-042 |
| `llm.setApiKey` | `{ apiKey }` | `{ hint }` | FR-038 |
| `llm.clearApiKey` | – | `null` | FR-038 |
| `llm.listMethods` | – | `{ id, displayName, usesApiKey }[]` | FR-021 |
| `llm.testConnection` | `{ method }` | `{ ready: true }` | FR-022 |

- `openOriginal` nhận `id`, không nhận URL. Main tự lấy URL đã lưu và chỉ mở `http` hoặc `https`.
- `runAllPending` chạy nhiều nhất `confirmedCount` bài, để số bài gửi đi không vượt quá số đã xác nhận.
- `apiKeyHint` chỉ gồm 4 ký tự cuối.
- `setApiKey` đặt `llm.method` thành connector có `usesApiKey` nếu đang là null. `clearApiKey` đưa `llm.method` về null
  nếu connector đang chọn cần API key. Không trường hợp nào chuyển từ phương thức này sang phương thức khác.
- `settings.update` và `testConnection` kiểm tra `method` có trong registry; không có thì trả `INVALID_INPUT`.
- `settings.update` đụng tới `schedule.*` thì cập nhật task trước; thất bại trả `SCHEDULER_FAILED` và không lưu
  trường nào.
- `refetch` lấy lại toàn văn; thành công thì đưa bài vào hàng đợi để tạo lại tin ngắn. Kết quả báo qua
  `onArticlesChanged`.
- Hộp thoại xác nhận (xóa nguồn, tóm tắt tất cả, khôi phục template) hiển thị ở Renderer.
- Màn hình cấu hình LLM nêu rõ nội dung bài viết được gửi tới Anthropic (FR-040). Khi bật crawl tự động, giao
  diện nêu rõ ứng dụng sẽ chạy nền và cách tắt (FR-008).

## Sự kiện từ Main

| Hàm đăng ký | Dữ liệu |
|---|---|
| `events.onCrawlProgress(cb)` | `CrawlProgress`: số nguồn đã xong, tổng số nguồn, số bài mới |
| `events.onArticlesChanged(cb)` | `{ ids: number[] }` |
| `events.onSummaryProgress(cb)` | `SummaryProgress`: số bài đã xong, tổng số bài, thời điểm thử lại nếu đang chờ |
| `events.onSummaryStopped(cb)` | `{ reason: SummaryStopReason }` |

Preload chỉ chuyển dữ liệu cho callback, không chuyển đối tượng event của Electron. Mỗi hàm trả về hàm hủy đăng
ký.

## Kiểm thử contract

Với mỗi channel: input hợp lệ, input sai kiểu, thừa trường, và sender không hợp lệ. Input không hợp lệ phải trả
`INVALID_INPUT` và không thay đổi database.
