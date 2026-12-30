# Feature Specification: Crawl tin RSS và tóm tắt bằng LLM (MVP)

**Feature Branch**: `001-rss-news-digest`

**Created**: 2026-12-30

**Status**: Draft

**Input**: User description: "Xây dựng MVP cho ứng dụng desktop crawl tin tức và tóm tắt bằng LLM:

- Người dùng có thể thêm, sửa, xóa, bật/tắt các nguồn RSS
- Hệ thống tự động hoặc cho phép nhấn tay để crawl dữ liệu từ các nguồn RSS đã bật.
- Chống trùng lặp (deduplication) dựa trên URL gốc hoặc GUID của bài viết trước khi gửi sang LLM.
- Gọi LLM model (thông qua API key, nếu account không hỗ trợ gọi API credit cần support để gọi đến claude code headless) để chuyển nội dung thô thành 1 tin ngắn có cấu trúc
- Cấu trúc tin ngắn theo template, có thể được cung cấp cho LLM để tạo đúng nhu cầu"

## Clarifications

### Session 2026-12-30

- Q: Lấy nội dung thô từ đâu? → A: Mở trang gốc lấy toàn văn, có cơ chế vượt qua lớp phát hiện bot; không
  được thì dùng nội dung trong feed.
- Q: Hỗ trợ nhà cung cấp LLM nào? → A: Chỉ Anthropic, qua hai cách: API key hoặc Claude Code.
- Q: Số bài tối đa có cấu hình được không? → A: Có.
- Q: Ngôn ngữ đầu ra có cấu hình được không? → A: Có.
- Q: Crawl tự động có chạy khi ứng dụng đang tắt không? → A: Có.
- Q: MVP chạy trên hệ điều hành nào? → A: Chỉ Windows 11.
- Q: Dùng model nào để tóm tắt? → A: Người dùng cấu hình được model và mức effort; mặc định Haiku 5.5, effort
  high.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Quản lý nguồn RSS và crawl thủ công (Priority: P1)

Người dùng thêm các nguồn RSS mình quan tâm, nhấn nút crawl và thấy danh sách bài viết mới từ những
nguồn đang bật. Họ có thể sửa, xóa, hoặc tạm tắt một nguồn. Crawl lại nhiều lần không tạo bài trùng.

**Why this priority**: mọi phần còn lại đều cần có nguồn và bài viết. Chỉ riêng phần này đã cho người
dùng một trình đọc tin gộp từ nhiều nguồn.

**Independent Test**: thêm hai nguồn, tắt một nguồn, nhấn crawl hai lần. Danh sách chỉ có bài của
nguồn đang bật và không có bài nào xuất hiện hai lần. Không cần cấu hình LLM.

**Acceptance Scenarios**:

1. **Given** chưa có nguồn nào, **When** người dùng thêm một địa chỉ RSS hợp lệ, **Then** nguồn xuất
   hiện trong danh sách ở trạng thái bật, với tên lấy từ feed nếu người dùng không tự đặt.
2. **Given** người dùng nhập một địa chỉ không phải feed RSS, **When** họ lưu, **Then** hệ thống không
   lưu nguồn và cho biết lý do.
3. **Given** địa chỉ RSS đã có trong danh sách, **When** người dùng thêm lại địa chỉ đó, **Then** hệ
   thống từ chối và chỉ ra nguồn đang có.
4. **Given** có nguồn A đang bật và nguồn B đang tắt, **When** người dùng nhấn crawl, **Then** chỉ bài
   của nguồn A được lấy về.
5. **Given** vừa crawl xong và feed chưa có bài mới, **When** người dùng crawl lại, **Then** không có
   bài nào được thêm và kết quả báo 0 bài mới.
6. **Given** hai nguồn cùng dẫn tới một URL bài gốc, **When** cả hai được crawl, **Then** danh sách chỉ
   có một bài.
