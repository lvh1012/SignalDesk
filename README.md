# SignalDesk

Ứng dụng desktop cho Windows 11: đọc các nguồn RSS và Atom, chống trùng bài, lấy toàn văn từ trang gốc và dùng
Claude tóm tắt mỗi bài thành một tin ngắn theo mẫu của bạn.

## Cài đặt

Chưa có bản phát hành sẵn, nên tạo bộ cài từ mã nguồn. Cần Node.js 26 trở lên.

```powershell
npm ci
npm run dist:win
```

Chạy `dist\SignalDesk Setup <phiên bản>.exe`. Bộ cài chỉ cài cho người dùng hiện tại, không cần quyền admin.

**Cảnh báo SmartScreen**: bộ cài chưa được ký số, nên Windows có thể hiện “Windows protected your PC”. Nếu bạn
tự tạo bộ cài từ mã nguồn này, bấm **More info** rồi **Run anyway**. Không làm vậy với file nhận từ nguồn bạn
không tin.

## Cấu hình LLM

Mở màn hình **Cài đặt** và chọn một phương thức. Khi tóm tắt, tiêu đề, tên nguồn, thời điểm đăng và nội dung bài
viết được gửi tới Anthropic.

| Phương thức | Cần có | Tính vào |
|---|---|---|
| Anthropic API key | API key còn credit | Credit API |
| Claude Code | `claude.exe` bản native, đã đăng nhập | Hạn mức gói Claude của bạn |

- **API key**: dán key rồi bấm **Lưu key**. Key được mã hóa trên máy và không hiển thị lại đầy đủ.
- **Claude Code**: cài bản native, đăng nhập bằng `claude auth login`, chọn “Claude Code” rồi bấm **Kiểm tra kết
  nối**. Ứng dụng tìm `claude.exe` trong `%USERPROFILE%\.local\bin` và trong `PATH`.

Ứng dụng không tự đổi phương thức khi phương thức đang dùng hết credit hoặc hạn mức.

Model mặc định là Haiku 5.5, effort `high`. Ước tính chi phí qua API với giả định 3.500 token vào và 2.500 token
ra mỗi bài (chưa đo thực tế):

| Model | Mỗi bài |
|---|---|
| Haiku 5.5 | 0,0016 USD |
| Sonnet 5.6 | 0,032 USD |
| Opus 5.6 | 0,064 USD |

Anthropic lưu dữ liệu gửi tới Opus 5.6 trong 30 ngày.

### Điều khoản khi dùng Claude Code

SignalDesk chỉ gọi bản Claude Code gốc mà bạn tự cài và đăng nhập, không đọc hay giữ thông tin đăng nhập. Tuy
vậy, [trang pháp lý của Claude Code](https://code.claude.com/docs/en/legal-and-compliance.md) không nói rõ
trường hợp một ứng dụng khác điều khiển phiên đăng nhập của bạn. Vì vậy phương thức này **chỉ dành cho dùng cá
nhân**; phải có xác nhận bằng văn bản của Anthropic trước khi phát hành cho người khác.

## Crawl nền

Bật ở **Cài đặt → Crawl tự động**, chu kỳ từ 15 đến 1440 phút. SignalDesk tạo task
`SignalDesk\Background Crawl` trong Windows Task Scheduler, nên vẫn crawl khi bạn đã thoát ứng dụng.

- Chỉ chạy khi bạn đã đăng nhập Windows. Không đánh thức máy đang ngủ; lần bị lỡ được chạy bù sau đó.
- Nếu tự động tóm tắt đang bật, mỗi lần crawl gọi LLM cho tối đa số bài bạn đặt (mặc định 20). Với API key, chi
  phí này phát sinh cả khi bạn không mở ứng dụng.
- Lỗi của lần chạy nền hiện ở màn hình **Tin** khi bạn mở lại.
- Tắt crawl tự động hoặc gỡ ứng dụng thì task được xóa.

## Giới hạn của việc lấy toàn văn

Ứng dụng tải trang gốc, nếu cần thì mở trong một cửa sổ ẩn có chạy script. Không phải trang nào cũng lấy được:

- Không vượt paywall, đăng nhập hay CAPTCHA. Với trang đòi xác minh, bạn có thể bấm **Xác minh trong ứng dụng**
  và tự làm trong cửa sổ hiện ra.
- Khi không lấy được, tin ngắn được tạo từ nội dung có trong feed và ghi rõ như vậy. Nội dung quá ngắn thì bài
  không được tóm tắt.
- Mỗi trang nhận tối đa một yêu cầu mỗi 2 giây. Sau 3 lần bị chặn liên tiếp, ứng dụng ngừng tải trang đó 6 giờ.
- Địa chỉ trong mạng nội bộ bị từ chối, trừ khi feed của bài ở cùng địa chỉ.
- Bài dài hơn 60.000 ký tự chỉ được tóm tắt phần đầu.

Bạn chịu trách nhiệm về quyền dùng nội dung từ các nguồn mình thêm.

## Dữ liệu

Database và log nằm trong `%APPDATA%\SignalDesk`. Gỡ ứng dụng không xóa thư mục này.

## Phát triển

```powershell
npm ci
npx install-electron   # Electron không tự tải lúc cài dependency
npm run dev
```

| Lệnh | Mục đích |
|---|---|
| `npm run typecheck` | Type check Main, Preload, Renderer và test |
| `npm run lint` | Lint và kiểm tra ranh giới import |
| `npm test` | Unit, contract và integration test |
| `npm run test:e2e` | E2E với server cục bộ và LLM giả |

Hai script đo trong `tests/manual/` không chạy trong CI vì dùng trang thật hoặc LLM thật:

```powershell
npm run build
node tests/manual/measure-quality.ts nguon.json   # tỷ lệ lấy được toàn văn; không gọi LLM
node tests/manual/injection.ts                    # chỉ dẫn độc hại trong bài; gọi LLM thật
```

`nguon.json` có dạng `{"rss": [{"url": "https://…"}]}`. Đặt biến `SIGNALDESK_TEST_API_KEY` để
`measure-quality.ts` đo thêm chất lượng tin ngắn và chi phí; việc này gọi LLM thật.

Tài liệu thiết kế nằm trong [specs/001-rss-news-digest](specs/001-rss-news-digest/).
