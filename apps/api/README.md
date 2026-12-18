# VocabStudy API (Backend chính)

> **Trạng thái:** Chưa setup (chỉ mới khởi tạo khung thư mục).

## Định hướng công nghệ (theo PRD Mục 17.2 & 17.3)
- **Framework:** NestJS + TypeScript (REST API)
- **Kiến trúc:** Modular Monolith
- **Database:** PostgreSQL + Prisma ORM
- **API Docs & Testing:** `@nestjs/swagger` (expose tại `/api/docs` hỗ trợ Bearer JWT Auth)

## Các module dự kiến trong `src/modules/`
- `auth` — Đăng ký, OTP email, đăng nhập, Google Sign-In, quên mật khẩu
- `users` — Hồ sơ cá nhân, cài đặt theme
- `roadmaps` — Lộ trình học chính thức
- `decks` — Bộ từ cá nhân, bộ từ công khai, thư mục
- `vocabulary` — Kho từ vựng, chi tiết từ, import/export CSV
- `learning` — Phiên học (Flashcard, Quiz, Listening, Typing, Matching)
- `srs` — Thuật toán ôn tập ngắt quãng (SM-2)
- `gamification` — XP, Level, Streak, Thành tích, Bảng xếp hạng
- `admin` — Quản trị nội dung, người dùng, xử lý báo cáo