7. **Given** một nguồn bị lỗi mạng, **When** crawl nhiều nguồn, **Then** các nguồn khác vẫn hoàn tất và
   nguồn lỗi hiển thị lý do.
8. **Given** một nguồn đã có bài viết, **When** người dùng xóa nguồn và xác nhận, **Then** nguồn không
   còn được crawl, còn bài viết và tin ngắn đã có vẫn được giữ.

---

### User Story 2 - Tóm tắt bài viết thành tin ngắn có cấu trúc (Priority: P1)

Người dùng nhập API key một lần. Sau mỗi lần crawl, hệ thống mở trang gốc của bài mới để lấy toàn văn,
rồi chuyển thành tin ngắn theo template mặc định và ngôn ngữ đã chọn. Người dùng nắm nội dung mà không
phải mở từng bài.

**Why this priority**: đây là giá trị cốt lõi của sản phẩm so với một trình đọc RSS thông thường.

**Independent Test**: với một API key hợp lệ và vài bài đã crawl, chạy tóm tắt. Mỗi tin ngắn có đủ các
trường bắt buộc của template mặc định và có liên kết về bài gốc.

**Acceptance Scenarios**:

1. **Given** đã có API key hợp lệ, **When** crawl tìm thấy bài mới, **Then** các bài đó được tóm tắt mà
   không cần thao tác thêm, và mỗi tin ngắn có đủ trường bắt buộc.
2. **Given** một bài đã có tin ngắn, **When** bài đó xuất hiện lại trong lần crawl sau, **Then** bài
   không được gửi sang LLM lần nữa.
3. **Given** chưa cấu hình LLM, **When** người dùng crawl, **Then** bài vẫn được lưu ở trạng thái "chưa
   tóm tắt" và ứng dụng hướng dẫn cách cấu hình.
4. **Given** API key sai hoặc hết hạn, **When** người dùng kiểm tra kết nối, **Then** hệ thống báo đúng
   nguyên nhân và không gửi bài viết nào.
5. **Given** một bài tóm tắt thất bại, **When** người dùng nhấn thử lại, **Then** chỉ bài đó được gửi
   lại.
6. **Given** số bài mới vượt giới hạn tóm tắt tự động, **When** crawl xong, **Then** các bài mới nhất
   được tóm tắt tới mức giới hạn, phần còn lại ở trạng thái "chưa tóm tắt" và có thể chạy thủ công.
7. **Given** feed chỉ có một câu mô tả và trang gốc đọc được, **When** bài được tóm tắt, **Then** tin ngắn
   dựa trên toàn văn của trang gốc.
8. **Given** một trang từ chối yêu cầu tải đơn giản nhưng mở được bằng trình duyệt, **When** hệ thống lấy
   nội dung, **Then** hệ thống tự chuyển sang tải như trình duyệt và lấy được toàn văn.
9. **Given** không lấy được toàn văn bằng mọi cách, **When** bài được tóm tắt, **Then** hệ thống dùng nội
   dung trong feed và tin ngắn ghi rõ điều này.
10. **Given** một trang yêu cầu người dùng xác minh, **When** người dùng mở trang đó từ ứng dụng, tự xác
    minh rồi chọn lấy lại, **Then** hệ thống lấy được toàn văn và tạo lại tin ngắn.
11. **Given** ngôn ngữ đầu ra là tiếng Anh, **When** một bài tiếng Việt được tóm tắt, **Then** tin ngắn
    viết bằng tiếng Anh.
12. **Given** người dùng chưa đổi cấu hình, **When** một bài được tóm tắt, **Then** hệ thống dùng Haiku 5.5 với
    effort high; **When** họ chọn model hoặc effort khác, **Then** các tin ngắn tạo sau đó dùng lựa chọn mới.

---

### User Story 3 - Dùng Claude Code khi tài khoản không có API credit (Priority: P2)

