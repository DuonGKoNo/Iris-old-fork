# Program Check List (PCL) — Chuẩn NBA

- **Dự án:** Topic 16 — Hệ thống Quản lý Học tập trực tuyến & Phân tích Video Bài giảng (**Iris LMS**)
- **Nhóm 15 — Lớp N02 (CNPM):** Bùi Đức Huy (`52400196`), Lê Đông Dương (`52400045`), Ngô Hoàng Khải (`52400050`)
- **Phạm vi kiểm thử:** Tầng Business Logic (`BUS`) bằng **Jest (Arrange–Act–Assert)** kết hợp **Mocking** (`jest.fn()`, `jest.spyOn`) để cô lập hoàn toàn khỏi PostgreSQL/Ollama/Fetch thật, cùng kiểm thử tích hợp/E2E & Pytest ASR.

---

## 1. Bảng PCL Tổng hợp (12 Test Cases: Normal / Boundary / Abnormal)

| Mã TC | Phân loại | Module / Hàm mục tiêu | Điều kiện đầu vào (Arrange) | Kết quả mong đợi (Assert) | File kiểm thử thực tế | Trạng thái |
|---|---|---|---|---|---|---|
| **PCL-01** | **Normal** | `AuthService.register` | Email hợp lệ chưa tồn tại, mật khẩu ≥ 12 ký tự, `client_type='mobile'` | Tạo user + role `STUDENT` trong `db.transaction`, trả `access_token`, `refresh_token` 64 hex, `expires_in=900` | `apps/api/src/auth/auth.service.spec.ts` | Đã viết (Mock `DataSource`) |
| **PCL-02** | **Normal** | `hashPassword` / `verifyPassword` | Mật khẩu tiếng Việt hợp lệ, so sánh 2 lần hash cùng chuỗi | Salt ngẫu nhiên làm 2 hash khác nhau; `verifyPassword` trả `true` với mật khẩu đúng | `apps/api/src/auth/password.spec.ts` | Đã có |
| **PCL-03** | **Normal** | `rules.grade` & `rules.mergeIntervals` | `7/10` câu đúng với ngưỡng `70`; xem `[0,120]` và `[60,180]` trên video `600s` | `score=70, passed=true`; gộp khoảng còn `[[0,180]]` (`180s = 30%`, không tính trùng) | `tests/learning-rules.test.ts` | Đã có |
| **PCL-04** | **Normal** | `ProgressTracker` (tốc độ 2x + offline) | Xem tốc độ `2x` hợp lệ; mất mạng rồi gửi lại queue | Buffering (`playing=false`) không tạo interval; gửi lại giữ đúng khoảng phát thật | `packages/api-client/src/progress.spec.ts` | Đã có (Mock API) |
| **PCL-05** | **Boundary** | `AuthService.login` (mốc hết hạn khóa) | User `disabled=true`, `disabled_until` ở thời điểm quá khứ (`<= now()`) | Hệ thống tự động mở khóa (`UPDATE users SET disabled=false...`) và cấp phiên mới | `apps/api/src/auth/auth.service.spec.ts` | Đã viết (Mock `DataSource`) |
| **PCL-06** | **Boundary** | `rules.grade` (điểm chưa làm tròn) | `2/3` câu đúng (`66.666...%`) so với ngưỡng `66.67` | `passed=false` vì so sánh giá trị chưa làm tròn | `tests/learning-rules.test.ts` | Đã có |
| **PCL-07** | **Boundary** | `rules.mergeIntervals` & `validWatch` | Khoảng vượt biên `[-5,10]`, `[700,800]` hoặc `[590,620]` trên video `600s` | `mergeIntervals` cắt biên hợp lệ; `validWatch` trả `false` với đoạn vượt `duration_sec` | `tests/learning-rules.test.ts` | Đã có |
| **PCL-08** | **Boundary** | `chunkSegments` (`ai-core`) | Segment dài `5000` ký tự cần cắt giới hạn context | Tự động tách nhiều chunk `<= 1601` ký tự nhưng giữ nguyên `segment_ids` & `end_sec` | `packages/ai-core/src/index.spec.ts` | Đã có |
| **PCL-09** | **Abnormal** | `AuthService.register` (trùng email) | DB ném lỗi unique PostgreSQL `code='23505'` | Ném `ConflictException` (HTTP 409), không tạo session | `apps/api/src/auth/auth.service.spec.ts` | Đã viết (Mock `DataSource`) |
| **PCL-10** | **Abnormal** | `AuthService.login` (sai thông tin / đang khóa) | Email không tồn tại hoặc `disabled=true` với `disabled_until` trong tương lai | Ném `UnauthorizedException` kèm lý do khóa; **không** gọi `db.transaction` | `apps/api/src/auth/auth.service.spec.ts` | Đã viết (Mock `DataSource`) |
| **PCL-11** | **Abnormal** | `AuthService.refresh` (Token Replay) | Refresh token đã tiêu thụ (`consumed_at != null`) được gửi lại | Thu hồi toàn bộ phiên (`UPDATE sessions SET revoked_at=now()`) và ném `UnauthorizedException` | `apps/api/src/auth/auth.service.spec.ts` | Đã viết (Mock `DataSource`) |
| **PCL-12** | **Abnormal** | `OllamaGeneration.generate` (AI bịa nguồn / thiếu bằng chứng) | Mock `fetch` trả `chunk_ids` không nằm trong tập retrieved hoặc `INSUFFICIENT` | Bịa nguồn → ném `INVALID_CITATION`; thiếu bằng chứng → trả từ chối rõ ràng | `packages/ai-core/src/index.spec.ts` | Đã có (Mock `fetch`) |

---

## 2. Chiến lược Mocking (Cô lập tầng BUS khỏi DAL/DB thật)

- **Tầng `AuthService` (`apps/api/src/auth/auth.service.spec.ts`):** Mock `DataSource` (`db.query`, `db.transaction`, `EntityManager.query`) bằng `jest.fn()`. Mọi kịch bản đăng ký, trùng email, khóa tài khoản, tự mở khóa khi hết hạn và thu hồi token replay đều chạy tức thì trên bộ nhớ mà **không kết nối PostgreSQL thật**.
- **Tầng `ai-core` & `api-client`:** Dùng `jest.spyOn(globalThis, 'fetch')` và `jest.fn()` để giả lập Ollama API và HTTP client, tránh phụ thuộc mạng hoặc model cục bộ khi chạy Unit Test.

## 3. Lệnh chạy kiểm chứng & Chụp bằng chứng (Test Explorer / CLI)

```powershell
# Tại thư mục gốc repo Iris
pnpm install
pnpm test
```

> *Lưu ý khi vấn đáp:* Mở kết quả chạy `pnpm test` (hiển thị **PASS** màu xanh cho toàn bộ suite trong `apps/`, `packages/`, `tests/learning-rules.test.ts`), kèm giải thích cách `createMockDb()` chặn toàn bộ truy vấn thật xuống PostgreSQL.
