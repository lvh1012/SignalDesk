---

description: "Danh sách task cho MVP crawl tin RSS và tóm tắt bằng LLM"
---

# Tasks: Crawl tin RSS và tóm tắt bằng LLM (MVP)

**Input**: Design documents from `specs/001-rss-news-digest/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: có task test, vì [contracts/ipc.md](./contracts/ipc.md) quy định kiểm thử contract và constitution yêu
cầu test IPC handler với input hợp lệ lẫn không hợp lệ. Viết test trước, xác nhận test thất bại, rồi mới hiện thực.

**Organization**: task được nhóm theo user story để mỗi story có thể làm và kiểm tra riêng.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: chạy song song được với các task [P] liền kề vì khác file. Nếu task ghi "sau Txxx" thì phải chờ task đó xong
- **[Story]**: user story trong spec.md
- **🪟**: cần người thực hiện trên máy Windows 11 thật hoặc máy ảo, bằng tài khoản không có quyền admin
- Tên trường viết dạng `Entity.field` trỏ tới định nghĩa chuẩn trong [data-model.md](./data-model.md). Task không
  lặp lại ràng buộc của trường.

## Path Conventions

Một package duy nhất: `src/`, `tests/`, `build/` ở gốc repo, theo mục Project Structure của
[plan.md](./plan.md).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: khởi tạo dự án và kiểm chứng các giả định trên Windows 11

- [X] T001 Tạo `package.json` với phiên bản ghim chính xác theo plan.md, các script nêu trong quickstart.md, `package-lock.json`, và `.gitignore` cho `node_modules/`, `out/`, `dist/`
- [X] T002 Cấu hình `electron.vite.config.ts`: preload xuất CommonJS `.cjs` (research.md R1), entry riêng cho worker, plugin React cho Renderer
- [X] T003 [P] Tạo `tsconfig.base.json` có `strict: true` cùng `tsconfig.main.json`, `tsconfig.preload.json`, `tsconfig.renderer.json`, `tsconfig.tests.json`; `npm run typecheck` chạy đủ cả bốn
- [X] T004 [P] Cấu hình `.oxlintrc.json`: cấm `src/main/core` import `src/main/connectors`, cấm connector import lẫn nhau, cấm `src/renderer` import `electron` và module Node (constitution II, III)
- [X] T005 [P] Cấu hình `vitest.config.ts` cho `tests/unit`, `tests/contract`, `tests/integration` và `playwright.config.ts` cho `tests/e2e`
- [X] T006 Tạo `.github/workflows/ci.yml` chạy typecheck, lint, test và e2e trên `windows-latest`
- [X] T007 🪟 Kiểm chứng V1: viết `spikes/windows/v1-task.xml` và `spikes/windows/v1-task.ps1` tạo, chạy, xóa task theo contracts/background-run.md; ghi kết quả vào mục "Cần kiểm chứng" của `specs/001-rss-news-digest/research.md`
- [X] T008 🪟 Kiểm chứng V2: viết `spikes/windows/v2-claude.ps1` chạy đúng lệnh trong contracts/connectors.md với một bài mẫu; ghi vào `specs/001-rss-news-digest/research.md` việc `structured_output` có được trả về và phiên đăng nhập có được dùng hay không
- [X] T009 🪟 Kiểm chứng V3: viết ứng dụng mẫu `spikes/windows/v3-electron/main.ts` giải mã chuỗi bằng `safeStorage` bất đồng bộ và mở cửa sổ ẩn khi được task ở T007 gọi, vẫn đặt `contextIsolation: true` và `nodeIntegration: false` (constitution II); ghi kết quả vào `specs/001-rss-news-digest/research.md`

**Lưu ý**: T007, T008, T009 không chặn Phase 2, US1 và US2. T008 chặn US3; T007 và T009 chặn US5. Nếu một giả định sai,
cập nhật research.md và contract liên quan theo phương án dự phòng trước khi làm story bị chặn.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: khung ứng dụng, ranh giới bảo mật và database mà mọi story đều cần

**⚠️ CRITICAL**: chưa bắt đầu user story nào khi phase này chưa xong

- [X] T010 [P] Định nghĩa `Result`, `ErrorCode` và hàm tạo lỗi theo contracts/ipc.md trong `src/shared/result.ts`
- [X] T011 [P] Định nghĩa `ModelId`, `Effort`, `SummaryStopReason` và bảng hằng các model (tên hiển thị, có hỗ trợ `fallbacks` hay không, ghi chú lưu dữ liệu 30 ngày của Opus) trong `src/shared/llm.ts`
- [X] T012 [P] Tạo logger ghi file trong `src/main/logging.ts`, che API key và không ghi output thô của Claude Code (FR-038), kèm test `tests/unit/logging.test.ts`
- [X] T013 [P] Mở SQLite với WAL và `timeout` trong `src/main/db/connection.ts`, chạy migration theo `PRAGMA user_version` trong `src/main/db/migrate.ts`, kèm test `tests/integration/migrate.test.ts`
- [X] T014 [P] Tạo server HTTP cục bộ `tests/fixtures/server.ts` phục vụ feed, trang báo, trang chặn, phản hồi chậm và lỗi theo kịch bản của từng test
- [X] T015 Định nghĩa bốn interface connector và các lớp lỗi có kiểu theo contracts/connectors.md trong `src/main/core/ports/index.ts` và `src/main/core/errors.ts` (sau T011)
- [X] T016 Hiện thực `src/main/core/registry.ts` và điểm lắp ráp `src/main/connectors/register.ts`, kèm test `tests/unit/registry.test.ts` (sau T015)
- [X] T017 Tạo factory cửa sổ duy nhất trong `src/main/security/windows.ts` đặt cứng `contextIsolation`, `nodeIntegration`, `sandbox` và chặn cửa sổ mới, với hai loại: giao diện (chặn mọi điều hướng) và trang ngoài (không preload, chỉ cho điều hướng `http`, `https`)
- [X] T018 Phục vụ giao diện qua `app://` kèm CSP trong `src/main/security/app-protocol.ts` (research.md R9)
- [X] T019 Viết contract test `tests/contract/ipc-router.test.ts`: input hợp lệ, sai kiểu, thừa trường, sender ngoài `app://`, và lỗi nội bộ không lộ chi tiết
- [X] T020 Hiện thực định nghĩa channel trong `src/shared/ipc.ts` và router validate sender, Zod, `Result` trong `src/main/ipc/router.ts` cho tới khi T019 đạt (sau T010)
- [X] T021 Tạo `src/preload/index.ts` expose `window.signaldesk` từ định nghĩa channel, chỉ chuyển dữ liệu của sự kiện, và khai báo type trong `src/renderer/signaldesk.d.ts` (sau T020)
- [X] T022 Hiện thực `src/main/index.ts`: khóa single-instance, mở database, lắp ráp connector, mở cửa sổ giao diện (sau T013, T016, T017, T018, T020)
- [X] T023 Dựng khung giao diện bốn màn hình trong `src/renderer/index.html`, `src/renderer/main.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.scss` và hàm gọi IPC `src/renderer/lib/api.ts` (sau T021)
- [X] T024 Viết `tests/e2e/launch.spec.ts`: ứng dụng mở được, Renderer không có `require` hay `process`, và lần mở thứ hai đưa cửa sổ đang có lên trước (sau T022, T023)

