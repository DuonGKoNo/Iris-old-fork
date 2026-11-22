# Tài liệu Tóm tắt Đặc tả Yêu cầu (SRS) & Thiết kế Chi tiết 3 Lớp (SDDD) — Iris LMS

- **Đề tài:** Topic 16 — Hệ thống Quản lý Học tập trực tuyến & Phân tích Video Bài giảng (**Iris LMS**)
- **Nhóm 15 — Lớp N02:** Bùi Đức Huy (`52400196`), Lê Đông Dương (`52400045`), Ngô Hoàng Khải (`52400050`)
- **Mục đích:** Bổ sung đầy đủ các phần bắt buộc theo Rubric Đồ án Cuối kỳ (`Tuần 13-15.pdf`): **≥ 6 Use Case chi tiết có luồng Abnormal**, **NFR đo lường được**, **Kiến trúc 3 lớp**, và **Ánh xạ 1:1 từ Sequence Diagram sang phương thức Class Diagram**.

---

## Phần A: Đặc tả Yêu cầu (SRS — 6 Use Case cốt lõi & NFR)

### 1. Sáu Use Case chi tiết (đầy đủ Main / Alternative / Abnormal Flows)

#### UC01: Đăng ký & Đăng nhập hệ thống (`AuthController` → `AuthService`)
- **Actor:** Người dùng (Học viên / Giảng viên / Quản trị viên).
- **Pre-condition:** Người dùng chưa đăng nhập hoặc phiên đã hết hạn; `email` chuẩn hóa lowercase, `password` dài `12–128` ký tự (`RegisterDto`/`LoginDto`).
- **Main Flow:**
  1. Người dùng nhập `email`, `password`, (`display_name`, `role` nếu đăng ký) và `client_type` (`web` / `mobile`).
  2. Hệ thống băm mật khẩu bằng `scrypt + salt` (`hashPassword`) hoặc đối chiếu hash (`verifyPassword`).
  3. Mở `this.db.transaction(...)`, ghi bản ghi `users`, `user_roles`, `sessions` (hạn 7 ngày), `refresh_tokens` (lưu SHA-256) và ký JWT access token (hạn 15 phút).
- **Alternative Flow:** Nếu tài khoản từng bị khóa tạm nhưng `disabled_until <= now()`, `AuthService.login` tự động mở khóa (`disabled = false`) rồi cấp phiên mới.
- **Abnormal Flows:**
  - **AF1 (Trùng email khi đăng ký):** PostgreSQL trả mã `23505` → ném `ConflictException` (**HTTP 409**).
  - **AF2 (Sai email hoặc mật khẩu):** Ném `UnauthorizedException` (**HTTP 401**), vẫn chạy `dummyHash` để chống timing attack.
  - **AF3 (Tài khoản đang bị khóa):** `isUserCurrentlyLocked()` trả `true` → ném `UnauthorizedException` kèm khoảng thời gian & lý do khóa (**HTTP 401**).
  - **AF4 (Replay refresh token cũ):** `AuthService.refresh` phát hiện `consumed_at != null` → thu hồi toàn bộ phiên (`UPDATE sessions SET revoked_at=now()`) và trả **HTTP 401**.

#### UC02: Tạo khóa học, tải video & xuất bản (`CoursesController` / `MediaService`)
- **Actor:** Giảng viên, Worker xử lý nền, Kho lưu trữ S3 (MinIO).
- **Pre-condition:** Tài khoản có vai trò `INSTRUCTOR`, khóa học thuộc sở hữu `owner_id` và không bị Admin khóa (`is_locked = false`).
- **Main Flow:**
  1. Giảng viên tạo khóa học (`DRAFT`), thêm chương (`MediaService.addModule`) và bài học (`MediaService.addLesson`).
  2. Gọi `MediaService.upload` để tạo bản ghi `media_assets` và nhận Presigned URL tải video MP4 lên S3.
  3. Gọi `MediaService.complete` để ghi `jobs` + `outbox` trong Transaction; Worker (`apps/worker`) kiểm tra video (PyAV probe), đổi trạng thái `READY` và kích hoạt ASR/Index AI.
  4. Giảng viên gọi `MediaService.publish` → hệ thống kiểm tra khóa học có ít nhất 1 video bắt buộc và mọi video đều `READY` rồi chuyển sang `PUBLISHED`.