Người dùng có tài khoản Claude dùng được Claude Code nhưng không có API credit. Họ chọn Claude Code làm
phương thức gọi LLM và nhận tin ngắn giống như khi dùng API key.

**Why this priority**: mở sản phẩm cho nhóm người dùng không gọi được API, nhưng chỉ có ý nghĩa khi
luồng tóm tắt ở Story 2 đã hoạt động.

**Independent Test**: trên máy đã cài và đăng nhập Claude Code, không nhập API key, chọn phương thức
Claude Code và tóm tắt một bài. Kết quả có cùng cấu trúc với phương thức API key.

**Acceptance Scenarios**:

1. **Given** Claude Code đã cài và đăng nhập, **When** người dùng chọn phương thức này và kiểm tra kết
   nối, **Then** hệ thống báo sẵn sàng.
2. **Given** Claude Code chưa cài hoặc chưa đăng nhập, **When** người dùng kiểm tra kết nối, **Then** hệ
   thống cho biết thiếu bước nào và cách khắc phục.
3. **Given** đang dùng API key và tài khoản hết credit, **When** tóm tắt thất bại vì lý do này, **Then**
   hệ thống dừng hàng đợi, nêu nguyên nhân và gợi ý chuyển sang Claude Code, nhưng không tự chuyển.
4. **Given** một bài viết chứa câu lệnh yêu cầu LLM đọc file hoặc chạy lệnh, **When** bài được tóm tắt
   qua Claude Code, **Then** không có file nào bị đọc hay sửa và không có lệnh nào được chạy.

---

### User Story 4 - Tùy chỉnh template tin ngắn (Priority: P2)

Người dùng định nghĩa tin ngắn gồm những trường nào và hướng dẫn cho từng trường, ví dụ thêm "Tác động
tới thị trường", để kết quả đúng nhu cầu riêng.

**Why this priority**: template mặc định đủ để dùng ngay, còn tùy chỉnh giúp sản phẩm phù hợp với từng
mục đích.

**Independent Test**: thêm một trường bắt buộc vào template rồi tóm tắt một bài. Tin ngắn mới có trường
đó với nội dung theo hướng dẫn đã nhập.

**Acceptance Scenarios**:

1. **Given** template mặc định, **When** người dùng thêm trường có tên và hướng dẫn rồi lưu, **Then** tin
   ngắn tạo sau đó có trường này.
2. **Given** đã có tin ngắn theo template cũ, **When** template thay đổi, **Then** tin cũ giữ nguyên và
   vẫn hiển thị đúng.
3. **Given** một tin ngắn cũ, **When** người dùng chọn tạo lại, **Then** tin được thay bằng bản theo
   template hiện tại; nếu tạo lại thất bại, bản cũ được giữ.
4. **Given** template không có trường nào hoặc có hai trường trùng tên, **When** người dùng lưu, **Then**
   hệ thống từ chối và chỉ ra lỗi.
5. **Given** template đã bị sửa, **When** người dùng chọn khôi phục mặc định và xác nhận, **Then**
   template trở về nội dung ban đầu.

---

### User Story 5 - Crawl tự động theo lịch (Priority: P3)

Người dùng bật crawl tự động và chọn chu kỳ. Việc crawl và tóm tắt vẫn diễn ra khi ứng dụng đã tắt, nên
khi mở ứng dụng, tin mới đã sẵn sàng.

**Why this priority**: tăng tiện lợi, nhưng crawl thủ công đã bảo đảm luồng chính hoạt động.

**Independent Test**: đặt chu kỳ ngắn nhất, thoát hẳn ứng dụng, chờ qua một chu kỳ rồi mở lại. Bài mới và
tin ngắn đã có sẵn, với thời điểm crawl nằm trong lúc ứng dụng tắt.

**Acceptance Scenarios**:

1. **Given** crawl tự động đang bật, **When** đến chu kỳ, **Then** các nguồn đang bật được crawl mà không
   cần thao tác.