**Checkpoint**: ứng dụng trống chạy được, CI xanh, mọi user story có thể bắt đầu

---

## Phase 3: User Story 1 - Quản lý nguồn RSS và crawl thủ công (Priority: P1) 🎯 MVP

**Goal**: thêm, sửa, xóa, bật/tắt nguồn; crawl thủ công; xem danh sách bài không trùng lặp

**Independent Test**: thêm hai nguồn, tắt một nguồn, crawl hai lần. Chỉ có bài của nguồn đang bật và không bài nào
lặp lại. Không cần cấu hình LLM. Quickstart kịch bản 1.

### Tests for User Story 1

- [X] T025 [P] [US1] Unit test chuẩn hóa URL trong `tests/unit/canonical-url.test.ts`, theo quy tắc "Chuẩn hóa URL" của data-model.md, gồm trường hợp phải giữ tham số xác định bài
- [X] T026 [P] [US1] Unit test connector RSS trong `tests/unit/source-rss.test.ts` với fixture `tests/fixtures/feeds/`: RSS 2.0, Atom, thiếu GUID, encoding khác UTF-8, sai định dạng một phần, HTML không phải feed
- [X] T027 [P] [US1] Contract test các channel `sources.*`, `crawl.*`, `articles.list`, `articles.get`, `articles.openOriginal` trong `tests/contract/us1-channels.test.ts`
- [X] T028 [P] [US1] Integration test trong `tests/integration/crawl.test.ts`: crawl lặp 10 lần có khởi động lại (SC-003), trùng URL giữa hai nguồn, trùng GUID khác nguồn, một nguồn lỗi (SC-005), cảnh báo khi feed sai định dạng một phần, từ chối crawl song song, xóa rồi thêm lại nguồn

### Implementation for User Story 1