- **Abnormal Flows:**
  - **AF1 (Không phải chủ sở hữu / thiếu quyền):** Ném `ForbiddenException` (**HTTP 403**).
  - **AF2 (Khóa học bị Admin khóa):** Ném `ForbiddenException` kèm `locked_reason` (**HTTP 403**).
  - **AF3 (Video chưa `READY` hoặc file hỏng khi xuất bản):** Từ chối xuất bản (**HTTP 409 / 422**).

#### UC03: Đăng ký khóa học (`MediaService.enroll`)
- **Actor:** Học viên.
- **Pre-condition:** Người dùng đã xác thực (`AuthGuard`).
- **Main Flow:**
  1. Học viên bấm "Đăng ký" tại trang chi tiết khóa học.
  2. Trong Transaction, hệ thống khóa dòng `courses` (`FOR UPDATE`), kiểm tra khóa học đã `PUBLISHED`, không bị khóa (`is_locked = false`), thỏa mãn `access_mode` (`PUBLIC` / `LINK` / `RESTRICTED` kiểm tra `allowed_emails`).
  3. Tạo bản ghi `enrollments` và đóng băng cấu trúc khóa học (`structure_locked_at`).
- **Alternative Flow (Idempotent):** Nếu học viên đã đăng ký trước đó và chưa bị thu hồi, trả lại bản ghi cũ, không tạo trùng.
- **Abnormal Flows:**
  - **AF1 (Khóa học chưa xuất bản / đã lưu trữ):** Trả **HTTP 404 / 409**.
  - **AF2 (Chế độ `RESTRICTED`, email không nằm trong `allowed_emails`):** Trả **HTTP 403**.
  - **AF3 (Đã bị thu hồi quyền học `revoked_at != null`):** Trả **HTTP 403**.

#### UC04: Học video & Ghi nhận tiến độ chống tua gian lận (`LearningService.playbackSession` & `LearningService.watch`)
- **Actor:** Học viên.
- **Pre-condition:** Học viên có quyền đọc khóa học (`MediaService.requireRead`), bài học có `active_media_id` trạng thái `READY`.
- **Main Flow:**
  1. Client gọi `LearningService.playbackSession` để mở phiên phát và nhận `resume_revision`.
  2. Định kỳ client gửi batch khoảng thời gian đã xem (`WatchBatchDto`) kèm `event_id`, `playback_rate`, `elapsed_ms`.
  3. Backend kiểm tra hợp lệ từng event bằng `rules.validWatch()`, gộp khoảng bằng `rules.mergeIntervals()` (không tính trùng đoạn xem lại), cập nhật `lesson_progress` và `resume_state` bằng Compare-And-Swap (`resume_revision`).
  4. Bài học được đánh dấu hoàn thành khi `watched_sec / duration_sec >= 0.9` (90%).
- **Alternative Flow:** Event trùng `event_id` với cùng payload do retry mạng được xếp vào `duplicate[]` (idempotent), không cộng trùng.
- **Abnormal Flows:**
  - **AF1 (Tua video / `elapsed_ms` bất hợp lệ hoặc vượt `duration_sec`):** `validWatch()` trả `false` → đưa vào `rejected` (`INVALID_INTERVAL`), không ghi tiến độ.
  - **AF2 (`media_version` đã đổi trong lúc học):** Trả **HTTP 409** (`Bản video đã thay đổi`).
  - **AF3 (Trùng `event_id` nhưng sai lệch payload):** Đưa vào `rejected` (`EVENT_ID_CONFLICT`).

#### UC05: Làm bài kiểm tra & Chấm điểm (`LearningService.attempt`, `LearningService.submit`, `LearningService.gradeAttempt`)
- **Actor:** Học viên, Giảng viên.
- **Pre-condition:** Đề thi ở trạng thái `PUBLISHED`; học viên có quyền học (`requireRead`).
- **Main Flow:**
  1. Học viên gọi `LearningService.attempt` → khóa đồng thời bằng `pg_advisory_xact_lock`, kiểm tra số lượt `< max_attempts` (mặc định 3), tạo lượt `IN_PROGRESS`.
  2. Học viên nộp bài qua `LearningService.submit` kèm `idempotency_key` và danh sách đáp án.
  3. Backend tính `payload_hash` (SHA-256), chấm câu trắc nghiệm (`MULTIPLE_CHOICE`) qua `rules.grade(correct, total, pass_threshold)`, lưu `attempt_answers` và cập nhật trạng thái `SUBMITTED`.
  4. Với bài có câu tự luận/nộp tệp, giảng viên chấm bổ sung qua `LearningService.gradeAttempt`.
