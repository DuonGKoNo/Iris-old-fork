# TOPIC 16: HỆ THỐNG QUẢN TRỊ HỌC TẬP LMS TÍCH HỢP TRỢ LÝ RAG AI (WEB & ANDROID)

> **Đề tài Topic 16**: Nền tảng quản trị học tập trực tuyến (LMS) gồm ứng dụng Web đa vai trò (**Next.js 16**), ứng dụng Di động Android gốc (**React Native + Expo 57**) và hệ thống Backend (**NestJS 12 + PostgreSQL 18 / pgvector + Redis / BullMQ + SeaweedFS S3**), tích hợp nhận dạng giọng nói Whisper (`faster-whisper`), tóm tắt bài giảng, trợ lý hỏi đáp RAG có trích dẫn mốc thời gian và Trợ lý AI LMS đa phiên.

---

## MỤC LỤC
1. [Giới thiệu & Tính năng nổi bật](#1-giới-thiệu--tính-năng-nổi-bật)
2. [Kiến trúc hệ thống](#2-kiến-trúc-hệ-thống)
3. [Cấu trúc thư mục](#3-cấu-trúc-thư-mục)
4. [Tài khoản mặc định & Phân quyền](#4-tài-khoản-mặc-định--phân-quyền)
5. [Hướng dẫn cài đặt & Chạy local](#5-hướng-dẫn-cài-đặt--chạy-local)
6. [Cấu hình AI & Nhận dạng giọng nói (ASR)](#6-cấu-hình-ai--nhận-dạng-giọng-nói-asr)
7. [Ứng dụng Android (Cài đặt & Tự build APK)](#7-ứng-dụng-android-cài-đặt--tự-build-apk)
8. [Kiểm thử & Quy chuẩn CI](#8-kiểm-thử--quy-chuẩn-ci)
9. [Bảo mật & Bất biến nghiệp vụ](#9-bảo-mật--bất-biến-nghiệp-vụ)

---

## 1. GIỚI THIỆU & TÍNH NĂNG NỔI BẬT

Hệ thống được xây dựng theo kiến trúc **Modular Monolith** kết hợp **Worker xử lý nền**, phục vụ đồng bộ trên cả Web và Android cho 3 vai trò: **Học viên (Student)**, **Giảng viên (Instructor)** và **Quản trị viên (Admin)**.

### 1.1. Dành cho Học viên (Student)
- **Khám phá & Đăng ký khóa học**: Tìm kiếm theo từ khóa, lọc theo danh mục chủ đề và trạng thái (`Tất cả`, `Đang học`, `Yêu thích`). Hỗ trợ khóa học công khai (`PUBLIC`) hoặc khóa học chia sẻ qua liên kết riêng (`LINK_ONLY`, ẩn khỏi danh mục công cộng). Bắt buộc đăng ký khóa học trước khi xem bài giảng, làm bài thi hoặc đánh giá.
- **Trình phát video & Tiến độ học tập**: Phát video MP4 qua S3 Presigned URL có HTTP Range streaming; ghi nhận thời gian học thực tế theo hợp khoảng xem hợp lệ (`interval union`, chống tua gian lận) và đồng bộ vị trí xem tiếp (`resume_revision`) giữa Web và Mobile.
- **Phụ đề Transcript & Tóm tắt bài học AI**: Hiển thị phụ đề theo mốc thời gian (`start_sec`, `end_sec`), nhấn vào từng câu hoặc trích dẫn tóm tắt để tua video đến đúng giây tương ứng.
- **Hỏi đáp RAG theo bài giảng**: Tự động lập chỉ mục on-demand khi có transcript (hỗ trợ cả truy vấn đa ngôn ngữ / cross-lingual), trả lời dựa trên bằng chứng thật kèm `evidence_status` (`SUPPORTED` / `INSUFFICIENT`) và trích dẫn bấm tua video.
- **Bài kiểm tra (Quiz)**: Hỗ trợ trắc nghiệm, tự luận và nộp tệp thực tế lên S3; có đồng hồ đếm ngược, tự động nộp khi hết giờ, giới hạn lượt làm bài và lịch sử điểm số.
- **Đánh giá & Khiếu nại**: Đánh giá 1–5 sao kèm nhận xét và gửi khiếu nại khóa học vi phạm tới Admin (chỉ áp dụng cho học viên đã đăng ký; chặn chủ khóa học tự đánh giá, tự thích hoặc tự khiếu nại).

### 1.2. Dành cho Giảng viên (Instructor)
- **Quản lý khóa học & Chương trình học**: Tạo/sửa khóa học, tải ảnh bìa trực tiếp từ thiết bị, quản lý chương/bài học, chuyển trạng thái `DRAFT` / `PUBLISHED` / `ARCHIVED`, thiết lập chế độ hiển thị và lên lịch hành động khóa học.
- **Tải video & Biên tập Transcript**: Tải video MP4 lên S3 thông qua outbox/worker kiểm tra codec & thời lượng, tạo mới hoặc chỉnh sửa phiên bản phụ đề (`transcript_versions`).
- **Soạn thảo & Chấm bài**: Tạo đề thi trắc nghiệm/tự luận/nộp tệp theo chương hoặc toàn khóa, thiết lập điểm đạt và thời lượng, chấm điểm & phản hồi từng bài nộp của học viên.
- **Thống kê khóa học (Analytics)**: Theo dõi tỷ lệ hoàn thành, điểm trung bình và tiến độ học viên.

### 1.3. Trợ lý AI LMS đa phiên (Web & Mobile)
- Giao diện trò chuyện phong cách Gemini/ChatGPT hỗ trợ **lưu lịch sử nhiều phiên chat** trong PostgreSQL (`assistant_conversations`, `assistant_messages`), tạo mới, đổi tên và xóa phiên.
- **Thẻ xem trước đề xuất trực quan**: Mọi hành động thay đổi dữ liệu (như tạo/chỉnh sửa khóa học, soạn đề thi trắc nghiệm) hiển thị dưới dạng thẻ tóm tắt dễ đọc để người dùng xác nhận trước khi thực thi.
- Tư vấn khóa học theo dữ liệu nội bộ thật của hệ thống (số lượng bài sẵn sàng, điểm đánh giá trung bình, xếp hạng và nhận xét học viên).

### 1.4. Dành cho Quản trị viên (Admin)
- **Chuyển chế độ vai trò (Role Switcher)**: Giảng viên và Admin có thể chuyển sang góc nhìn Học viên để trải nghiệm giao diện học tập; riêng các khóa học do chính mình sở hữu vẫn bị chặn tự đánh giá/tự thích/tự khiếu nại.
- **Phát thông báo hệ thống**: Gửi thông báo nổi trung tâm màn hình có bộ đếm ngược 1 nút tự đóng và lưu trạng thái đã đọc trên cả Web và Mobile.
- **Kiểm duyệt & Vận hành**: Xử lý khiếu nại khóa học, khóa/mở khóa tài khoản hoặc khóa học (có thời hạn hoặc vĩnh viễn, thu hồi phiên tức thì), xem sử dụng AI và `audit_logs`.

---

## 2. KIẾN TRÚC HỆ THỐNG

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                           CLIENT APPLICATIONS                           │
│   Web (Next.js 16.3.5 + React 19)    Mobile (Expo 57 + React Native)    │
│   - Student / Instructor / Admin     - Android App (expo-router/video)  │
└──────────────────┬──────────────────────────────────┬───────────────────┘
                   │ REST /api/v1 (OpenAPI 3.0)       │ REST /api/v1
                   ▼                                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                        BACKEND API (NestJS 12.0.4)                      │
│  - Modular Monolith: auth, courses, learning, media, ai, admin          │
│  - TypeORM 0.3 (controlled migrations), RBAC & Ownership Guards         │
│  - Swagger UI (/api/docs) & OpenAPI schema export (docs/openapi.json)   │
└──────────────┬──────────────────────────────┬───────────────────────────┘
               │                              │
               ▼                              ▼
┌──────────────────────────────┐ ┌────────────────────────────────────────┐
│     DATABASE & VECTOR        │ │        STORAGE & ASYNC WORKER          │
│  - PostgreSQL 18 + pgvector  │ │  - SeaweedFS S3-compatible (:8333)     │
│  - Vector + Lexical Hybrid   │ │  - Redis 8.8 + BullMQ Job Queues       │
│  - Assistant History Tables  │ │  - Worker: FFmpeg, faster-whisper ASR, │
│                              │ │    Chunking, Embeddings, Summaries     │
└──────────────────────────────┘ └────────────────────────────────────────┘
```

---

## 3. CẤU TRÚC THƯ MỤC

```text
CNPM_CK/
├── apps/
│   ├── web/                        # Ứng dụng Web Next.js 16 (Student / Instructor / Admin)
│   │   └── app/
│   │       ├── page.tsx            # Trang chủ, đăng nhập/đăng ký, danh mục, chuyển vai trò, thông báo
│   │       ├── ai-assistant.tsx    # Trợ lý AI LMS đa phiên (lịch sử chat, đổi tên phiên, đề xuất)
│   │       ├── instructor-studio.tsx # Studio tổng hợp cho Giảng viên
│   │       ├── learning-panel.tsx  # Thành phần bài kiểm tra, tiến độ và lịch sử nộp bài
│   │       ├── course-learning.tsx # Giao diện học: video player, transcript, summary, RAG chat
│   │       ├── course-editor.tsx   # Trình biên tập khóa học, bài học, video, đề thi và chấm bài
│   │       ├── course-creator.tsx  # Tạo khóa học mới kèm ảnh bìa tải trực tiếp
│   │       ├── course-feedback.tsx # Đánh giá sao, nhận xét và gửi khiếu nại
│   │       ├── admin-panel.tsx     # Bảng điều khiển quản trị: tài khoản, khóa học, khiếu nại, thông báo
│   │       ├── session.ts          # Quản lý phiên trình duyệt, refresh token và cache
│   │       ├── image-utils.ts      # Nén và chuẩn hóa ảnh trước khi tải lên
│   │       └── globals.css         # Hệ thống giao diện sáng/tối
│   ├── mobile/                     # Ứng dụng Android React Native (Expo 57 + Expo Router)
│   │   ├── app/
│   │   │   ├── _layout.tsx         # Root layout, ThemeProvider, Navigation Stack
│   │   │   ├── index.tsx           # Màn hình chính, Drawer cấu hình server IP, chuyển vai trò
│   │   │   └── course/
│   │   │       ├── [id].tsx        # Màn hình học: expo-video, transcript, RAG chat, quiz, đánh giá
│   │   │       └── edit/[id].tsx   # Màn hình quản lý bài giảng cho Giảng viên
│   │   ├── src/
│   │   │   ├── assistant.tsx       # Trợ lý AI LMS đa phiên trên Mobile
│   │   │   ├── analytics.tsx       # Biểu đồ & thống kê tiến độ trên Mobile
│   │   │   ├── learning.tsx        # Player, trích dẫn timestamp, quiz và chấm bài
│   │   │   ├── session.ts          # SecureStore refresh token, single-flight refresh, API URL
│   │   │   ├── theme.tsx           # Quản lý giao diện sáng/tối
│   │   │   └── image-picker.ts     # Chọn ảnh trực tiếp từ thiết bị Android
│   │   └── android/                # Mã nguồn native Android (Gradle)
│   ├── api/                        # Backend NestJS 12
│   │   └── src/
│   │       ├── auth/               # Đăng ký, đăng nhập, JWT 15m, refresh rotation 7d, RBAC
│   │       ├── courses/            # Khóa học, chương, bài học, enrollment, đánh giá, khiếu nại
│   │       ├── learning/           # Tiến độ xem, resume_revision, quiz, nộp bài, analytics
│   │       ├── media/              # Upload Presigned URL, outbox job, phát video Range
│   │       ├── ai/                 # RAG theo bài, summary, Trợ lý AI LMS & lịch sử hội thoại
│   │       ├── admin/              # Khóa user/course, duyệt khiếu nại, thông báo, audit_logs
│   │       └── db/migrations/      # Migration SQL TypeORM có kiểm soát phiên bản
│   └── worker/                     # Tiến trình BullMQ xử lý media & AI nền
│       └── src/
│           ├── main.ts             # Điểm khởi chạy worker & quét outbox
│           ├── runtime.ts          # Xử lý FFmpeg, ASR, kiểm tra file video
│           ├── ai-runtime.ts       # Chunking, embedding & tóm tắt theo lô
│           └── config.ts           # Validate cấu hình worker
├── packages/
│   ├── ai-core/                    # Adapter AI (Agy, Gemini, Ollama, LocalHashEmbedding) & parse phụ đề
│   ├── api-client/                 # TypeScript SDK & kiểu sinh tự động từ OpenAPI
│   ├── contracts/                  # Kiểu dữ liệu và schema dùng chung
│   ├── design-tokens/              # Token màu sắc, spacing và typography
│   └── media-core/                 # Tiện ích S3/Presigned URL và kiểm tra media
├── services/
│   └── asr/                        # Dịch vụ Python kiểm tra media (probe.py) & ASR (faster-whisper)
├── infra/
│   └── compose/
│       └── compose.yaml            # Docker Compose: PostgreSQL (pgvector), Redis, SeaweedFS S3, Ollama
├── docs/
│   └── openapi.json                # Đặc tả OpenAPI 3.0 được sinh từ code API
├── scripts/                        # Tiện ích khởi tạo local, cấu hình S3, integration & E2E media
├── tests/                          # Unit test, integration test (PostgreSQL thật) và Playwright E2E
├── .github/workflows/ci.yml        # GitHub Actions pipeline kiểm thử tự động
├── .env.example                    # Mẫu biến môi trường (không chứa secret thật)
└── package.json                    # Cấu hình pnpm workspace gốc
```

> **Lưu ý về file nhị phân & cấu hình cục bộ**: Các tệp như `.env`, `.local/`, `*.apk`, `scratch/` và `apps/mobile/android/local.properties` đã được loại trừ trong [`.gitignore`](.gitignore) để không đưa secret hoặc file dựng cục bộ gần 100 MB lên Git. Khi phát hành trên GitHub, hãy đính kèm file APK thông qua mục **GitHub Releases**.

---

## 4. TÀI KHOẢN MẶC ĐỊNH & PHÂN QUYỀN

Lệnh `pnpm.cmd db:seed` tạo tối đa **3 tài khoản mặc định** tương ứng 3 vai trò (sử dụng mật khẩu trong biến `SEED_PASSWORD` tại `.env`, không phải ở môi trường `production`):

| Vai trò | Email đăng nhập | Mật khẩu | Phạm vi quyền |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@lms.example` | Giá trị `SEED_PASSWORD` trong `.env` | Quản trị hệ thống, duyệt khiếu nại, khóa tài khoản/khóa học, phát thông báo toàn hệ thống, xem `audit_logs`. |
| **Instructor** | `instructor@lms.example` | Giá trị `SEED_PASSWORD` trong `.env` | Tạo và biên tập khóa học sở hữu, tải video, sửa transcript, tạo đề thi, chấm bài tự luận và xem thống kê. |
| **Student** | `student@lms.example` | Giá trị `SEED_PASSWORD` trong `.env` | Đăng ký khóa học, xem video, dùng phụ đề/tóm tắt/RAG AI, làm bài kiểm tra, đánh giá và gửi khiếu nại. |

> Người dùng tự đăng ký qua form **Đăng ký** trên Web/Mobile luôn nhận vai trò mặc định là `STUDENT`.

---

## 5. HƯỚNG DẪN CÀI ĐẶT & CHẠY LOCAL

### 5.1. Yêu cầu môi trường
- **Node.js**: `>= 24 < 25` (đã ghim tại `.node-version`).
- **pnpm**: `10.34.5` (trên Windows PowerShell dùng `pnpm.cmd`).
- **Docker & Docker Compose**: chạy PostgreSQL (`pgvector`), Redis và SeaweedFS S3.
- **Python 3.12 + FFmpeg**: phục vụ `services/asr` kiểm tra video và trích xuất phụ đề (ASR).

### 5.2. Các bước khởi tạo từ đầu

#### Bước 1: Cài đặt dependencies Node.js, Python ASR & tải model Whisper
Tại thư mục gốc dự án:
```powershell
pnpm.cmd install

# Tạo môi trường ảo Python cho ASR/probe (chạy 1 lần)
python -m venv services/asr/.venv
services/asr/.venv/Scripts/python.exe -m pip install -r services/asr/requirements.lock

# Tải sẵn model nhận dạng giọng nói faster-whisper-small vào .local/models/ (bỏ qua nếu chỉ nhập phụ đề .srt/.vtt thủ công)
services/asr/.venv/Scripts/python.exe -c "from faster_whisper import download_model; download_model('small', output_dir='.local/models/faster-whisper-small')"
```
> Trên macOS/Linux, thay `services/asr/.venv/Scripts/python.exe` bằng `services/asr/.venv/bin/python`.

#### Bước 2: Khởi tạo `.env` và cấu hình S3 cục bộ
```powershell
node scripts/init-local.mjs
```
Lệnh này tự sinh file `.env` và `.local/s3.json` với mật khẩu/key ngẫu nhiên riêng cho máy của bạn. Để bật ngay **Trợ lý AI, RAG/tóm tắt bài giảng và tự động tạo phụ đề Whisper** (và đặt mật khẩu dễ nhớ tối thiểu 12 ký tự cho 3 tài khoản seed nếu muốn), hãy mở `.env` cập nhật `SEED_PASSWORD` và thêm các dòng sau vào cuối file:
```env
AI_ENABLED=true
AI_PROVIDER=auto
AGY_MODEL_ID=gemini-3.8-flash-low
# Nếu không cài Antigravity CLI (agy), bỏ dấu # và điền API key Gemini của bạn:
# GEMINI_API_KEY=AIza...
# GEMINI_MODEL_ID=gemini-2.5-flash
ASR_MODEL_PATH=.local/models/faster-whisper-small
ASR_CONCURRENCY=1
```

#### Bước 3: Khởi động hạ tầng Docker
```powershell
docker compose --env-file .env -f infra/compose/compose.yaml up -d --wait
```

#### Bước 4: Build packages, chạy Migration, Seed dữ liệu & cấu hình Bucket S3
```powershell
pnpm.cmd build
pnpm.cmd db:migrate
pnpm.cmd db:seed
pnpm.cmd storage:configure
```

#### Bước 5: Chạy toàn bộ hệ thống (API + Web + Worker)
```powershell
pnpm.cmd dev:all
```

Sau khi khởi chạy thành công:
- **Web App**: `http://localhost:3000`
- **Backend REST API**: `http://localhost:4000/api/v1`
- **Swagger / OpenAPI Docs**: `http://localhost:4000/api/docs`

---

## 6. CẤU HÌNH AI & NHẬN DẠNG GIỌNG NÓI (ASR)

Các biến cấu hình AI được khai báo trong [`.env.example`](.env.example):

- `AI_ENABLED`: Đặt `true` để bật tóm tắt, hỏi đáp RAG và Trợ lý AI LMS.
- `AI_PROVIDER`: Chọn `auto`, `agy`, `gemini`, hoặc `ollama` (AI chạy bằng **tài khoản / API key / máy cục bộ của chính người triển khai**, không phụ thuộc tài khoản của tác giả repo). Với `auto`, hệ thống tự phát hiện theo thứ tự ưu tiên trên máy bạn:
  - `agy`: dùng Antigravity CLI cục bộ đang đăng nhập trên máy (`AGY_PATH`, `AGY_MODEL_ID`, `AGY_TIMEOUT_SEC`).
  - `gemini`: dùng Gemini API key riêng của bạn (`GEMINI_API_KEY`, `GEMINI_MODEL_ID=gemini-2.5-flash`).
  - `ollama`: dùng mô hình local qua `OLLAMA_URL` (`GENERATION_MODEL_ID=qwen3:4b`, `EMBEDDING_MODEL_ID=qwen3-embedding:0.6b`). Có sẵn profile `ai` trong `infra/compose/compose.yaml`.
  - Khi Ollama embedding không hoạt động hoặc chưa kéo model embedding, hệ thống tự động fallback sang bộ vector cục bộ `LocalHashEmbedding` (`local-hash-v1`) kết hợp truy xuất từ khóa để giữ tính năng RAG & tóm tắt luôn chạy ổn định.
- `ASR_MODEL_PATH`: Đường dẫn thư mục model `faster-whisper` local (ví dụ `.local/models/faster-whisper-small` đã tải ở Bước 1; nếu để trống, giảng viên vẫn có thể nhập/tải tệp phụ đề `.srt`/`.vtt` trực tiếp).

---

## 7. ỨNG DỤNG ANDROID (CÀI ĐẶT & TỰ BUILD APK)

### 7.1. Kết nối thiết bị thật với API trên máy tính
1. Đảm bảo điện thoại và máy tính kết nối **cùng một mạng Wi-Fi / LAN**.
2. Kiểm tra IP nội bộ máy tính bằng `ipconfig` (Windows) hoặc `ifconfig` (macOS/Linux).
3. Trong ứng dụng **Topic 16 LMS**, mở **Menu bên trái (Drawer)** và nhập địa chỉ máy chủ dạng `http://<IP_MÁY_TÍNH>:4000`, sau đó lưu và kiểm tra kết nối. Giá trị được lưu an toàn trong `SecureStore`.
4. Có thể truyền địa chỉ mặc định ngay lúc build bằng biến môi trường `EXPO_PUBLIC_API_URL` (xem `apps/mobile/src/session.ts`).

### 7.2. Tự biên dịch tệp APK Release trên máy
Yêu cầu đã cài **Java 17** và **Android SDK** (cấu hình `sdk.dir` trong `apps/mobile/android/local.properties`):
```powershell
cd apps/mobile/android
.\gradlew.bat assembleRelease --no-daemon
```
Tệp APK đầu ra sẽ nằm tại `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`.

- **Thông tin bản build local tham chiếu hiện tại** (`c:\CNPM_CK\app-release.apk`, cấu hình mặc định `http://192.168.1.142:4000`):
  - **SHA-256**: `F95494CCB7B5727BBF37FED684B6A859C640A9269D2D5CACE53A5EFFA765A360`

---

## 8. KIỂM THỬ & QUY CHUẨN CI

Pipeline CI được định nghĩa tại [`.github/workflows/ci.yml`](.github/workflows/ci.yml). Có thể chạy trực tiếp các lệnh kiểm tra trên máy:

```powershell
# Kiểm tra quy chuẩn mã nguồn (ESLint)
pnpm.cmd lint

# Kiểm tra kiểu dữ liệu TypeScript toàn bộ workspace
pnpm.cmd typecheck

# Chạy Unit tests (Jest)
pnpm.cmd test

# Chạy Integration tests với PostgreSQL thật (Embedded Postgres)
pnpm.cmd test:integration

# Đồng bộ OpenAPI schema & TypeScript API client
pnpm.cmd api:generate

# Build toàn bộ packages, API, Worker và Web
pnpm.cmd build

# Kiểm tra lưu trữ S3 & pipeline media (cần Docker Compose + Python ASR đang chạy)
pnpm.cmd test:storage
pnpm.cmd test:media

# Kiểm thử Python ASR/probe
python -m pytest services/asr -q

# Kiểm thử E2E giao diện Web (Playwright)
pnpm.cmd test:e2e
```

---

## 9. BẢO MẬT & BẤT BIẾN NGHIỆP VỤ

- **Phiên & Token**: Access Token sống tối đa 15 phút; Refresh Token tối đa 7 ngày được băm SHA-256 và xoay vòng (`rotate`), tự thu hồi toàn bộ phiên nếu phát hiện tái sử dụng. Mobile dùng `SecureStore` và cơ chế `Single-Flight Refresh`; Web lưu access token trong bộ nhớ và refresh qua HttpOnly cookie có kiểm tra Origin/CSRF.
- **Quyền sở hữu & Vai trò**: Quyền truy cập (`RBAC`), quyền sở hữu khóa học và trạng thái đăng ký được kiểm tra ở server trên mọi endpoint. Chủ khóa học không thể tự đánh giá/thích/khiếu nại chính khóa học của mình kể cả khi chuyển sang chế độ Học viên.
- **An toàn RAG & Prompt Injection**: Nội dung transcript, phụ đề và prompt của người dùng cuối được xem là dữ liệu không đáng tin, không thực thi lệnh ẩn. Trích dẫn trả về được đối chiếu trực tiếp với `chunk_id` thuộc index hiện hành của bài học trước khi hiển thị.
- **Chấm thi & Tiến độ**: Nộp bài thi xử lý trong transaction có row lock và idempotency key; tính điểm hoàn toàn trên server. Khoảng thời gian xem video hợp lệ được gộp bằng phép hợp khoảng (`interval union`) để chống cộng dồn đoạn trùng.