- [X] T029 [US1] Tạo migration `src/main/db/migrations/001-sources-articles.ts` với bảng, ràng buộc duy nhất và chỉ mục theo data-model.md: `Source.feed_url`, `Source.enabled`, `Source.last_crawled_at`, `Source.last_error`, `Source.last_warning`, `Source.deleted_at`, `Article.source_id`, `Article.guid`, `Article.url`, `Article.canonical_url`, `Article.title`, `Article.published_at`, `Article.discovered_at`, `Article.feed_content`, `Article.full_content`, `Article.content_failure`, `Article.status`, `Article.status_reason`, `CrawlRun.trigger`, `CrawlRun.state`, `CrawlRun.started_at`, `CrawlRun.finished_at`, `CrawlRun.new_count`, `CrawlRun.duplicate_count`, `CrawlRun.skipped_count`, `CrawlRun.source_errors`, `CrawlRun.summary_stop_reason`
- [X] T030 [P] [US1] Schema Zod nguồn trong `src/shared/source.ts` theo data-model.md `Source.name` và `Source.feed_url`
- [X] T031 [P] [US1] Schema Zod bài viết, trạng thái và bộ lọc phân trang trong `src/shared/article.ts` theo data-model.md `Article.status` và `Article.content_failure`
- [X] T032 [P] [US1] Schema Zod lần crawl và tiến độ trong `src/shared/crawl.ts` theo data-model.md `CrawlRun.trigger`, `CrawlRun.state`, `CrawlRun.source_errors`, `CrawlRun.summary_stop_reason`
- [X] T033 [P] [US1] Hiện thực chuẩn hóa URL trong `src/main/core/crawl/canonical-url.ts` cho tới khi T025 đạt
- [X] T034 [P] [US1] Hiện thực connector `rss` trong `src/main/connectors/source-rss/index.ts` và `src/main/connectors/source-rss/parse.ts`, chuyển nội dung về văn bản thuần, cho tới khi T026 đạt
- [X] T035 [P] [US1] Repository nguồn trong `src/main/db/sources-repo.ts`: xóa mềm bằng data-model.md `Source.deleted_at` và khôi phục khi thêm lại cùng địa chỉ (sau T029, T030, T033)
- [X] T036 [P] [US1] Repository bài viết trong `src/main/db/articles-repo.ts`: chèn chống trùng trong transaction theo data-model.md `Article.guid` và `Article.canonical_url`, thời điểm đăng theo `Article.published_at` trong data-model.md, danh sách phân trang theo con trỏ (sau T029, T031, T033)
- [X] T037 [P] [US1] Repository lần crawl trong `src/main/db/crawl-runs-repo.ts`, gồm giới hạn số bản ghi và chuyển trạng thái khi khởi động theo data-model.md `CrawlRun.state` (sau T029, T032)
- [X] T038 [US1] Dịch vụ nguồn trong `src/main/core/crawl/sources-service.ts`: kiểm tra feed trước khi lưu, lấy tên mặc định, từ chối trùng và chỉ ra nguồn đang có (FR-001 đến FR-003; sau T035, T034)
- [X] T039 [US1] Bộ điều phối crawl trong `src/main/core/crawl/crawler.ts`: 5 nguồn song song, khóa chỉ giữ tới khi đọc xong feed, cô lập lỗi, ghi data-model.md `Source.last_error` và `Source.last_warning`, đếm mới/trùng/bỏ qua, phát tiến độ (FR-005, FR-009 đến FR-011, FR-018 đến FR-020; sau T036, T037)
- [X] T040 [US1] Đăng ký connector `rss` trong `src/main/connectors/register.ts` và khôi phục trạng thái dở dang lúc khởi động trong `src/main/index.ts`
- [X] T041 [US1] Thêm channel của US1 cùng sự kiện `onCrawlProgress` và `onArticlesChanged` vào `src/shared/ipc.ts`, handler trong `src/main/ipc/us1-handlers.ts` và expose trong `src/preload/index.ts`, cho tới khi T027 đạt; `openOriginal` nhận `id` và chỉ mở `http` hoặc `https`
- [X] T042 [P] [US1] Màn hình Nguồn trong `src/renderer/features/sources/SourcesPage.tsx`: danh sách, form thêm/sửa, bật/tắt, xác nhận xóa, trạng thái, lỗi và cảnh báo gần nhất (FR-004)
- [X] T043 [P] [US1] Màn hình Tin trong `src/renderer/features/articles/ArticlesPage.tsx`: danh sách, lọc theo nguồn và trạng thái, chi tiết bài dạng văn bản thuần, mở bài gốc (FR-037)
- [X] T044 [P] [US1] Nút crawl, tiến độ và kết quả lần crawl gần nhất trong `src/renderer/features/articles/CrawlBar.tsx` (FR-011)
- [X] T045 [US1] Ghép ba phần giao diện vào `src/renderer/App.tsx` và viết `tests/e2e/us1-sources-crawl.spec.ts` theo quickstart kịch bản 1

