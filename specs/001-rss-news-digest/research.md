# Research: Crawl tin RSS và tóm tắt bằng LLM (MVP)

**Ngày**: 2026-12-30. "Đã chạy thử" nghĩa là đã kiểm chứng bằng một ứng dụng mẫu với đúng các phiên bản nêu
dưới đây, trên Linux.

## R1. Phiên bản và công cụ build

- **Decision**: Electron 45.8.3, React 19.3.1, Vite 8.4.6, electron-vite 6.0.0, TypeScript 7.1.2. Ghim chính
  xác. `@types/node` theo Node 24 vì đó là Node nhúng trong Electron 45.
- **Rationale**: Electron, React, Vite và TypeScript không có kênh LTS, nên dùng bản stable mới nhất. Electron
  chỉ hỗ trợ ba major gần nhất, nên cần nâng cấp định kỳ. Đã chạy thử: cài đặt không xung đột, type check
  sạch, build được và IPC qua preload sandbox hoạt động.
- **Alternatives considered**: Electron Forge với plugin Vite (nhiều cấu hình hơn cho cùng kết quả); tự ghép
  Vite (phải tự lo hot reload cho Main và Preload).
- **Lưu ý**: preload chạy trong sandbox phải được build thành CommonJS (`.cjs`).

## R2. Lint

- **Decision**: oxlint, dùng `no-restricted-imports` theo thư mục để giữ ranh giới kiến trúc.
- **Rationale**: typescript-eslint hiện yêu cầu TypeScript `<6.1`, không dùng được với TypeScript 7.
- **Alternatives considered**: hạ TypeScript xuống 6.0 (trái yêu cầu dùng bản mới nhất); cài song song hai bản
  TypeScript (dễ lệch kết quả).

## R3. Lưu trữ

- **Decision**: `node:sqlite`, chế độ WAL, migration đánh số bằng `PRAGMA user_version`.
- **Rationale**: có sẵn trong Electron 45, không cần biên dịch module native khi phát triển trên Linux và đóng
  gói cho Windows. Đã chạy thử (SQLite 3.54.1). Trạng thái trong Node 24 là release candidate.
- **Alternatives considered**: better-sqlite3 (ổn định hơn nhưng phải build native theo từng phiên bản
  Electron); file JSON (không có ràng buộc duy nhất để chống trùng). Repository bọc truy cập dữ liệu nên có
  thể đổi thư viện nếu cần.

## R4. Lưu API key

- **Decision**: `safeStorage.encryptStringAsync` và `decryptStringAsync`.
- **Rationale**: trên Windows khóa được bảo vệ bằng DPAPI. API đồng bộ đã bị đánh dấu lỗi thời từ Electron 45
  và sẽ bị gỡ ở Electron 46.
- **Giới hạn**: bảo vệ khỏi người dùng khác trên cùng máy, không bảo vệ khỏi phần mềm chạy cùng tài khoản.

## R5. Crawl khi ứng dụng đã tắt

- **Decision**: một task trong Windows Task Scheduler chạy `SignalDesk.exe --background-crawl` theo chu kỳ.
  Task Scheduler là bộ đếm giờ duy nhất, kể cả khi giao diện đang mở.
- **Rationale**: không cần tiến trình thường trú; tắt tính năng là xóa task. `StartWhenAvailable` cho phép chạy
  sau khi lỡ lịch, với độ trễ mặc định 10 phút. Kết hợp `requestSingleInstanceLock`, lần gọi thứ hai chỉ
  chuyển yêu cầu cho tiến trình đang chạy, nên không thể có hai lần crawl song song.
- **Alternatives considered**: ứng dụng thường trú ở khay (tốn RAM, và không đúng nghĩa "đã tắt"); Windows
  Service (cần quyền admin, không đọc được dữ liệu mã hóa theo người dùng).
- Cấu hình task: [contracts/background-run.md](./contracts/background-run.md).

## R6. Lấy toàn văn và vượt chặn bot

