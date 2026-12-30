# Contract: Chạy nền

## Dòng lệnh

| Lệnh | Hành vi |
|---|---|
| `SignalDesk.exe` | Mở giao diện, hoặc đưa cửa sổ đang có lên trước |
| `SignalDesk.exe --background-crawl` | Crawl và tóm tắt không mở cửa sổ, rồi thoát |

Mã thoát của chế độ nền: `0` hoàn tất, kể cả khi có nguồn lỗi; `1` lỗi không chạy được.

## Khi đã có tiến trình đang chạy

| Đang chạy | Lệnh mới | Kết quả |
|---|---|---|
| Giao diện | `--background-crawl` | Tiến trình đang chạy thực hiện crawl theo lịch; lệnh mới thoát ngay |
| Crawl nền | mở ứng dụng | Tiến trình nền mở cửa sổ và hiển thị tiến độ |
| Bất kỳ lần crawl nào | yêu cầu crawl khác | Bỏ qua; crawl thủ công trả `CRAWL_RUNNING` |

- Đóng cửa sổ khi đang crawl theo lịch: việc crawl chạy tiếp rồi tiến trình thoát.
- Đóng cửa sổ khi đang crawl thủ công: dừng, bài dở dang về `pending`.
- Chế độ nền không bao giờ mở cửa sổ xác minh hay hộp thoại. Lỗi được ghi vào `crawl_runs`.
- Nếu `schedule.enabled` là false khi được gọi, tiến trình gỡ task và thoát.

## Task trong Windows Task Scheduler

Tạo bằng `schtasks /create /xml <file> /tn "SignalDesk\Background Crawl" /f`, xóa bằng `schtasks /delete`. XML là
cần thiết vì `schtasks` không có cờ cho một số thiết lập dưới đây.

| Thiết lập | Giá trị | Lý do |
|---|---|---|
| Trigger | theo thời gian, lặp vô hạn theo chu kỳ đã chọn | FR-006 |
| `LogonType` | `InteractiveToken` | chạy khi người dùng đã đăng nhập; không lưu mật khẩu |
| `RunLevel` | `LeastPrivilege` | không cần admin |
| `StartWhenAvailable` | true | chạy sau khi lỡ lịch, trễ khoảng 10 phút |
| `MultipleInstancesPolicy` | `Parallel` | tiến trình nền có thể đã trở thành giao diện đang mở; `IgnoreNew` sẽ chặn các lần sau |
| `ExecutionTimeLimit` | `PT0S` | không bị dừng khi tiến trình trở thành giao diện |
| `DisallowStartIfOnBatteries`, `StopIfGoingOnBatteries` | false | vẫn chạy trên laptop dùng pin |
| `WakeToRun` | false | không đánh thức máy |

Task được ghi lại khi đổi chu kỳ và khi đường dẫn ứng dụng thay đổi sau cập nhật.

## Gỡ bỏ

- Tắt crawl tự động: xóa task ngay; nếu xóa thất bại, giữ cài đặt cũ và báo `SCHEDULER_FAILED`.
- Gỡ ứng dụng: script NSIS xóa task. Khi cập nhật phiên bản, task được giữ.