**Checkpoint**: trình đọc RSS gộp dùng được, chưa cần LLM

---

## Phase 4: User Story 2 - Tóm tắt bài viết thành tin ngắn có cấu trúc (Priority: P1)

**Goal**: lấy toàn văn từ trang gốc và tạo tin ngắn theo template mặc định bằng API key

**Independent Test**: với một API key hợp lệ và vài bài đã crawl, chạy tóm tắt. Mỗi tin có đủ trường bắt buộc, liên
kết về bài gốc, model Haiku 5.5 và effort high. Quickstart kịch bản 2.

### Tests for User Story 2

- [X] T046 [P] [US2] Integration test chuỗi lấy nội dung trong `tests/integration/content-chain.test.ts` với connector nội dung giả: tải đơn giản thành công, bị chặn rồi chuyển bước sau, trang chặn trả mã 200, paywall, dùng nội dung feed, ngừng tải host sau 3 lần bị chặn, từ chối địa chỉ nội bộ trừ khi feed cùng host
- [X] T047 [P] [US2] Unit test dựng schema, prompt và kiểm tra kết quả trong `tests/unit/summary-output.test.ts` theo contracts/summary-output.md
- [X] T048 [P] [US2] Unit test connector API trong `tests/unit/llm-anthropic-api.test.ts` với `fetch` giả: từng dòng trong bảng lỗi ở research.md R8, khối `thinking` đứng trước, `fallbacks` chỉ gửi cho model có hỗ trợ
- [X] T049 [P] [US2] Integration test hàng đợi trong `tests/integration/summary-queue.test.ts` với LLM giả: giới hạn số bài, bỏ qua bài đã tóm tắt, từng dòng trong bảng "Lỗi LLM và hàng đợi" của contracts/connectors.md gồm hạn mức chờ, bài dưới ngưỡng độ dài chuyển sang `insufficient` mà không gọi LLM, tạo lại hoặc lấy lại toàn văn thất bại vẫn giữ tin cũ, bài đã có tin không bị đếm là chưa tóm tắt, khôi phục sau khi bị ngắt, dữ liệu và cài đặt còn nguyên sau khi khởi động lại (FR-041)
- [X] T050 [P] [US2] Contract test các channel `summaries.*`, `settings.*`, `llm.*`, `articles.refetch`, `articles.verifyInApp` trong `tests/contract/us2-channels.test.ts`, gồm việc API key không xuất hiện trong bất kỳ phản hồi nào, lưu key đầu tiên tự chọn phương thức, và phương thức không có trong registry bị từ chối

### Implementation for User Story 2

