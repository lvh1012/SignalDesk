# Implementation Plan: Crawl tin RSS và tóm tắt bằng LLM (MVP)

**Branch**: `001-rss-news-digest` | **Date**: 2026-12-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-rss-news-digest/spec.md`

## Summary

Ứng dụng desktop Windows 11 crawl các nguồn RSS, chống trùng, lấy toàn văn từ trang gốc và dùng Claude tạo
tin ngắn theo template của người dùng.

Hướng tiếp cận: một ứng dụng Electron duy nhất, mọi nghiệp vụ nằm ở Main, Renderer React chỉ hiển thị.
Bốn loại tích hợp (nguồn tin, lấy nội dung, LLM, lịch chạy nền) là connector đăng ký qua registry. Windows
Task Scheduler đánh thức ứng dụng theo chu kỳ. Khóa single-instance bảo đảm chỉ một tiến trình ghi dữ liệu,
nên crawl nền và crawl từ giao diện không thể chạy song song. Chi tiết và lý do: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 7.1.2 (`strict`), React 19.3.1. Runtime là Node 24.24 nhúng trong Electron.
Máy phát triển dùng Node 26 LTS.

**Primary Dependencies**: Electron 45.8.3, Vite 8.4.6, electron-vite 6.0.0, `@vitejs/plugin-react` 6.4.0,
Zod 4.6.7, `@anthropic-ai/sdk` 1.25.0, fast-xml-parser 5.12.2, `@mozilla/readability` 0.6.0, jsdom 31.3.0

**Build & Types**: electron-builder 26.18.0 (gồm cả đặt fuse), `@types/node` 24.19.5, `@types/react` 19.3.4,
`@types/react-dom` 19.3.0, `@types/jsdom` 30.0.0

**Styles**: giao diện viết bằng SCSS, biên dịch bằng `sass` 1.109.0. Vite 8.4.6 chỉ nhận Sass 1.x.

**Storage**: SQLite qua `node:sqlite` có sẵn trong Electron, một file trong `userData`. API key mã hóa bằng
`safeStorage` bất đồng bộ (DPAPI).

**Testing**: Vitest 5.1.2 cho unit, contract và integration; Playwright 1.66.1 cho e2e Electron; oxlint
1.100.0 cho lint và ranh giới import

**Target Platform**: Windows 11. Linux chỉ dùng để phát triển.

**Project Type**: desktop-app

**Performance Goals**: 20 nguồn trong 60 giây (SC-002); giao diện phản hồi dưới 1 giây khi đang crawl và
tóm tắt (SC-007)

**Constraints**: chạy khi ứng dụng đã thoát; không cần quyền admin; một tiến trình ghi dữ liệu; nội dung bên
ngoài không đáng tin

**Scale/Scope**: một người dùng, khoảng 50 nguồn và 50.000 bài, 4 màn hình (Tin, Nguồn, Template, Cài đặt)

Các phiên bản trên là bản stable mới nhất ngày 2026-12-30 và được ghim chính xác trong `package.json`. Trong
bộ công cụ này chỉ Node.js có kênh LTS; xem R1 trong research.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Nguyên tắc | Cách tuân thủ | Trước Phase 0 | Sau Phase 1 |
|---|---|---|---|
| I. TypeScript Strict | Ba `tsconfig` (main, preload, renderer) kế thừa `tsconfig.base.json` có `strict: true`. `npm run typecheck` chạy cả ba. | PASS | PASS |
| II. Electron và IPC | Cả ba loại cửa sổ (giao diện, tải trang ẩn, xác minh) tạo qua một factory đặt cứng `contextIsolation`, `nodeIntegration`, `sandbox`. Factory có hai loại: giao diện (chặn mọi điều hướng) và trang ngoài (chỉ cho `http`, `https`). Mỗi channel có schema Zod, validate ở Main. Cửa sổ tải trang ngoài không có preload. Xem [contracts/ipc.md](./contracts/ipc.md). | PASS | PASS |
| III. Plugin/Connector | Bốn interface ở `src/main/core/ports`. Chỉ `src/main/connectors/register.ts` import connector cụ thể. Lint chặn `core` import `connectors` và connector import lẫn nhau. Xem [contracts/connectors.md](./contracts/connectors.md). | PASS | PASS |
| Technical Constraints | Zod là thư viện validate duy nhất; Renderer không import Node hoặc Electron, có lint chặn. | PASS | PASS |

Không có vi phạm cần giải trình.

## Project Structure

### Documentation (this feature)

```text
specs/001-rss-news-digest/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── ipc.md
│   ├── connectors.md
│   ├── summary-output.md
│   └── background-run.md
├── checklists/requirements.md
├── validation.md         # kết quả đo và kiểm tra trên Windows 11, tạo khi triển khai
└── tasks.md              # do /speckit-tasks tạo
```

### Source Code (repository root)

```text
src/
├── shared/                     # Schema Zod và type dùng chung cho cả ba phần
├── main/
│   ├── index.ts                # Khởi động, single-instance, lắp ráp dịch vụ
│   ├── app-lifecycle.ts        # Chế độ giao diện hoặc nền, đóng cửa sổ, thoát
│   ├── logging.ts
│   ├── core/
│   │   ├── ports/              # Interface connector
│   │   ├── registry.ts
│   │   ├── crawl/              # Điều phối crawl, chống trùng, chuẩn hóa URL
│   │   ├── content/            # Chuỗi lấy nội dung, giới hạn theo host, nhận diện trang chặn
│   │   ├── summarize/          # Hàng đợi, dựng prompt và schema từ template, kiểm tra kết quả
│   │   └── settings/
│   ├── connectors/
│   │   ├── register.ts
│   │   ├── source-rss/
│   │   ├── content-http/
│   │   ├── content-browser/
│   │   ├── llm-anthropic-api/
│   │   ├── llm-claude-code/
│   │   └── scheduler-windows/
│   ├── db/                     # Kết nối, migration, repository
│   ├── ipc/                    # Đăng ký handler, validate input và sender
│   ├── security/               # Factory cửa sổ, CSP, permission, secret store
│   └── workers/                # Trích xuất nội dung HTML ngoài main thread
├── preload/index.ts
└── renderer/                   # React: features/{articles,sources,template,settings}

