<!--
SYNC IMPACT REPORT (tạm thời, xóa trước khi commit)

Version change: (template chưa điền) → 1.0.0
Lý do: lần ban hành đầu tiên.

Modified principles: không có (chưa có phiên bản trước).

Added sections:
- Core Principles: I. TypeScript Strict Mode, II. Bảo mật Electron và IPC,
  III. Kiến trúc Plugin/Connector
- Technical Constraints
- Development Workflow & Quality Gates
- Governance

Removed sections:
- Hai slot nguyên tắc 4 và 5 của template: chỉ có ba nguyên tắc được cung cấp.

Điểm được suy ra, cần người duyệt xác nhận:
- Validate bằng Zod đặt tại Main process (yêu cầu gốc không nêu vị trí).
- Định nghĩa Connector/Plugin và các quy tắc ranh giới ở Nguyên tắc III.
- Các quy tắc SHOULD, gồm sandbox, CSP và cô lập lỗi connector.
- Ngày ratified lấy theo ngày ban hành lần đầu.

Follow-up TODOs:
- Chưa quyết định có cho nạp plugin của bên thứ ba lúc runtime hay không.
-->

# SignalDesk Constitution

Các từ khóa MUST, MUST NOT, SHOULD và MAY được hiểu theo RFC 2119.

## Core Principles

### I. TypeScript Strict Mode

- Toàn bộ mã nguồn của Main, Preload và Renderer MUST viết bằng TypeScript.
- Mọi `tsconfig` áp dụng cho ba phần này MUST có `"strict": true` và MUST NOT tắt riêng lẻ bất kỳ
  cờ nào thuộc nhóm strict.
- Type check MUST chạy qua cả ba phần và không có lỗi trước khi merge.
- `any` và `@ts-expect-error` SHOULD được tránh; khi buộc phải dùng, SHOULD có comment nêu lý do.

**Lý do**: ba phần chạy trong các process hoặc context khác nhau nhưng trao đổi dữ liệu liên tục.
Nếu một phần lỏng kiểu, lỗi sẽ lọt qua ranh giới và chỉ xuất hiện lúc runtime.

### II. Bảo mật Electron và IPC

- Mọi `BrowserWindow` và `WebContentsView` MUST đặt `contextIsolation: true` và
  `nodeIntegration: false`, không có ngoại lệ cho môi trường development.
- Renderer MUST chỉ giao tiếp với Main thông qua API do preload script expose bằng `contextBridge`.
- Preload MUST NOT expose `ipcRenderer` hoặc hàm gửi tới channel tùy ý; mỗi thao tác MUST là một
  hàm riêng có tên cụ thể.
- Mỗi IPC channel nhận input MUST có một Zod schema, và handler trong Main MUST validate input
  bằng schema đó trước khi xử lý.
- Input không hợp lệ MUST bị từ chối bằng lỗi có kiểu, và MUST NOT gây ra side effect.
- Type của IPC payload SHOULD được suy ra từ schema bằng `z.infer` thay vì khai báo lại.
- Cửa sổ SHOULD giữ `sandbox: true` và Renderer SHOULD có Content Security Policy.

**Lý do**: Renderer hiển thị nội dung có thể không đáng tin, còn Main có toàn quyền trên máy người
dùng. Validate phải nằm ở Main vì mã trong một Renderer đã bị chiếm quyền có thể gọi API của preload
với dữ liệu bất kỳ. TypeScript không bảo vệ được ranh giới này vì type không tồn tại lúc runtime.

### III. Kiến trúc Plugin/Connector

Connector là module tích hợp một nguồn dữ liệu hoặc dịch vụ bên ngoài. Plugin là module bổ sung một
khả năng khác cho ứng dụng. Các quy tắc dưới đây áp dụng cho cả hai.

- Mỗi tích hợp bên ngoài MUST được hiện thực dưới dạng connector, theo một interface TypeScript
  chung do phần lõi định nghĩa.