- [X] T051 [US2] Tạo migration `src/main/db/migrations/002-briefs-settings.ts` cho bảng `briefs`, `settings`, `secrets`, `host_states` theo data-model.md: `Brief.article_id`, `Brief.language`, `Brief.method`, `Brief.content_kind`, `Brief.created_at`, `HostState.host`, `HostState.consecutive_blocks`, `HostState.paused_until`
- [X] T052 [P] [US2] Schema Zod cài đặt và giá trị mặc định trong `src/shared/settings.ts` theo data-model.md `Settings.llm.method`, `Settings.llm.model`, `Settings.llm.effort`, `Settings.summary.auto`, `Settings.summary.maxPerCrawl`, `Settings.summary.language`, `Settings.schedule.enabled`, `Settings.schedule.intervalMinutes`
- [X] T053 [P] [US2] Schema Zod template và template mặc định trong `src/shared/template.ts` theo data-model.md `Template.instructions`, `Template.fields[]`, `Template.fields[].id`, `Template.fields[].label`, `Template.fields[].instruction`, `Template.fields[].kind`, `Template.fields[].required`; hướng dẫn mặc định giới hạn 200 từ (FR-030, SC-006)
- [X] T054 [P] [US2] Schema Zod tin ngắn trong `src/shared/brief.ts` theo data-model.md `Brief.fields`, `Brief.method`, `Brief.model`, `Brief.effort`, `Brief.content_kind`, `Brief.truncated`
- [X] T055 [P] [US2] Kho API key trong `src/main/security/secret-store.ts` dùng `safeStorage` bất đồng bộ, chỉ trả về 4 ký tự cuối (research.md R4)
- [X] T056 [P] [US2] Nhận diện trang chặn, paywall và trang lỗi trong `src/main/core/content/detect-block.ts` theo research.md R6, trả lý do theo data-model.md `Article.content_failure`
- [X] T057 [P] [US2] Trích nội dung bằng Readability và jsdom trong worker `src/main/workers/extract.ts` cùng lớp gọi `src/main/core/content/extractor.ts`, có timeout và giới hạn 5 MB
- [X] T058 [P] [US2] Cấu hình partition `persist:articles` trong `src/main/security/article-session.ts`: User-Agent Chromium, từ chối mọi quyền, chặn tải file, và bộ lọc request chặn địa chỉ nội bộ kể cả sau chuyển hướng, trừ host được truyền vào qua `ContentRequest.allowedPrivateHost` (research.md R6, R9)
- [X] T059 [P] [US2] Repository cài đặt, validate khi đọc và ghi, trong `src/main/db/settings-repo.ts` (sau T051, T052)
- [X] T060 [P] [US2] Repository tin ngắn trong `src/main/db/briefs-repo.ts`, thay thế nguyên tử khi tạo lại theo data-model.md `Brief.article_id` (sau T051, T054)
- [X] T061 [P] [US2] Giới hạn theo host trong `src/main/core/content/host-limiter.ts` và `src/main/db/host-states-repo.ts` theo data-model.md `HostState.consecutive_blocks` và `HostState.paused_until` (FR-015; sau T051)
- [X] T062 [P] [US2] Connector `http` trong `src/main/connectors/content-http/index.ts` dùng `session.fetch` (sau T058)
- [X] T063 [P] [US2] Connector `browser` trong `src/main/connectors/content-browser/index.ts`: một cửa sổ ẩn, và `verifyInteractively` mở cửa sổ hiển thị cho người dùng tự xác minh, cả hai tạo bằng loại "trang ngoài" của factory ở T017 (FR-013, FR-014; sau T058)
- [X] T064 [P] [US2] Connector `anthropic-api` trong `src/main/connectors/llm-anthropic-api/index.ts` theo research.md R8: streaming, `output_config`, phân loại lỗi theo class và mã, kiểm tra kết nối bằng yêu cầu thật rất ngắn, cho tới khi T048 đạt (sau T055)
- [X] T065 [P] [US2] Dựng JSON Schema và Zod từ template trong `src/main/core/summarize/output-schema.ts`, prompt trong `src/main/core/summarize/prompt.ts`, cho tới khi T047 đạt (sau T053)
- [X] T066 [US2] Chuỗi lấy nội dung trong `src/main/core/content/content-service.ts`: thử connector theo `order`, chỉ cho phép host nội bộ khi feed cùng host, dùng nội dung feed khi thất bại, ghi data-model.md `Article.full_content` và `Article.content_failure`, cho tới khi T046 đạt (FR-012, FR-016, FR-017; sau T056, T057, T061)
- [X] T067 [US2] Hàng đợi tóm tắt trong `src/main/core/summarize/queue.ts`: song song theo connector, chuyển trạng thái theo data-model.md `Article.status` và `Article.status_reason`, cắt bài dài, xử lý lỗi và hạn mức chờ theo contracts/connectors.md, đánh dấu nguồn gốc `scheduled` hoặc `manual` theo contracts/background-run.md, cho tới khi T049 đạt (FR-025 đến FR-029, FR-034; sau T066, T065, T060, T059)
- [X] T068 [US2] Nối tóm tắt tự động sau crawl trong `src/main/core/crawl/crawler.ts` theo data-model.md `Settings.summary.auto` và `Settings.summary.maxPerCrawl`, ghi data-model.md `CrawlRun.summary_stop_reason` (FR-023, FR-024)
- [X] T069 [US2] Đăng ký `http`, `browser`, `anthropic-api` trong `src/main/connectors/register.ts` và khởi tạo dịch vụ trong `src/main/index.ts`
- [X] T070 [US2] Thêm channel của US2 cùng sự kiện `onSummaryProgress` và `onSummaryStopped` vào `src/shared/ipc.ts`, handler trong `src/main/ipc/us2-handlers.ts` và expose trong `src/preload/index.ts`, cho tới khi T050 đạt; `runAllPending` không vượt `confirmedCount`; `setApiKey` và `clearApiKey` cập nhật data-model.md `Settings.llm.method` theo contracts/ipc.md (FR-021)
- [X] T071 [P] [US2] Màn hình Cài đặt trong `src/renderer/features/settings/SettingsPage.tsx`: nhập và xóa API key, kiểm tra kết nối, model, effort, ngôn ngữ, tự động tóm tắt, số bài tối đa, thông báo dữ liệu gửi tới Anthropic (FR-022 đến FR-024, FR-033, FR-040, FR-042)
- [X] T072 [P] [US2] Hiển thị tin ngắn trong `src/renderer/features/articles/BriefView.tsx`: các trường, loại nội dung và lý do, ghi chú bị cắt, model, effort, nút thử lại, tạo lại, lấy lại toàn văn, xác minh trong ứng dụng (FR-014, FR-017, FR-036)
- [X] T073 [P] [US2] Nút "Tóm tắt tất cả" có xác nhận số bài, tiến độ, thời điểm thử lại khi đang chờ, thông báo theo từng lý do dừng và hướng dẫn khi chưa cấu hình LLM, trong `src/renderer/features/articles/SummaryBar.tsx` (FR-026, FR-028)
- [X] T074 [US2] Ghép giao diện vào `src/renderer/features/articles/ArticlesPage.tsx` và `src/renderer/App.tsx`, viết `tests/e2e/us2-summarize.spec.ts` theo quickstart kịch bản 2 với LLM giả