- **Alternative Flow:** Nếu đã `SUBMITTED` và gửi lại cùng `idempotency_key` + cùng `payload_hash` → trả về kết quả cũ (idempotent).
- **Abnormal Flows:**
  - **AF1 (Vượt quá `max_attempts` lượt):** Trả **HTTP 409** (`Đã hết số lượt làm bài`).
  - **AF2 (Dùng lại `idempotency_key` cho nội dung bài khác):** Trả **HTTP 409** (`Idempotency key đã dùng cho nội dung khác`).
  - **AF3 (Câu hỏi lặp / đáp án không thuộc câu hỏi):** Ném `UnprocessableEntityException` (**HTTP 422**).
  - **AF4 (Người không phải giảng viên chủ khóa chấm bài):** Ném `ForbiddenException` (**HTTP 403**).

#### UC06: Hỏi đáp trợ lý AI RAG có trích dẫn (`AiService.chat` + `OllamaGeneration`)
- **Actor:** Học viên, Dịch vụ Ollama (`qwen3-embedding:0.6b`, `qwen3:4b`).
- **Pre-condition:** Bài học đã có `active_index_id` ở trạng thái `READY` khớp model embedding hiện tại.
- **Main Flow:**
  1. Kiểm tra quyền đọc (`AiService.context`), khóa dòng user và kiểm tra hạn mức ngày (`AI_CHAT_DAILY_QUOTA`, mặc định 20 câu/ngày) + idempotency `request_key` trong `ai_usage`.
  2. Embedding câu hỏi (`OllamaEmbedding.embed`), truy vấn Top-5 đoạn bài giảng gần nhất từ `embeddings` (`pgvector` operator `<=>`).
  3. Sinh câu trả lời có cấu trúc kèm `chunk_ids` (`OllamaGeneration.generate`).
  4. Kiểm tra lại `active_index_id` chưa đổi trong Transaction rồi lưu `conversations`, `messages`, `citations` và cập nhật `ai_usage = 'COMPLETE'`.
- **Alternative Flow:** Nếu không đủ bằng chứng trong 5 đoạn truy xuất → AI trả `evidence_status = 'INSUFFICIENT'` và thông báo từ chối rõ ràng thay vì bịa đặt.
- **Abnormal Flows:**
  - **AF1 (Vượt hạn mức 20 câu/ngày):** Trả **HTTP 429** (`Đã hết hạn mức hỏi đáp hôm nay`).
  - **AF2 (AI bịa `chunk_id` ngoài tập truy xuất):** `OllamaGeneration` chặn cứng và ném `INVALID_CITATION`.
  - **AF3 (Index chưa sẵn sàng hoặc đã thay đổi giữa lúc hỏi):** Trả **HTTP 409**.

---

### 2. Bảng Yêu cầu Phi chức năng (NFR đo lường được)

| Nhóm NFR | Chỉ tiêu định lượng (Measurable Target) | Cơ chế hiện thực trong code |
|---|---|---|
| **Hiệu năng** | API CRUD phản hồi < 2 giây (p95 < 1s); xử lý video/AI không chặn request | Video stream trực tiếp qua Presigned URL S3 (Range 206); tác vụ nặng đẩy qua Redis/BullMQ Worker (`apps/worker`) |
| **Bảo mật** | Access JWT hết hạn đúng `900s` (15 phút); Refresh token 256-bit (64 hex) xoay vòng; băm `scrypt + salt` | `AuthService` (`auth.service.ts`), `password.ts`, cookie `HttpOnly/Secure/SameSite=Strict`, `X-CSRF-Protection`, 100% SQL parameterized `$1..$N` |
| **Tin cậy & Toàn vẹn** | 0 bản ghi trùng khi đăng ký/nộp bài/xem video đồng thời; retry worker tối đa `4` lượt | `this.db.transaction` + `FOR UPDATE` + `pg_advisory_xact_lock` + `idempotency_key` + `payload_hash` |
| **An toàn AI** | 100% trích dẫn thuộc tập `evidence` truy xuất; giới hạn `20 câu/ngày/user` | Kiểm tra `INVALID_CITATION` trong `packages/ai-core/src/index.ts`, đếm `ai_usage` theo ngày UTC |

