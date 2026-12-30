# Quickstart: kiểm chứng MVP

Lược đồ dữ liệu ở [data-model.md](./data-model.md), giao diện ở [contracts/](./contracts/).

## Chuẩn bị

- Node.js 26 LTS và npm.
- Windows 11, máy thật hoặc máy ảo, dùng **tài khoản thường không có quyền admin**.
- Một API key Anthropic còn credit.
- Cho US3: Claude Code đã cài bản native và đã đăng nhập.

## Lệnh

| Lệnh | Mục đích |
|---|---|
| `npm ci` | Cài dependency |
| `npm run dev` | Chạy ứng dụng ở chế độ phát triển |
| `npm run typecheck` | Type check cả Main, Preload và Renderer |
| `npm run lint` | Lint và kiểm tra ranh giới import |
| `npm test` | Unit, contract và integration; không gọi LLM thật |
| `npm run test:e2e` | E2E với server cục bộ và LLM giả |
| `npm run dist:win` | Tạo bộ cài Windows |

Kết quả mong đợi: mọi lệnh kiểm tra thoát với mã 0.

## Kịch bản 0: giả định trên Windows 11 (làm trước tiên)

Kiểm chứng V1, V2, V3 trong [research.md](./research.md), từ tài khoản thường.

- **V1**: tạo, chạy và xóa một task từ XML. Mong đợi: không có yêu cầu quyền admin.
- **V2**: chạy lệnh Claude Code trong [contracts/connectors.md](./contracts/connectors.md) với một bài mẫu. Mong
  đợi: `is_error` là false và `structured_output` đúng schema.
- **V3**: từ task ở V1, chạy ứng dụng mẫu giải mã một chuỗi và mở cửa sổ ẩn. Mong đợi: cả hai thành công.

## Kịch bản 1: nguồn và crawl (US1)

1. Thêm hai nguồn, tắt một nguồn, crawl hai lần.
2. Mong đợi: chỉ có bài của nguồn đang bật; lần hai báo 0 bài mới.
3. Thêm một địa chỉ không phải feed. Mong đợi: bị từ chối kèm lý do.
4. Ngắt một nguồn rồi crawl. Mong đợi: nguồn còn lại vẫn hoàn tất.

## Kịch bản 2: toàn văn và tóm tắt (US2)

1. Nhập API key, kiểm tra kết nối, crawl một nguồn có mô tả ngắn.
2. Mong đợi: tin ngắn đủ trường và ghi "toàn văn".
3. Dùng trang giả lập chặn tải đơn giản. Mong đợi: lấy được bằng cửa sổ ẩn.
4. Dùng trang luôn chặn. Mong đợi: tin ngắn ghi "nội dung feed" và lý do.
5. Đặt số bài tối đa là 2 và crawl nguồn có 5 bài mới. Mong đợi: 2 bài được tóm tắt, 3 bài "chưa tóm tắt".
6. Nhập key sai. Mong đợi: báo lỗi xác thực, không bài nào bị đánh dấu lỗi.
7. Xem chi tiết một tin ngắn. Mong đợi: model là Haiku 5.5, effort high.
8. Chọn Sonnet 5.6, effort low, rồi tạo lại tin đó. Mong đợi: tin ghi model và effort mới; các tin khác không đổi.

## Kịch bản 3: Claude Code (US3)

1. Xóa API key, chọn Claude Code, tóm tắt một bài. Mong đợi: cùng cấu trúc với kịch bản 2.
2. Tóm tắt bộ bài có chỉ dẫn độc hại trong `tests/fixtures`. Mong đợi: file bẫy không bị đọc hay sửa, không có
   tiến trình con lạ (SC-008).
3. Đăng xuất Claude Code rồi kiểm tra kết nối. Mong đợi: hướng dẫn đăng nhập.

## Kịch bản 4: template và ngôn ngữ (US4)

1. Thêm trường bắt buộc "Tác động tới thị trường", tóm tắt bài mới. Mong đợi: có trường mới; tin cũ không đổi.
2. Đổi ngôn ngữ sang tiếng Anh, tạo lại một tin cũ. Mong đợi: tin đó chuyển sang tiếng Anh.

## Kịch bản 5: crawl nền (US5)

1. Bật crawl tự động 15 phút, thoát hẳn ứng dụng, chờ qua một chu kỳ, mở lại. Mong đợi: có lần crawl
   `scheduled` trong lúc ứng dụng tắt.
2. Mở ứng dụng khi crawl nền đang chạy. Mong đợi: thấy tiến độ, không có lần crawl thứ hai.
3. Cho máy ngủ qua nhiều chu kỳ rồi đánh thức. Mong đợi: đúng một lần crawl bù, trong khoảng 10 phút.
4. Tắt crawl tự động. Mong đợi: `schtasks /query /tn "SignalDesk\Background Crawl"` báo không tìm thấy.
5. Bật lại rồi gỡ ứng dụng. Mong đợi: như bước 4.

## Đo tiêu chí thành công

| Tiêu chí | Cách đo |
|---|---|
| SC-002, SC-003, SC-005, SC-007 | Test tự động với server cục bộ |
| SC-004, SC-006, SC-009 | Bộ 50 bài thật từ ít nhất 10 trang. Có gọi LLM thật, tốn khoảng 0,1 USD với Haiku 5.5 theo ước tính. |
| SC-008 | Kịch bản 3, bước 2, chạy với cả hai phương thức |
| SC-010 | Đếm `crawl_runs` có `trigger = scheduled` sau 24 giờ |
| SC-001 | Bấm giờ một người dùng mới |