**Checkpoint**: luồng chính hoàn chỉnh. Đây là mốc nên dùng thử với nguồn thật và API key thật

---

## Phase 5: User Story 3 - Dùng Claude Code khi tài khoản không có API credit (Priority: P2)

**Goal**: tóm tắt bằng Claude Code đã cài và đăng nhập trên máy, kết quả cùng cấu trúc với API key

**Independent Test**: không có API key, chọn Claude Code, tóm tắt một bài và nhận cùng cấu trúc. Bộ bài có chỉ dẫn độc
hại không gây đọc file hay chạy lệnh. Quickstart kịch bản 3.

**Điều kiện**: T008 đã có kết quả. Theo research.md R8, chỉ dùng cá nhân cho tới khi Anthropic xác nhận bằng văn bản.

### Tests for User Story 3

- [X] T075 [P] [US3] Tạo chương trình giả lập `tests/fixtures/fake-claude.mjs` ghi lại tham số, biến môi trường, thư mục làm việc và stdin, trả các kết quả thành công, `is_error`, chưa đăng nhập, treo
- [X] T076 [US3] Integration test trong `tests/integration/llm-claude-code.test.ts`: đủ cờ cách ly, không có ba biến credential, thư mục tạm rỗng, xét `is_error` trước, timeout diệt tiến trình, phiên bản thiếu cờ trả `unsupported_version`, output thô không vào log (sau T075)

### Implementation for User Story 3

- [X] T077 [P] [US3] Tìm `claude.exe`, đọc phiên bản và trạng thái đăng nhập trong `src/main/connectors/llm-claude-code/locate.ts`, chỉ lấy `loggedIn` và `authMethod` (khi làm chỉ cần `loggedIn`; không đọc phiên bản, vì CLI tự từ chối cờ lạ)
- [X] T078 [P] [US3] Chạy tiến trình con trong `src/main/connectors/llm-claude-code/run.ts` theo contracts/connectors.md: không qua shell, lọc biến môi trường, stdin, hủy và dọn thư mục tạm
- [X] T079 [US3] Connector `claude-code` trong `src/main/connectors/llm-claude-code/index.ts`, đăng ký trong `src/main/connectors/register.ts`, cho tới khi T076 đạt (sau T077, T078)
- [X] T080 [US3] Thêm lựa chọn phương thức lấy từ `llm.listMethods` và hướng dẫn cài đặt, đăng nhập vào `src/renderer/features/settings/SettingsPage.tsx`; gợi ý chuyển sang Claude Code khi hết credit trong `src/renderer/features/articles/SummaryBar.tsx`, không tự chuyển (FR-021, FR-028)
- [ ] T081 [US3] 🪟 Tạo bộ bài có chỉ dẫn độc hại và file bẫy trong `tests/fixtures/injection/` cùng `tests/manual/injection.ts`, chạy với cả hai phương thức LLM thật và ghi kết quả SC-008 vào `specs/001-rss-news-digest/validation.md`

**Checkpoint**: hai phương thức LLM thay thế được cho nhau

---

## Phase 6: User Story 4 - Tùy chỉnh template tin ngắn (Priority: P2)

**Goal**: người dùng tự định nghĩa các trường và hướng dẫn của tin ngắn

**Independent Test**: thêm một trường bắt buộc rồi tóm tắt một bài. Tin mới có trường đó, tin cũ không đổi. Quickstart
kịch bản 4.

### Tests for User Story 4

- [X] T082 [P] [US4] Contract test `template.*` trong `tests/contract/us4-channels.test.ts`: template rỗng, trùng nhãn khác hoa thường, không có trường bắt buộc, khôi phục mặc định
- [X] T083 [P] [US4] Integration test trong `tests/integration/template-change.test.ts`: tin cũ hiển thị đúng sau khi đổi template, tạo lại dùng template và ngôn ngữ mới

### Implementation for User Story 4