- **Decision**: chuỗi bốn bước, dừng ở bước đầu tiên thành công:
  1. `session.fetch` trên partition `persist:articles`.
  2. `BrowserWindow` ẩn dùng cùng partition, chờ trang chạy script xong rồi lấy HTML.
  3. Nội dung trong feed.
  4. Theo yêu cầu người dùng: mở trang trong cửa sổ hiển thị để họ tự xác minh, sau đó chạy lại bước 1–2.
- **Rationale**: hai bước đầu dùng đúng network stack của Chromium và chung cookie, nên phiên người dùng đã xác
  minh được dùng lại. User-Agent là của Chromium, bỏ phần tên ứng dụng và Electron.
- **Lịch sự với trang nguồn**: mỗi host một yêu cầu tại một thời điểm, cách nhau ít nhất 2 giây; bị chặn 3 lần
  liên tiếp thì ngừng tải host đó 6 giờ.
- **Nhận diện trang chặn**: mã 401, 403, 429, 503; dấu hiệu trang thử thách; nội dung trích được dưới 500 ký
  tự hoặc ngắn hơn nội dung feed; tiêu đề không khớp tiêu đề trong feed.
- **Không làm** (theo spec): giải CAPTCHA tự động, xoay proxy, vượt paywall. Cũng không giả mạo fingerprint.
- **Giới hạn đã biết**: link trung gian như Google News chỉ lộ URL thật sau khi tải trang, nên cùng một bài từ
  link trung gian và link trực tiếp có thể không bị phát hiện trùng.

## R7. Trích xuất nội dung và đọc feed

- **Decision**: Readability với jsdom (không bật chạy script) trong worker thread; fast-xml-parser cho RSS 2.0
  và Atom, kết quả qua Zod.
- **Rationale**: Readability là bộ trích xuất của chế độ đọc trong Firefox. Worker giữ giao diện mượt khi xử lý
  trang lớn. Đã chạy thử trong Electron 45. rss-parser lâu không cập nhật.
- **Hiển thị**: nội dung bài chỉ lưu và hiển thị dạng văn bản thuần, không render HTML bên ngoài.

## R8. Gọi Claude

### Phần chung

- **Decision**: từ template dựng một JSON Schema, dùng cho cả hai phương thức và kiểm tra lại bằng Zod trước
  khi lưu. Nội dung bài nằm trong tin nhắn người dùng, được đánh dấu là dữ liệu; chỉ dẫn nằm trong system
  prompt.
- Bài dài hơn 60.000 ký tự bị cắt và tin ngắn ghi chú việc này.
- **Model và effort**: người dùng cấu hình được (FR-042), mặc định `claude-haiku-5-5` với effort `high`. Danh sách
  model là một bảng hằng trong `src/shared`, mỗi mục khai báo tên hiển thị và có hỗ trợ `fallbacks` hay không.
  Cả ba model đều nhận năm mức effort từ `low` đến `max`.
- Token suy luận tính vào `max_tokens`, nên dùng streaming với `max_tokens` 32.000 để effort cao không làm cụt
  kết quả. Không gửi `temperature`, `top_p`, `top_k` hay `budget_tokens`: các model này từ chối.
- **Chi phí ước tính mỗi bài**, giả định 3.500 token vào và 2.500 token ra gồm cả suy luận; chưa đo thực tế:

| Model | Giá vào/ra (USD mỗi triệu token) | Mỗi bài | 480 bài mỗi ngày |
|---|---|---|---|
| Haiku 5.5 (mặc định) | 0,10 / 0,50 | 0,0016 USD | 0,8 USD |
| Sonnet 5.6 | 2 / 10 | 0,032 USD | 15 USD |
| Opus 5.6 | 4 / 20 | 0,064 USD | 31 USD |

- Haiku 5.5 tính giá gấp 5 lần khi prompt vượt 100.000 token. Mức cắt 60.000 ký tự giữ prompt dưới ngưỡng này.
- Opus 5.6 yêu cầu Anthropic lưu dữ liệu 30 ngày; giao diện nêu điều này khi người dùng chọn.

### API key

- **Decision**: SDK chính thức, `messages.stream` với `output_config` gồm `format` và `effort`, đọc kết quả từ
  `finalMessage()`. Lấy khối `text` theo loại, không theo vị trí, vì khối `thinking` có thể đứng trước.