2. **Given** một lần crawl đang chạy, **When** đến chu kỳ hoặc người dùng nhấn crawl, **Then** không có
   lần crawl thứ hai chạy song song.
3. **Given** crawl tự động đang bật và ứng dụng đã thoát hẳn, **When** đến chu kỳ và máy đang hoạt động,
   **Then** việc crawl và tóm tắt vẫn chạy mà không mở cửa sổ ứng dụng.
4. **Given** máy đã tắt hoặc ngủ qua nhiều chu kỳ, **When** máy hoạt động lại, **Then** hệ thống crawl một
   lần, không chạy bù từng chu kỳ đã lỡ.
5. **Given** crawl tự động đang tắt, **When** thời gian trôi qua, **Then** không có lần crawl nào tự chạy
   và không còn tiến trình hay lịch chạy nền nào của ứng dụng trên máy.
6. **Given** một lần crawl nền đang chạy, **When** người dùng mở ứng dụng, **Then** ứng dụng hiển thị tiến
   độ của lần crawl đó.
7. **Given** crawl nền gặp lỗi, **When** người dùng mở ứng dụng, **Then** họ thấy lỗi và thời điểm xảy ra.

### Edge Cases

- **Bài không có GUID**: dùng URL gốc để chống trùng. Nếu thiếu cả hai, bài bị bỏ qua và được tính trong
  kết quả crawl.
- **Cùng bài nhưng URL khác tham số theo dõi hoặc phần neo (`#`)**: được coi là một bài.
- **Hai nguồn khác nhau dùng chung một giá trị GUID cho hai bài khác nhau**: vẫn là hai bài.
- **Bài đã lưu được nguồn cập nhật nội dung**: không tự tóm tắt lại; người dùng có thể tạo lại thủ công.
- **Feed sai định dạng một phần**: các bài đọc được vẫn được lấy; nguồn hiển thị cảnh báo.
- **Bài không có nội dung hoặc quá ngắn để tóm tắt**: không gửi sang LLM, và trạng thái nêu rõ lý do.
- **Bài quá dài so với giới hạn của LLM**: nội dung bị cắt bớt và tin ngắn ghi chú việc này.
- **LLM trả về sai cấu trúc**: hệ thống tự thử lại một lần, sau đó đánh dấu lỗi. Kết quả sai cấu trúc
  không được hiển thị như một tin ngắn hoàn chỉnh.
- **LLM báo giới hạn tần suất**: hàng đợi tạm dừng rồi tiếp tục, không đánh dấu lỗi hàng loạt. Nếu vẫn bị giới
  hạn sau tối đa 10 phút chờ, hàng đợi dừng và nêu nguyên nhân.
- **Việc tóm tắt bị ngắt giữa chừng** (thoát ứng dụng, tắt máy, mất điện): bài dở dang quay về "chưa tóm
  tắt" ở lần chạy sau, bài đã xong được giữ.
- **Trang gốc trả về trang chặn bot, trang đồng ý cookie hoặc trang lỗi thay vì bài viết**: không được coi
  là toàn văn và không được gửi sang LLM.
- **Bài có paywall hoặc cần đăng nhập**: dùng nội dung trong feed.
- **Trang gốc yêu cầu xác minh khi đang crawl nền**: không làm phiền người dùng; bài dùng nội dung feed và
  được đánh dấu để lấy lại sau.
- **Đổi ngôn ngữ đầu ra**: chỉ áp dụng cho tin ngắn tạo sau đó; tin cũ giữ nguyên tới khi được tạo lại.
- **Nguồn bị tắt hoặc xóa khi đang crawl**: lần crawl hiện tại được phép hoàn tất cho nguồn đó.

## Requirements *(mandatory)*

### Functional Requirements

**Nguồn RSS**