tests/
├── fixtures/                   # Feed, trang báo, trang chặn, bài có chỉ dẫn độc hại
├── unit/
├── contract/
├── integration/
├── e2e/
└── manual/                     # Đo chất lượng và chống chỉ dẫn độc hại với LLM thật

build/installer.nsh             # Gỡ task nền khi gỡ ứng dụng
electron-builder.yml
spikes/windows/                 # Kiểm chứng V1–V3, xóa khi hoàn thiện
```

**Structure Decision**: một package duy nhất theo bố cục chuẩn của electron-vite. Ranh giới giữa lõi và
connector được giữ bằng thư mục và lint, chưa cần tách nhiều package.

## Implementation Order

1. **Kiểm chứng trên Windows 11** ba giả định rủi ro nhất (mục "Cần kiểm chứng" trong research). Kết quả có
   thể đổi thiết kế connector `scheduler-windows` và `llm-claude-code`.
2. Nền tảng: khung ứng dụng, factory cửa sổ, IPC, database, registry, CI.
3. US1 nguồn và crawl thủ công → US2 toàn văn và tóm tắt bằng API key. Đây là mốc dùng được đầu tiên.
4. US3 Claude Code, US4 template.
5. US5 crawl nền, bộ cài và gỡ cài đặt.

## Risks

| Rủi ro | Ảnh hưởng | Giảm thiểu |
|---|---|---|
| Điều khoản Anthropic về ứng dụng điều khiển Claude Code của người dùng chưa rõ ràng (R8) | Có thể không được phát hành US3 | Tách thành connector có thể bỏ. Chỉ dùng cá nhân cho tới khi có xác nhận bằng văn bản. |
| Trang báo đổi cách chặn bot | Không đạt SC-009 | Luôn có nội dung feed dự phòng; đo tỷ lệ trên bộ trang thật |
| Chi phí LLM khi crawl nền | Người dùng tốn tiền ngoài ý muốn | Giới hạn số bài mỗi lần, crawl nền mặc định tắt |
| Phát triển trên Linux, chạy trên Windows | Lỗi phát hiện muộn | CI Windows từ đầu; kiểm tra thủ công trên Windows 11 theo quickstart |

## Complexity Tracking

Không có vi phạm constitution.
