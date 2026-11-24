# Phân Công & Đóng Góp Thành Viên — Nhóm 15 (Lớp N02)

- **Đề tài:** Topic 16 — Hệ thống Quản lý Học tập trực tuyến & Phân tích Video Bài giảng (**Iris LMS**)
- **Giảng viên hướng dẫn:** ThS. Võ Thị Kim Anh
- **Repository chính thức (fork từ `xbac7300/Iris`):** https://github.com/DuonGKoNo/Iris

---

## Bảng phân công & Đóng góp theo phân hệ nghiệp vụ và kiến trúc 3 lớp

| Thành viên | MSSV | Tài khoản GitHub | Phân hệ & Trách nhiệm chính | Tệp / Module tiêu biểu |
|---|---|---|---|---|
| **Bùi Đức Huy** | `52400196` | `xbac7300` | Phân hệ **AI / RAG** (Whisper ASR, tóm tắt, trợ lý AI đa phiên, trích dẫn mốc giây), Yêu cầu (SRS) & Giao diện Web/Android | `apps/api/src/ai/`, `packages/ai-core/`, `apps/worker/`, `apps/web/`, `apps/mobile/` |
| **Lê Đông Dương** | `52400045` | `DuonGKoNo` | Phân hệ **Học viên & Giảng viên** (đăng ký, học video, tiến độ, làm bài, soạn khóa/chương/bài, chấm tự luận), Thiết kế hệ thống (SDDD 3 lớp, UML) & Unit Test Mock `DataSource` | `apps/api/src/courses/`, `apps/api/src/learning/`, `apps/api/src/media/`, `apps/api/src/auth/auth.service.spec.ts`, `docs/SRS_SDDD_SUMMARY.md` |
| **Ngô Hoàng Khải** | `52400050` | `Forgetful1446` | Phân hệ **Quản trị viên (Admin)** (quản lý user, xử lý khiếu nại, khóa khóa học, thông báo, Audit Log), **SQL / CSDL PostgreSQL** (migrations, ràng buộc) & Kiểm thử PCL | `apps/api/src/admin/`, `apps/api/src/db/`, `docs/PCL_NBA.md`, `docs/AI_AUDIT_LOG.md`, `tests/` |

> **Ghi chú về lịch sử Git:** Toàn bộ lịch sử commit trên repository `DuonGKoNo/Iris` đã được phân tách rõ ràng theo đúng phân hệ nghiệp vụ và tài khoản GitHub của từng thành viên (`xbac7300`, `DuonGKoNo`, `Forgetful1446`).