- **FR-001**: Người dùng MUST thêm, sửa, xóa, bật và tắt được từng nguồn RSS.
- **FR-002**: Hệ thống MUST kiểm tra địa chỉ là feed đọc được trước khi lưu, và MUST từ chối địa chỉ đã
  tồn tại.
- **FR-003**: Hệ thống MUST yêu cầu xác nhận trước khi xóa nguồn, và MUST giữ lại bài viết cùng tin ngắn
  của nguồn đã xóa.
- **FR-004**: Mỗi nguồn MUST hiển thị trạng thái bật/tắt, thời điểm crawl gần nhất, và lỗi hoặc cảnh báo gần
  nhất nếu có.

**Crawl**

- **FR-005**: Người dùng MUST khởi chạy được một lần crawl thủ công cho tất cả nguồn đang bật.
- **FR-006**: Người dùng MUST bật, tắt được crawl tự động và chọn được chu kỳ từ 15 phút đến 24 giờ.
- **FR-007**: Khi crawl tự động đang bật, hệ thống MUST crawl theo lịch, và tóm tắt nếu tự động tóm tắt đang
  bật, kể cả khi ứng dụng đã thoát hẳn, miễn là máy đang hoạt động và người dùng đã đăng nhập hệ điều hành.
- **FR-008**: Khi bật crawl tự động, hệ thống MUST cho người dùng biết ứng dụng sẽ chạy nền. Khi tắt crawl tự
  động hoặc gỡ ứng dụng, hoạt động nền MUST được gỡ bỏ.
- **FR-009**: Hệ thống MUST chỉ crawl nguồn đang bật, và MUST NOT chạy hai lần crawl cùng lúc, kể cả giữa
  lần chạy nền và lần chạy từ ứng dụng.
- **FR-010**: Lỗi ở một nguồn MUST NOT làm dừng việc crawl các nguồn khác.
- **FR-011**: Sau mỗi lần crawl, hệ thống MUST cho biết số bài mới, số bài trùng, số bài bị bỏ qua và các
  nguồn lỗi. Kết quả của lần crawl nền MUST xem được khi mở ứng dụng.

**Lấy nội dung bài viết**

- **FR-012**: Trước khi tóm tắt một bài, hệ thống MUST thử lấy toàn văn từ trang gốc. Nếu không lấy được, hệ
  thống MUST dùng nội dung trong feed.
- **FR-013**: Khi một trang chặn yêu cầu tải đơn giản, hệ thống MUST tự thử lại bằng cách tải trang như một
  trình duyệt thật, gồm chạy script và giữ cookie phiên của trang đó.
- **FR-014**: Khi một trang yêu cầu xác minh, người dùng MUST mở được trang đó trong ứng dụng, tự xác minh, và
  yêu cầu lấy lại. Phiên đã xác minh MUST được dùng cho các lần sau tới khi hết hạn.
- **FR-015**: Hệ thống MUST giãn cách các yêu cầu tới cùng một website, và MUST tạm ngừng tải từ website đang
  liên tục từ chối thay vì thử lại không giới hạn.
- **FR-016**: Hệ thống MUST tách phần nội dung bài viết khỏi menu, quảng cáo và phần phụ, và MUST nhận ra trang
  chặn hoặc trang lỗi để không coi đó là toàn văn.
- **FR-017**: Mỗi bài MUST cho biết nội dung thô là toàn văn hay nội dung feed, kèm lý do nếu không lấy được
  toàn văn. Người dùng MUST yêu cầu lấy lại toàn văn được cho từng bài. Lấy lại thành công MUST tạo lại tin
  ngắn; lấy lại thất bại MUST giữ nguyên nội dung và tin ngắn đang có.

**Chống trùng lặp**

- **FR-018**: Hệ thống MUST coi một bài là trùng nếu URL gốc đã chuẩn hóa trùng với bài bất kỳ đã lưu,
  hoặc GUID trùng với bài đã lưu của cùng nguồn.