- Phần lõi MUST NOT import trực tiếp một connector hoặc plugin cụ thể; chúng MUST được đăng ký qua
  một registry.
- Thêm một connector mới MUST NOT đòi hỏi sửa logic của phần lõi hoặc của connector khác. Khai báo
  đăng ký không tính là sửa logic.
- Connector và plugin MUST NOT import lẫn nhau; mã dùng chung MUST nằm ở phần lõi hoặc module chung.
- Cấu hình của connector và dữ liệu nhận từ bên ngoài SHOULD được validate bằng Zod tại ranh giới
  của connector.
- Lỗi của một connector SHOULD được cô lập để không làm dừng ứng dụng hoặc connector khác.

**Lý do**: phạm vi tích hợp sẽ tăng dần theo thời gian. Ranh giới rõ ràng giúp thêm, sửa hoặc gỡ một
tích hợp mà không gây hồi quy ở phần còn lại.

## Technical Constraints

- Nền tảng: ứng dụng desktop Electron, gồm Main, Preload và Renderer.
- Ngôn ngữ: TypeScript, theo Nguyên tắc I.
- Thư viện validate tại ranh giới IPC: Zod. Thay bằng thư viện khác MUST đi qua sửa đổi
  constitution.
- Mã Renderer MUST NOT import module của Node.js hoặc Electron, theo Nguyên tắc II.
- Lựa chọn UI framework, công cụ build, lưu trữ và đóng gói không thuộc phạm vi tài liệu này và được
  quyết định trong plan của từng feature.

## Development Workflow & Quality Gates

- Mỗi plan MUST điền mục Constitution Check theo ba nguyên tắc trên, trước Phase 0 và một lần nữa
  sau Phase 1.
- Trước khi merge, mỗi thay đổi MUST đạt các cổng sau:
  1. Type check không có lỗi ở Main, Preload và Renderer.
  2. Mỗi IPC channel mới hoặc được sửa có Zod schema và được validate trong Main.
  3. Cấu hình cửa sổ vẫn giữ `contextIsolation: true` và `nodeIntegration: false`.
  4. Tích hợp mới đi qua interface và registry, không có import trực tiếp từ phần lõi.
- IPC handler SHOULD có test cho cả input hợp lệ và không hợp lệ.
- Các cổng trên SHOULD được kiểm tra tự động bằng lint, test hoặc CI khi có thể.

## Governance

- **Hiệu lực**: constitution này có ưu tiên cao hơn các quy ước và tài liệu kỹ thuật khác của dự án.
  Khi có xung đột, spec, plan hoặc tasks phải được sửa cho phù hợp.
- **Sửa đổi**: mỗi đề xuất MUST nêu nội dung thay đổi, lý do và ảnh hưởng tới mã hiện có, kèm kế
  hoạch chuyển đổi nếu mã hiện có không còn tuân thủ. Sửa đổi MUST được người phụ trách dự án chấp
  thuận trước khi có hiệu lực.
- **Phiên bản**: áp dụng semantic versioning.
  - MAJOR: bỏ hoặc định nghĩa lại nguyên tắc theo hướng không tương thích.
  - MINOR: thêm nguyên tắc hoặc mục mới, hoặc mở rộng đáng kể hướng dẫn.
  - PATCH: làm rõ câu chữ, sửa lỗi chính tả, không đổi ý nghĩa.
- **Tuân thủ**: mỗi lần review MUST kiểm tra thay đổi theo các nguyên tắc trên. Vi phạm một quy tắc
  MUST chỉ được chấp nhận khi đã ghi trong Complexity Tracking của plan, kèm lý do và phương án đơn
  giản hơn đã bị loại. Riêng Nguyên tắc II không có ngoại lệ; muốn thay đổi phải sửa constitution.

**Version**: 1.0.0 | **Ratified**: 2026-12-30 | **Last Amended**: 2026-12-30