- **Khi model từ chối**: Haiku 5.5 không có server-side fallback, nên bài bị từ chối chuyển sang `failed` với lý do
  rõ ràng, và người dùng có thể đổi model rồi thử lại. Với Sonnet và Opus, bật `fallbacks: "default"`.
- **Lỗi**: phân loại theo class và mã lỗi, không so chuỗi thông báo.

| Tình huống | Xử lý |
|---|---|
| 401, 403 | Dừng hàng đợi: lỗi xác thực |
| 404 với model đã chọn | Dừng hàng đợi: model không dùng được, gợi ý đổi model |
| 402, hoặc 429 có `enforced_spend_limit_reached` | Dừng hàng đợi: hết credit, gợi ý Claude Code |
| 429 khác, 5xx, lỗi mạng | SDK tự thử lại; vẫn lỗi thì chờ theo hạn mức trong [contracts/connectors.md](./contracts/connectors.md), quá hạn mức thì dừng hàng đợi |
| `schema_enforcement_failed`, `max_tokens`, sai schema | Thử lại một lần, sau đó đánh dấu bài lỗi |
| `refusal` | Đánh dấu bài lỗi, không thử lại |

- **Kiểm tra kết nối**: gửi một yêu cầu thật rất ngắn, vì chỉ cách này mới phát hiện hết credit.

### Claude Code

- **Decision**: chạy file `claude.exe` người dùng đã cài, không qua shell, từ một thư mục tạm rỗng, bài viết đưa
  qua stdin. Lệnh cụ thể ở [contracts/connectors.md](./contracts/connectors.md).
- **Cách ly**: không cấp công cụ nào, bỏ qua MCP, settings, hook và CLAUDE.md của người dùng. Không dùng
  `--bare` vì chế độ đó không đọc đăng nhập subscription.
- **Biến môi trường**: bỏ `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` và `CLAUDE_CODE_OAUTH_TOKEN` khỏi tiến
  trình con, vì chúng được ưu tiên hơn đăng nhập của người dùng.
- **Kiểm tra sẵn sàng**: `claude auth status --json`, exit code 0 là đã đăng nhập. Ứng dụng chỉ đọc `loggedIn`
  và `authMethod`; output còn chứa email và tổ chức nên không được ghi log.
- **Kết quả**: xét `is_error` trước, rồi mới đọc `structured_output`. `subtype` có thể vẫn là `success` khi lỗi.

### Điều khoản sử dụng Claude Code