- **FR-019**: Chuẩn hóa URL MUST bỏ phần neo và các tham số theo dõi phổ biến, và MUST giữ các tham số
  xác định bài viết.
- **FR-020**: Kiểm tra trùng MUST hoàn tất trước khi gửi bài sang LLM, và MUST vẫn đúng sau khi khởi động
  lại ứng dụng.

**Tóm tắt bằng LLM**

- **FR-021**: Hệ thống MUST hỗ trợ Anthropic là nhà cung cấp LLM duy nhất, và người dùng MUST chọn được một
  trong hai phương thức: API key, hoặc Claude Code đã cài và đăng nhập trên máy.
- **FR-022**: Người dùng MUST kiểm tra được kết nối của phương thức đã chọn trước khi dùng.
- **FR-023**: Hệ thống MUST tự động tóm tắt bài mới sau khi crawl khi đã có phương thức LLM sẵn sàng.
  Người dùng MUST tắt được việc này.
- **FR-024**: Người dùng MUST cấu hình được số bài tối đa được tự động lấy toàn văn và tóm tắt trong mỗi lần
  crawl, từ 1 đến 200, mặc định 20. Khi vượt giới hạn, bài mới nhất được ưu tiên và phần còn lại được lưu ở
  trạng thái "chưa tóm tắt".
- **FR-025**: Người dùng MUST tóm tắt thủ công được một bài hoặc tất cả bài "chưa tóm tắt", và thử lại
  được bài lỗi.
- **FR-026**: Trước khi chạy "tóm tắt tất cả", hệ thống MUST cho biết số bài sẽ gửi và yêu cầu xác nhận.
- **FR-027**: Mỗi bài MUST có một trạng thái: chưa tóm tắt, đang tóm tắt, đã tóm tắt, lỗi hoặc không đủ
  nội dung.
- **FR-028**: Khi gặp lỗi khiến mọi bài đều thất bại (xác thực, hết credit, phương thức hoặc model không dùng
  được, giới hạn tần suất kéo dài), hệ thống MUST dừng hàng đợi, nêu nguyên nhân và giữ các bài chưa xử lý ở
  trạng thái cũ. Hệ thống MUST NOT tự đổi phương thức LLM.
- **FR-029**: Hai phương thức LLM MUST dùng cùng template và cho tin ngắn có cùng cấu trúc.
- **FR-042**: Người dùng MUST cấu hình được model (Haiku 5.5, Sonnet 5.6 hoặc Opus 5.6) và mức effort (low,
  medium, high, xhigh hoặc max) dùng để tóm tắt. Mặc định là Haiku 5.5 với effort high. Lựa chọn áp dụng cho cả
  hai phương thức LLM.

**Template và tin ngắn**

- **FR-030**: Hệ thống MUST có sẵn template mặc định gồm: tiêu đề, tóm tắt 2–3 câu, 3–5 điểm chính và chủ
  đề.
- **FR-031**: Người dùng MUST thêm, sửa, xóa, sắp xếp được các trường của template. Mỗi trường gồm tên,
  hướng dẫn cho LLM, dạng nội dung (đoạn văn hoặc danh sách) và có bắt buộc hay không.
- **FR-032**: Template MUST có phần hướng dẫn chung áp dụng cho toàn bộ tin ngắn.
- **FR-033**: Người dùng MUST cấu hình được ngôn ngữ đầu ra của tin ngắn, gồm tiếng Việt (mặc định), tiếng Anh
  hoặc ngôn ngữ khác do người dùng nhập, độc lập với ngôn ngữ bài gốc.
- **FR-034**: Hệ thống MUST kiểm tra kết quả của LLM theo template trước khi lưu thành tin ngắn.
- **FR-035**: Thay đổi template, ngôn ngữ đầu ra, model hoặc effort MUST chỉ áp dụng cho tin ngắn tạo sau
  đó. Người dùng MUST tạo lại được một tin ngắn cũ theo thiết lập hiện tại và khôi phục được template mặc định.
