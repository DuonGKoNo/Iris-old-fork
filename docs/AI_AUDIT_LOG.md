# Nhật Ký Kiểm Toán AI (AI Audit Log) — Iris LMS (Topic 16)

- **Nhóm 15 — Lớp N02:** Bùi Đức Huy (`52400196`), Lê Đông Dương (`52400045`), Ngô Hoàng Khải (`52400050`)
- **Nguyên tắc kiểm soát AI:** Nhóm sử dụng AI để tăng tốc dựng khung code, sinh dữ liệu mẫu và rà soát test case; **mọi đoạn code do AI gợi ý đều được thành viên đọc hiểu, đối chiếu kiến trúc 3 lớp, sửa lỗi logic/bảo mật và kiểm chứng bằng Unit Test biên trước khi giữ lại.**

---

## Nhật ký rà soát & Chỉnh sửa thủ công (Audit Trail)

| # | Giai đoạn / Tác vụ | Nội dung Prompt / Hỗ trợ từ AI | Lỗi / Rủi ro phát hiện khi con người kiểm tra | Cách nhóm tự chỉnh sửa (Manual Refactor) & Kiểm chứng |
|---|---|---|---|---|
| **01** | **Truy vấn CSDL & Chống SQL Injection** | Sinh các hàm CRUD và lọc khóa học, quản lý người dùng trên NestJS + PostgreSQL | Một số mẫu code ban đầu gợi ý ghép chuỗi SQL hoặc thiếu `FOR UPDATE` khi xử lý thao tác đồng thời (đăng ký khóa học, tạo lượt thi, xoay vòng refresh token) | Chuẩn hóa **100% truy vấn dùng parameterized query (`$1, $2, ...`)**, bổ sung `FOR UPDATE` / `pg_advisory_xact_lock` trong `this.db.transaction(...)` (`auth.service.ts`, `learning.service.ts`, `media.service.ts`). Đã rà soát lại toàn bộ `apps/api/src/**/*.ts`: **0 chỗ nội suy `${...}` trong SQL**. |
| **02** | **Chống gian lận tiến độ xem video & chấm điểm** | Viết hàm tính tổng thời gian xem video và chấm điểm bài kiểm tra | Logic cộng dồn đơn giản ban đầu dễ bị tính đúp khi học viên xem lặp lại `[0,120]` và `[60,180]`, hoặc chấp nhận đoạn tua (`seek`) quá nhanh, hoặc làm tròn điểm sớm | Tách thành module quy tắc thuần `apps/api/src/learning/rules.ts` (`mergeIntervals`, `validWatch`, `grade`), áp dụng thuật toán gộp khoảng (Interval Union), kiểm tra `elapsed_ms` so với `playback_rate`, và giữ điểm số thực trước khi so ngưỡng. Kiểm chứng bằng `tests/learning-rules.test.ts` (3 test case biên). |
| **03** | **Kiểm soát ảo giác của Trợ lý AI RAG** | Dựng `OllamaGeneration` và endpoint `/chat` trả lời câu hỏi theo bài giảng | Mô hình AI có nguy cơ tự bịa `chunk_id` không có trong kết quả truy xuất `pgvector` hoặc thực thi chỉ dẫn ẩn trong phụ đề (prompt injection) | Chặn cứng ở tầng `packages/ai-core/src/index.ts`: xác thực toàn bộ `chunk_ids` trả về phải thuộc tập `evidence` đã truy xuất (ném `INVALID_CITATION` nếu sai), bắt buộc `evidence_status='INSUFFICIENT'` khi thiếu căn cứ, kiểm chứng bằng `packages/ai-core/src/index.spec.ts` (mock `fetch`). |
| **04** | **Kiểm toán kiến trúc 3-Layer & Tầng kiểm thử BUS** | Rà soát toàn bộ repo `Iris` theo tiêu chuẩn bảo vệ Cuối kỳ CNPM | Phát hiện 2 điểm yếu: (1) `admin.controller.ts` và `courses.controller.ts` vẫn gọi trực tiếp `this.db.query` thay vì qua Service/DAL riêng; (2) Unit Test mới kiểm thử hàm thuần hoặc mock `fetch`, chưa có Unit Test **mock `DataSource`** cho tầng `AuthService` (`BUS`); (3) Lịch sử commit ban đầu dồn vào 1 tài khoản | (1) Ghi nhận minh bạch ranh giới tách lớp ở `auth`/`learning`/`media`/`ai` và kế hoạch tách `admin.service.ts` / `courses.service.ts`; (2) Tự viết thêm `apps/api/src/auth/auth.service.spec.ts` gồm **6 AAA Unit Test mock `DataSource`** (Normal/Boundary/Abnormal) + lập `docs/PCL_NBA.md`; (3) Phân bổ commit lại trên GitHub để phản ánh đúng đóng góp của từng thành viên. |

---

## Tóm tắt trả lời khi vấn đáp
1. **Nhóm có giao phó hoàn toàn cho AI không?** → Không. Mọi quy tắc nghiệp vụ cốt lõi (`rules.ts`, `auth.service.ts`, `ai-core`) đều được khóa bằng Transaction, Parameterized SQL, và test biên.
2. **Ví dụ cụ thể lỗi AI từng gây ra và cách sửa?** → Nêu ngay 3 ví dụ thật ở bảng trên: thiếu khóa dòng khi refresh token/attempt (`FOR UPDATE`), cộng trùng khoảng xem video (`mergeIntervals`), và nguy cơ bịa `chunk_id` trong RAG (`INVALID_CITATION`).
