# Data Model: Crawl tin RSS và tóm tắt bằng LLM (MVP)

Lưu trong SQLite. Thời gian là số mili giây UTC. Khóa chính là số nguyên tự tăng, trừ khi ghi khác.

## Source (`sources`)

| Trường | Kiểu | Quy tắc |
|---|---|---|
| `id` | integer | |
| `name` | text | 1–200 ký tự; mặc định lấy từ feed |
| `feed_url` | text | `http` hoặc `https`; duy nhất sau chuẩn hóa |
| `enabled` | boolean | mặc định bật |
| `last_crawled_at` | integer, null | |
| `last_error` | text, null | xóa khi crawl thành công |
| `last_warning` | text, null | feed đọc được nhưng sai định dạng một phần; xóa khi lần crawl sau không còn cảnh báo |
| `deleted_at` | integer, null | xóa mềm |

Xóa nguồn chỉ đặt `deleted_at`, để bài viết giữ tên nguồn và khóa chống trùng. Thêm lại cùng địa chỉ sẽ khôi
phục bản ghi cũ thay vì báo trùng.

## Article (`articles`)

| Trường | Kiểu | Quy tắc |
|---|---|---|
| `id` | integer | |
| `source_id` | integer | nguồn đầu tiên tìm thấy bài |
| `guid` | text, null | duy nhất trong cùng `source_id` |
| `url` | text, null | URL gốc, dùng để mở bài |
| `canonical_url` | text, null | duy nhất trên toàn ứng dụng |
| `title` | text | |
| `published_at` | integer | dùng thời điểm phát hiện nếu feed không có |
| `discovered_at` | integer | |
| `feed_content` | text | văn bản thuần |
| `full_content` | text, null | văn bản thuần, có khi lấy được toàn văn |
| `content_failure` | text, null | lý do không lấy được toàn văn: `blocked`, `challenge`, `paywall`, `timeout`, `http_error`, `not_article`, `no_url` |
| `status` | text | xem trạng thái bên dưới |
| `status_reason` | text, null | mã lỗi gần nhất |

- Phải có ít nhất `guid` hoặc `canonical_url`; nếu không, bài bị bỏ qua.
- Nội dung dùng để tóm tắt là `full_content`, nếu không có thì `feed_content`.
- Chỉ mục: `(published_at DESC)`, `(source_id, published_at)`, `(status, published_at)`.

**Chuẩn hóa URL**: viết thường scheme và host, bỏ cổng mặc định, bỏ phần neo, bỏ các tham số `utm_*`, `fbclid`,
`gclid`, `mc_cid`, `mc_eid`; giữ nguyên và sắp xếp các tham số còn lại.

### Trạng thái

```text
pending ──► summarizing ──► summarized
   ▲             │  │
   │             │  └─────► insufficient   (nội dung dưới 200 ký tự)
   │             └────────► failed
   └── thử lại, hàng đợi bị dừng, hoặc khởi động sau khi bị ngắt (bài chưa có tin ngắn)
```

- `pending` chỉ dành cho bài chưa có tin ngắn. Bài đã có tin ngắn đi thẳng từ `summarized` sang `summarizing` khi
  tạo lại, và về lại `summarized` nếu bị dừng, bị ngắt hoặc thất bại.
- Hàng đợi dừng vì bất kỳ lý do nào đưa bài đang xử lý về trạng thái trước đó, không phải `failed`.
- Lấy lại toàn văn thành công thì cập nhật `full_content`, xóa `content_failure` và tạo lại tin ngắn. Thất bại thì chỉ
  cập nhật `content_failure`, giữ nguyên nội dung và trạng thái.
- Khi khởi động, mọi bài `summarizing` về lại `pending`, hoặc `summarized` nếu đã có tin ngắn.
- Tạo lại thất bại giữ tin ngắn cũ và trạng thái `summarized`, kèm `status_reason`.

## Brief (`briefs`)