---

## Phần B: Thiết kế Chi tiết 3 Lớp (SDDD — 3-Layer & Ánh xạ 1:1)

### 1. Kiến trúc 3 Lớp thực tế trong `Iris`

| Tầng (Layer) | Thành phần trong Repo | Trách nhiệm & Ranh giới |
|---|---|---|
| **1. Presentation Layer (`GUI`)** | `apps/web` (Next.js App Router), `apps/mobile` (React Native Expo), `packages/api-client` | Hiển thị giao diện Web/Android, validate sơ bộ form, quản lý phiên single-flight & `ProgressTracker`. **Tuyệt đối không chứa câu lệnh SQL hay kết nối DB.** |
| **2. Business Logic Layer (`BUS`)** | `apps/api/src/*/*.controller.ts`, `*.service.ts`, `apps/api/src/learning/rules.ts`, `packages/ai-core` | Xác thực JWT/RBAC (`AuthGuard`), kiểm tra quy tắc nghiệp vụ (chấm điểm, gộp khoảng xem, xoay vòng token, lọc trích dẫn RAG), điều phối Transaction. |
| **3. Data Access Layer (`DAL`) & `DTO`** | `apps/api/src/db/data-source.ts`, `migrations/` (13 migrations → 38 bảng PostgreSQL), `*/dto.ts` | Kết nối PostgreSQL (`synchronize: false`), thực thi SQL tham số hóa (`$1, $2, ...`), đóng gói input/output qua `class-validator` DTO (`RegisterDto`, `SubmitDto`, `WatchBatchDto`, `ChatInputDto`). |

> *Ghi chú minh bạch kỹ thuật:* Các module lõi (`auth`, `learning`, `media`, `ai`) tách rõ `Controller → Service → DataSource`. Riêng `courses.controller.ts` và `admin.controller.ts` hiện gọi `this.db.query` trực tiếp ở Controller và đang được đưa vào lộ trình tách sang `CoursesService` / `AdminService` để đồng nhất 100% chuẩn 3-Layer.

### 2. Bảng Ánh xạ 1:1 giữa Sequence Diagram và Phương thức trong Class Diagram

| Luồng nghiệp vụ (Sequence Diagram) | Boundary (Controller / Client) | Control (Service / Rules) | Entity / DAL (PostgreSQL Tables) |
|---|---|---|---|
| **Đăng ký tài khoản** | `AuthController.register(RegisterDto)` | `AuthService.register()` → `hashPassword()` → `AuthService.issueSession()` → `AuthService.issueTokens()` | `users`, `user_roles`, `sessions`, `refresh_tokens` |
| **Đăng nhập & Tự mở khóa** | `AuthController.login(LoginDto)` | `AuthService.login()` → `verifyPassword()` → `isUserCurrentlyLocked()` → `issueSession()` | `users`, `sessions`, `refresh_tokens` |
| **Làm mới phiên (Rotation)** | `AuthController.refresh(RefreshDto)` | `AuthService.refresh()` → `digest()` → `issueTokens()` | `sessions`, `refresh_tokens`, `users` |
| **Đăng ký khóa học** | `CoursesController` / Media route | `MediaService.enroll()` → `MediaService.requireRead()` | `courses`, `enrollments` |
| **Ghi nhận tiến độ xem video** | `LearningController` (`WatchBatchDto`) | `LearningService.playbackSession()` / `LearningService.watch()` → `validWatch()` → `mergeIntervals()` | `playback_sessions`, `watch_events`, `lesson_progress`, `resume_state` |
| **Nộp bài & Chấm điểm** | `LearningController` (`SubmitDto`) | `LearningService.attempt()` → `LearningService.submit()` → `grade()` / `LearningService.gradeAttempt()` | `quiz_versions`, `questions`, `options`, `attempts`, `attempt_answers` |
| **Hỏi đáp Trợ lý RAG** | `AiController` (`ChatInputDto`) | `AiService.chat()` → `OllamaEmbedding.embed()` → `OllamaGeneration.generate()` | `ai_usage`, `chunks`, `embeddings`, `conversations`, `messages`, `citations` |