- [X] T084 [US4] Dịch vụ template trong `src/main/core/settings/template-service.ts`: đọc, lưu, khôi phục, giữ ổn định data-model.md `Template.fields[].id` khi đổi nhãn hoặc thứ tự (khi làm: đọc, lưu, khôi phục nằm trong `src/main/db/settings-repo.ts` vì dịch vụ riêng chỉ chuyển tiếp lời gọi; `id` do Renderer cấp và giữ)
- [X] T085 [US4] Thêm channel `template.*` vào `src/shared/ipc.ts`, handler trong `src/main/ipc/us4-handlers.ts` và expose trong `src/preload/index.ts`, cho tới khi T082 và T083 đạt (sau T084)
- [X] T086 [US4] Màn hình Template trong `src/renderer/features/template/TemplatePage.tsx`: thêm, sửa, xóa, sắp xếp trường, hướng dẫn chung, lỗi theo từng trường, xác nhận khôi phục (FR-031, FR-032, FR-035)
- [X] T087 [US4] Ghép vào `src/renderer/App.tsx` và viết `tests/e2e/us4-template.spec.ts` theo quickstart kịch bản 4

**Checkpoint**: tin ngắn đúng nhu cầu riêng của người dùng

---

## Phase 7: User Story 5 - Crawl tự động theo lịch (Priority: P3)

**Goal**: crawl và tóm tắt theo chu kỳ, kể cả khi ứng dụng đã thoát hẳn

**Independent Test**: đặt chu kỳ 15 phút, thoát ứng dụng, chờ qua một chu kỳ rồi mở lại. Có lần crawl `scheduled`
trong lúc ứng dụng tắt. Quickstart kịch bản 5.

**Điều kiện**: T007 và T009 đã có kết quả.

### Tests for User Story 5

- [X] T088 [P] [US5] Unit test XML của task và connector trong `tests/unit/scheduler-windows.test.ts`, với `schtasks` giả: mọi thiết lập trong contracts/background-run.md, ký tự đặc biệt trong đường dẫn, tạo hoặc xóa thất bại
- [X] T089 [P] [US5] Integration test trong `tests/integration/background-mode.test.ts` cho bảng "Khi đã có tiến trình đang chạy", quy tắc đóng cửa sổ với việc `scheduled` và `manual`, và điều kiện thoát trong contracts/background-run.md

### Implementation for User Story 5

- [X] T090 [P] [US5] Connector `windows-task` trong `src/main/connectors/scheduler-windows/index.ts` và `src/main/connectors/scheduler-windows/task-xml.ts`, cho tới khi T088 đạt
- [X] T091 [P] [US5] Quyết định chế độ và vòng đời tiến trình trong `src/main/app-lifecycle.ts`: `--background-crawl`, chuyển từ nền sang giao diện, đóng cửa sổ, mã thoát, cho tới khi T089 đạt
- [X] T092 [US5] Dịch vụ lịch trong `src/main/core/settings/schedule-service.ts` theo data-model.md `Settings.schedule.enabled` và `Settings.schedule.intervalMinutes`: bật, tắt, hoàn tác khi thất bại, ghi lại task khi đường dẫn ứng dụng đổi (FR-006 đến FR-008; sau T090)
- [X] T093 [US5] Nối vòng đời và dịch vụ lịch vào `src/main/index.ts`, đăng ký connector chỉ trên Windows trong `src/main/connectors/register.ts`, ghi data-model.md `CrawlRun.trigger` cho lần chạy nền (sau T091, T092)
- [X] T094 [US5] Cho `settings.update` gọi dịch vụ lịch và trả `SCHEDULER_FAILED` khi lỗi, trong `src/main/ipc/us2-handlers.ts`, bổ sung ca kiểm thử vào `tests/contract/us2-channels.test.ts`
- [X] T095 [US5] Thêm phần crawl tự động vào `src/renderer/features/settings/SettingsPage.tsx`: bật/tắt, chu kỳ, thông báo chạy nền, trạng thái không khả dụng ngoài Windows; hiển thị lỗi của lần crawl nền trong `src/renderer/features/articles/CrawlBar.tsx` (FR-008, FR-011)
- [X] T096 [US5] Cấu hình đóng gói `electron-builder.yml` (NSIS theo người dùng, tắt fuse `runAsNode` và `nodeCliInspect` qua `electronFuses`) và `build/installer.nsh` xóa task khi gỡ, giữ khi cập nhật
- [ ] T097 [US5] 🪟 Cài bản đóng gói trên Windows 11 và chạy quickstart kịch bản 5, gồm ngủ máy và gỡ ứng dụng; ghi kết quả vào `specs/001-rss-news-digest/validation.md`

**Checkpoint**: mọi user story hoạt động độc lập

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: đo tiêu chí thành công và hoàn thiện

