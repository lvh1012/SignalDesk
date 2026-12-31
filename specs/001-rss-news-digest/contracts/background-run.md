# Contract: Chạy nền

## Dòng lệnh

| Lệnh | Hành vi |
|---|---|
| `SignalDesk.exe` | Mở giao diện, hoặc đưa cửa sổ đang có lên trước |
| `SignalDesk.exe --background-crawl` | Crawl và tóm tắt không mở cửa sổ, rồi thoát |

Mã thoát của chế độ nền: `0` hoàn tất, kể cả khi có nguồn lỗi; `1` lỗi không chạy được.

## Crawl và tóm tắt là hai việc tách biệt

- **Crawl** giữ khóa từ lúc bắt đầu tới khi đọc xong các feed, rồi nhả khóa.
- **Tóm tắt** gồm lấy toàn văn và gọi LLM, chạy trong một hàng đợi duy nhất. Lần crawl mới chỉ thêm bài vào hàng đợi
  này, không chờ nó xong.
- Mỗi bài trong hàng đợi mang nguồn gốc `scheduled` (từ crawl theo lịch) hoặc `manual` (mọi trường hợp khác).
- Tiến trình nền thoát khi không còn crawl đang chạy và hàng đợi đã rỗng hoặc đã dừng.

## Khi đã có tiến trình đang chạy

| Đang chạy | Lệnh mới | Kết quả |
|---|---|---|
| Giao diện | `--background-crawl` | Tiến trình đang chạy thực hiện crawl theo lịch; lệnh mới thoát ngay |
| Crawl nền | mở ứng dụng | Tiến trình nền mở cửa sổ và hiển thị tiến độ |
| Crawl đang đọc feed | yêu cầu crawl khác | Bỏ qua; crawl thủ công trả `CRAWL_RUNNING` |
| Chỉ còn hàng đợi tóm tắt | yêu cầu crawl khác | Crawl bình thường; bài mới nối vào hàng đợi |

- Đóng cửa sổ khi có việc `scheduled`: crawl theo lịch và các bài `scheduled` chạy tiếp rồi tiến trình thoát.
- Đóng cửa sổ khi có việc `manual`: crawl thủ công và các bài `manual` dừng ngay; bài dở dang về trạng thái trước đó.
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
| `ExecutionTimeLimit` | `PT0S` | không bị dừng khi tiến trình trở thành giao diện; thời gian chạy nền được giới hạn bởi hạn mức chờ và timeout của connector |
| `DisallowStartIfOnBatteries`, `StopIfGoingOnBatteries` | false | vẫn chạy trên laptop dùng pin |
| `WakeToRun` | false | không đánh thức máy |
| `Priority` | 4 | mặc định 7 chạy below normal, làm giao diện chậm khi tiến trình nền mở cửa sổ |

Task được ghi lại khi đổi chu kỳ và khi đường dẫn ứng dụng thay đổi sau cập nhật. Đường dẫn được so lúc mở giao
diện, với giá trị đã lưu khi tạo task. XML không ghi `UserId`: Task Scheduler điền tài khoản đang tạo task.

## Gỡ bỏ

- Tắt crawl tự động: xóa task ngay; nếu xóa thất bại, giữ cài đặt cũ và báo `SCHEDULER_FAILED`.
- Gỡ ứng dụng: script NSIS xóa task. Khi cập nhật phiên bản, task được giữ.