- **FR-036**: Mỗi tin ngắn MUST hiển thị nguồn, thời điểm đăng và liên kết mở bài gốc trong trình duyệt.
- **FR-037**: Người dùng MUST xem được danh sách bài từ mới đến cũ, và lọc được theo nguồn và trạng thái.

**Bảo mật và dữ liệu**

- **FR-038**: API key MUST được lưu ở dạng mã hóa trên máy, MUST NOT hiển thị lại đầy đủ và MUST NOT xuất
  hiện trong log hoặc thông báo lỗi. Người dùng MUST xóa được key.
- **FR-039**: Nội dung lấy từ bên ngoài MUST được coi là dữ liệu không đáng tin: MUST NOT chạy mã khi hiển
  thị, và MUST NOT khiến phương thức LLM truy cập file, chạy lệnh hoặc thực hiện hành động nào ngoài việc
  trả về nội dung tin ngắn.
- **FR-040**: Khi cấu hình LLM, hệ thống MUST cho người dùng biết nội dung bài viết sẽ được gửi tới
  Anthropic.
- **FR-041**: Nguồn, bài viết, tin ngắn, template và cài đặt MUST được giữ lại sau khi khởi động lại ứng
  dụng.

### Key Entities *(include if feature involves data)*

- **Nguồn RSS**: một feed người dùng theo dõi. Gồm tên, địa chỉ, trạng thái bật/tắt, thời điểm crawl gần
  nhất, lỗi và cảnh báo gần nhất.
- **Bài viết**: một mục lấy từ nguồn. Gồm GUID, URL gốc, tiêu đề, thời điểm đăng, nội dung thô, loại nội
  dung (toàn văn hay feed) và trạng thái tóm tắt. Thuộc về nguồn đầu tiên tìm thấy nó và giữ tên nguồn kể
  cả khi nguồn đã xóa.
- **Tin ngắn**: kết quả tóm tắt của đúng một bài viết. Gồm nội dung từng trường, cấu trúc template và ngôn
  ngữ lúc tạo, phương thức LLM, model và effort đã dùng, và thời điểm tạo. Mỗi bài có tối đa một tin ngắn hiện hành.
- **Template**: định nghĩa cấu trúc tin ngắn. Gồm hướng dẫn chung và danh sách trường có thứ tự.
- **Lần crawl**: một lượt chạy thủ công, theo lịch khi ứng dụng mở, hoặc chạy nền. Gồm thời điểm, số bài
  mới, trùng, bỏ qua và lỗi theo nguồn.
- **Lịch crawl**: trạng thái bật/tắt và chu kỳ.
- **Cấu hình tóm tắt**: phương thức LLM, model và effort đang chọn, thông tin xác thực nếu có, ngôn ngữ
  đầu ra, bật/tắt tự động tóm tắt và số bài tối đa mỗi lần crawl.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Người dùng mới thêm được nguồn đầu tiên, cấu hình phương thức LLM và đọc được tin ngắn đầu
  tiên trong vòng 5 phút, khi đã có sẵn API key hoặc Claude Code đã đăng nhập.
- **SC-002**: Crawl 20 nguồn đang phản hồi bình thường hoàn tất trong vòng 60 giây, chưa tính thời gian lấy
  toàn văn và tóm tắt.
- **SC-003**: Crawl cùng một tập feed không đổi 10 lần liên tiếp, có khởi động lại ứng dụng ở giữa, tạo ra
  0 bài trùng và 0 lượt tóm tắt lặp lại.
- **SC-004**: Trên một tập 50 bài có đủ nội dung, ít nhất 95% có tin ngắn đủ trường bắt buộc mà người dùng
  không phải thử lại.