| Trường | Kiểu | Quy tắc |
|---|---|---|
| `article_id` | integer | khóa chính; mỗi bài một tin ngắn |
| `fields` | JSON | mảng `{ label, kind, value }` theo thứ tự template lúc tạo |
| `language` | text | |
| `method` | text | `id` của connector LLM đã dùng |
| `model` | text | model thực tế đã trả lời |
| `effort` | text | |
| `content_kind` | text | `full` hoặc `feed` |
| `truncated` | boolean | nội dung đã bị cắt |
| `created_at` | integer | |

`fields` tự chứa nhãn và dạng nội dung, nên tin cũ vẫn hiển thị đúng khi template thay đổi.

## Template (trong `settings`, khóa `template`)

| Trường | Quy tắc |
|---|---|
| `instructions` | tối đa 4.000 ký tự |
| `fields[]` | 1–20 trường, thứ tự có ý nghĩa |
| `fields[].id` | chuỗi ổn định, dùng làm khóa trong JSON của LLM |
| `fields[].label` | 1–80 ký tự; không trùng, không phân biệt hoa thường |
| `fields[].instruction` | 1–1.000 ký tự |
| `fields[].kind` | `paragraph` hoặc `list` |
| `fields[].required` | ít nhất một trường bắt buộc |

Template mặc định: Tiêu đề, Tóm tắt (2–3 câu), Điểm chính (danh sách 3–5 ý), Chủ đề (danh sách). Hướng dẫn chung
mặc định yêu cầu toàn bộ tin ngắn không quá 200 từ (SC-006).

## Settings (`settings`: `key`, `value` JSON)

| Khóa | Giá trị | Mặc định |
|---|---|---|
| `llm.method` | `id` của một connector LLM có trong registry, hoặc null | null; tự đặt khi lưu API key đầu tiên |
| `llm.model` | `claude-haiku-5-5`, `claude-sonnet-5-6` hoặc `claude-opus-5-6` | `claude-haiku-5-5` |
| `llm.effort` | `low`, `medium`, `high`, `xhigh` hoặc `max` | `high` |
| `summary.auto` | boolean | true |
| `summary.maxPerCrawl` | 1–200 | 20 |
| `summary.language` | 1–50 ký tự | `Tiếng Việt` |
| `schedule.enabled` | boolean | false |
| `schedule.intervalMinutes` | 15–1440 | 60 |

Bảng còn giữ `schedule.taskPath`: lệnh đã ghi vào task nền, để ghi lại task khi ứng dụng đổi chỗ. Người dùng không
chỉnh được và nó không thuộc `Settings`.

Mỗi giá trị được validate bằng Zod khi đọc và ghi. API key nằm ở bảng `secrets` (`name`, `ciphertext`), không
nằm trong `settings` và không bao giờ gửi sang Renderer.

## CrawlRun (`crawl_runs`)

| Trường | Kiểu | Quy tắc |
|---|---|---|
| `id` | integer | |
| `trigger` | text | `manual` hoặc `scheduled` |
| `state` | text | `running`, `completed`, `interrupted` |
| `started_at`, `finished_at` | integer | |
| `new_count`, `duplicate_count`, `skipped_count` | integer | |
| `source_errors` | JSON | mảng `{ sourceId, sourceName, code, message }` |
| `summary_stop_reason` | text, null | `SummaryStopReason` trong [contracts/connectors.md](./contracts/connectors.md) |

Một lần crawl là `completed` khi đọc xong các feed. `summary_stop_reason` được ghi sau đó nếu hàng đợi tóm tắt của lần
crawl này bị dừng.

Khi khởi động, bản ghi `running` còn sót chuyển thành `interrupted`. Giữ 200 lần gần nhất.

## HostState (`host_states`)

`host` (khóa chính), `consecutive_blocks`, `paused_until`. Dùng để ngừng tải từ host đang chặn (FR-015).

## Truy vết yêu cầu

| Yêu cầu | Bảo đảm bởi |
|---|---|
| FR-002, FR-003 | duy nhất `feed_url`, xóa mềm |
| FR-018 đến FR-020 | hai ràng buộc duy nhất trên `articles`, chèn trong transaction trước khi vào hàng đợi |
| FR-027 | `articles.status` |
| FR-035 | `briefs.fields` tự chứa |
| FR-038 | bảng `secrets` tách riêng |