[Trang pháp lý](https://code.claude.com/docs/en/legal-and-compliance.md) không cho phép ứng dụng bên thứ ba
cung cấp đăng nhập Claude.ai, chuyển yêu cầu qua credential của gói thuê bao thay người dùng, hoặc giữ
credential. Trang này cũng nói các quy tắc đó không ngăn người dùng tự đăng nhập vào bản Claude Code nguyên gốc.

Thiết kế này chỉ gọi bản nguyên gốc do người dùng tự cài và đăng nhập, không chạm tới credential. Tài liệu
không nói rõ trường hợp một ứng dụng khác điều khiển phiên đó, nên đây là **vùng chưa rõ**. Kết luận: dùng cá
nhân trong MVP; phải có xác nhận bằng văn bản của Anthropic trước khi phát hành cho người khác.

## R9. Bảo mật Renderer

- **Decision**: giao diện phục vụ qua protocol riêng `app://` thay cho `file://`; CSP `default-src 'self'`; cửa
  sổ giao diện chặn mọi điều hướng, cửa sổ tải trang ngoài chỉ cho điều hướng `http` và `https`, cả hai chặn cửa sổ mới; kiểm tra `senderFrame` của mọi IPC; từ chối mọi yêu cầu quyền ở partition
  `persist:articles`; chặn tải file xuống; tắt fuse `runAsNode` và `nodeCliInspect` khi đóng gói.
- **Rationale**: theo hướng dẫn bảo mật chính thức của Electron và Nguyên tắc II.
- URL bài viết chỉ được là `http` hoặc `https`. Địa chỉ nội bộ bị từ chối, trừ khi feed của bài cũng ở cùng host.
  Dịch vụ nội dung quyết định ngoại lệ vì chỉ nơi đó biết host của feed; partition áp dụng bộ lọc cho mọi request, kể
  cả sau chuyển hướng.

## R10. Kiểm thử và đóng gói

- **Decision**: Vitest và Playwright; server HTTP cục bộ giả lập feed, trang báo và trang chặn; connector LLM giả
  cho test tự động. electron-builder 26.18.0 tạo bộ cài NSIS theo người dùng, không cần admin, và đặt fuse
  qua khóa cấu hình `electronFuses` có sẵn.
- CI chạy trên `windows-latest`. Máy chủ CI không phải Windows 11, nên crawl nền và gỡ cài đặt vẫn cần kiểm
  tra thủ công.
- Bộ cài chưa ký số sẽ bị SmartScreen cảnh báo. Ký số nằm ngoài phạm vi MVP.

## Cần kiểm chứng trên Windows 11

Đây là việc đầu tiên khi triển khai, vì chưa thể kiểm tra trên máy Linux.

| # | Giả định | Nếu sai |
|---|---|---|
| V1 | Tài khoản thường tạo, chạy và xóa được task bằng XML mà không cần admin. Tài liệu Microsoft có đoạn nói chỉ Administrators mới lập lịch được. | Dùng mục khởi động cùng Windows (`setLoginItemSettings`) với tiến trình nền thường trú |
| V2 | `claude -p` trả `structured_output` khi tắt hết công cụ, và vẫn dùng đăng nhập thuê bao với bộ cờ cách ly đã chọn | Bỏ `--json-schema`, yêu cầu JSON trong prompt rồi kiểm tra bằng Zod |
| V3 | Tiến trình do Task Scheduler gọi giải mã được API key và mở được cửa sổ ẩn | Crawl nền chỉ dùng bước tải đơn giản, hoặc hoãn tóm tắt tới khi mở ứng dụng |

### Kết quả (2026-12-31)

Cả ba giả định **đúng**, không cần phương án dự phòng. Máy thử: Windows 11 Enterprise 10.0.28000, tài khoản không
thuộc nhóm Administrators, người dùng đang đăng nhập. Script thử nằm ở `spikes/windows/` tại commit `b3f14bd`.

**V1 — đạt.** `schtasks /create /xml`, `/run` và `/delete` đều thành công mà không cần admin, kể cả tạo folder
`SignalDesk\`. Trigger theo thời gian tự nổ đúng giờ. Các thiết lập trong
[contracts/background-run.md](./contracts/background-run.md) được giữ nguyên.

**V2 — đạt.** Claude Code 2.1.358, `claude-haiku-5-5`, effort `high`, đã bỏ ba biến credential. Exit code 0,
`is_error: false`, `structured_output` đủ các trường của schema, `authMethod` là `claude.ai`, thư mục làm việc vẫn
rỗng sau khi chạy. `num_turns` là 2; mất 3,5 giây. Máy không có managed settings.

**V3 — đạt.** Tiến trình do task gọi giải mã được chuỗi mã hóa bằng `safeStorage.encryptStringAsync` và mở được
cửa sổ ẩn có chạy script, với `contextIsolation: true`, `nodeIntegration: false`. Thử bằng `electron.exe` 45.8.3
chưa đóng gói; bản đóng gói và trường hợp ngủ máy kiểm tra ở T097.

**Phát hiện khi thử, cần tính đến khi hiện thực:**

- `app.exit()` không ghi file `Local State`. Gọi ngay sau lần mã hóa đầu tiên thì khóa của `safeStorage` bị mất và
  không giải mã lại được. Thoát bằng `app.quit()` sau khi đã ghi dữ liệu (T055, T091).
- Task mặc định có `Priority` 7 nên tiến trình chạy ở mức below normal, kể cả khi sau đó nó mở giao diện. Đã chọn
  4 (class `NORMAL`, I/O và memory priority thường), ghi trong contracts/background-run.md.
- `claude --help` không liệt kê `--system-prompt-file` dù cờ này chạy được, nên không dùng output của `--help` để
  kết luận thiếu cờ này (T079).