- **SC-005**: Khi một nguồn bất kỳ bị lỗi, 100% nguồn còn lại vẫn được crawl đầy đủ.
- **SC-006**: Tin ngắn theo template mặc định dài không quá 200 từ ở ít nhất 95% trường hợp.
- **SC-007**: Trong khi crawl và tóm tắt đang chạy, người dùng vẫn duyệt danh sách và mở tin ngắn với phản
  hồi dưới 1 giây.
- **SC-008**: Với bộ bài viết thử nghiệm có chèn chỉ dẫn độc hại, có 0 trường hợp file bị truy cập hoặc
  lệnh được chạy, ở cả hai phương thức LLM.
- **SC-009**: Trên một tập 50 bài đọc được công khai từ ít nhất 10 trang báo khác nhau, ít nhất 85% lấy được
  toàn văn mà người dùng không phải can thiệp, và 0 trang chặn hoặc trang lỗi bị tóm tắt như bài viết.
- **SC-010**: Trong 24 giờ máy hoạt động liên tục với ứng dụng đã thoát và chu kỳ 60 phút, ít nhất 95% lần
  crawl theo lịch được thực hiện.

## Assumptions

- **Người dùng**: một người dùng trên một máy. Không có tài khoản, đồng bộ hay chia sẻ.
- **Nhà cung cấp LLM**: chỉ Anthropic. Các nhà cung cấp khác nằm ngoài phạm vi, nhưng có thể bổ sung sau
  theo mô hình connector.
- **Chọn phương thức**: người dùng tự chọn giữa API key và Claude Code. Hệ thống không tự chuyển, vì hai
  phương thức tính vào hạn mức khác nhau của người dùng.
- **Template**: MVP có một template dùng chung cho mọi nguồn. Nhiều template hoặc template riêng theo nguồn
  nằm ngoài phạm vi.
- **Số bài tối đa**: là giới hạn chung cho mỗi lần crawl, không tính riêng theo nguồn. Tóm tắt thủ công không
  bị giới hạn này ràng buộc, vì đã có bước xác nhận số bài.
- **Phạm vi một lần crawl**: kết thúc khi đọc xong các feed. Lấy toàn văn và tóm tắt chạy trong một hàng đợi
  riêng, nên không chặn lần crawl kế tiếp.
- **Crawl tự động**: mặc định tắt, chu kỳ gợi ý 60 phút. "Ứng dụng đang tắt" gồm cả thoát hẳn, nhưng không
  gồm khi máy tắt, ngủ hoặc người dùng chưa đăng nhập hệ điều hành.
- **Hệ điều hành**: MVP chỉ hỗ trợ Windows 11. Windows 10, macOS và Linux nằm ngoài phạm vi.
- **Giới hạn của việc vượt chặn bot**: áp dụng cho bài mà người dùng tự mở được bằng trình duyệt. Vượt
  paywall hoặc đăng nhập, tự động giải CAPTCHA và xoay vòng proxy nằm ngoài phạm vi. Không bảo đảm lấy được
  toàn văn ở mọi trang.
- **Điều khoản của trang nguồn**: người dùng chịu trách nhiệm về quyền dùng nội dung từ các nguồn mình thêm.
- **Định dạng feed**: "RSS" gồm cả RSS 2.0 và Atom. Feed yêu cầu đăng nhập nằm ngoài phạm vi.
- **Lưu trữ**: dữ liệu nằm trên máy và không tự xóa. Dọn dẹp bài cũ nằm ngoài phạm vi MVP.
- **Ngoài phạm vi**: nguồn không phải RSS, thông báo hệ điều hành, xuất hoặc chia sẻ tin ngắn, gộp nhiều
  bài về cùng sự kiện, tìm kiếm toàn văn.
- **Phụ thuộc**: cần kết nối mạng. Phương thức Claude Code cần người dùng tự cài và đăng nhập trước.
- **Cần xác minh trước khi phát hành cho người khác**: điều khoản của Anthropic có cho phép ứng dụng bên
  thứ ba dùng Claude Code với tài khoản của người dùng hay không.