- [ ] T098 [P] Đo SC-002 và SC-007 trong `tests/e2e/performance.spec.ts`: 20 nguồn cục bộ, giao diện phản hồi khi đang crawl và tóm tắt bằng LLM giả với 50.000 bài có sẵn
- [ ] T099 [P] Viết `tests/e2e/security.spec.ts`: mọi cửa sổ giữ cấu hình của Nguyên tắc II, feed và trang chứa script không chạy mã trong giao diện (FR-039)
- [ ] T100 [P] Viết `tests/manual/measure-quality.ts` đo SC-004, SC-006, SC-009 trên 50 bài thật từ ít nhất 10 trang, kèm token và chi phí thực tế
- [ ] T101 [P] Viết `README.md`: cài đặt, cấu hình LLM, crawl nền, giới hạn của việc lấy toàn văn, cảnh báo SmartScreen và điều khoản khi dùng Claude Code
- [ ] T102 Chạy T100 với API key thật sau khi người dùng đồng ý chi phí; ghi kết quả vào `specs/001-rss-news-digest/validation.md` và cập nhật ước tính chi phí trong `specs/001-rss-news-digest/research.md`
- [ ] T103 🪟 Chạy toàn bộ quickstart.md trên Windows 11 từ bộ cài sạch, gồm SC-001 và SC-010; ghi kết quả vào `specs/001-rss-news-digest/validation.md`
- [ ] T104 Xóa thư mục `spikes/` sau khi kết quả đã nằm trong `specs/001-rss-news-digest/research.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup**: T001 → T002 → các task còn lại. Ba task kiểm chứng Windows chạy song song với Phase 2.
- **Foundational**: cần Setup (trừ kiểm chứng Windows); chặn mọi user story.
- **User stories**: xem sơ đồ dưới.
- **Polish**: sau các story muốn phát hành.

### User Story Dependencies

```text
Foundational ──► US1 (P1) ──► US2 (P1) ──┬──► US3 (P2)   cần thêm T008
                                         ├──► US4 (P2)
                                         └──► US5 (P3)   cần thêm T007 và T009
```

- **US1**: không phụ thuộc story khác.
- **US2**: cần bài viết từ US1. Test riêng được bằng cách chèn bài mẫu vào database.
- **US3, US4, US5**: đều dựa trên US2 và độc lập với nhau, làm theo thứ tự nào cũng được. US5 về mặt chức năng chỉ
  cần US1, nhưng dùng màn hình Cài đặt của US2.

### Within Each User Story

- Test viết trước và phải thất bại trước khi hiện thực.
- Migration và schema → repository → dịch vụ → IPC → giao diện → e2e.
- `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `register.ts` và `SettingsPage.tsx` được nhiều story
  sửa. Khi làm US3, US4, US5 song song, gộp các thay đổi ở những file này lần lượt.

### Parallel Opportunities

- **Setup**: T003, T004, T005 cùng lúc.
- **Foundational**: T010, T011, T012, T013, T014 cùng lúc.
- **US1**: bốn test; sau đó ba schema cùng T033 và T034; ba repository; ba phần giao diện.
- **US2**: năm test; các schema cùng T055, T056, T057, T058; rồi nhóm repository và connector; ba phần
  giao diện.
- **US3, US4, US5**: ba người làm song song sau US2.

---

## Parallel Example: User Story 1

```bash
# Viết bốn bộ test cùng lúc:
Task: "T025 tests/unit/canonical-url.test.ts"
Task: "T026 tests/unit/source-rss.test.ts"
Task: "T027 tests/contract/us1-channels.test.ts"
Task: "T028 tests/integration/crawl.test.ts"

# Sau migration T029, ba repository cùng lúc:
Task: "T035 src/main/db/sources-repo.ts"
Task: "T036 src/main/db/articles-repo.ts"
Task: "T037 src/main/db/crawl-runs-repo.ts"
```

---

## Implementation Strategy

### MVP First

1. Phase 1 và Phase 2. Bắt đầu T007, T008, T009 sớm nhất có thể, vì kết quả có thể đổi thiết kế US3 và US5.
2. Phase 3 (US1). **Dừng và kiểm tra**: trình đọc RSS gộp, không trùng bài.
3. Phase 4 (US2). **Dừng và kiểm tra** với nguồn thật: đây là mốc đầu tiên có giá trị cốt lõi của sản phẩm.

### Incremental Delivery

US1 là bản nhỏ nhất chạy được; US1 cùng US2 là bản nhỏ nhất đáng dùng. Sau đó thêm US3, US4, US5 theo nhu cầu, mỗi
story kiểm tra riêng trước khi sang story tiếp theo.

---

## Notes

- Commit sau mỗi task hoặc nhóm task liên quan.
- Mỗi thay đổi phải qua `npm run typecheck`, `npm run lint` và `npm test` trước khi merge (constitution, Quality Gates).
- Task gọi LLM thật tốn tiền hoặc hạn mức: T008, T081, T102, T103. Hỏi người dùng trước khi chạy.
