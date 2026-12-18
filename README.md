# VocabStudy

Nền tảng học từ vựng tiếng Anh thực tế (Web App) theo kiến trúc **Modular Monolith**, hỗ trợ nhiều chế độ học, thuật toán SRS, Gamification và sẵn sàng mở rộng **AI Service (Python/FastAPI)**.

> Tài liệu yêu cầu sản phẩm: [VocabStudy_PRD_v1.1_HOAN_CHINH.md](./VocabStudy_PRD_v1.1_HOAN_CHINH.md)

## Cấu trúc Repository

```text
VocabStudy/
├── apps/
│   ├── web/                # Frontend — Next.js + React + TypeScript + Tailwind CSS 
│   └── api/                # Backend — NestJS + TypeScript + Prisma + Swagger 
├── services/
│   └── ai-service/         # AI Service (Phase 4) — Python + FastAPI + LLM
├── packages/
│   └── shared/             # Types / constants / contracts dùng chung giữa web & api
├── docs/
│   ├── api/                # OpenAPI 3.0 spec (openapi.yaml) dùng cho Swagger UI
│   ├── architecture/       # System architecture, ERD, Database schema
│   └── prd/                # Lưu trữ tài liệu PRD các phiên bản
├── infra/
│   └── docker/             # Dockerfiles, Nginx config, deployment scripts
├── docker-compose.yml      # PostgreSQL + Swagger UI preview
├── .env.example            # Mẫu biến môi trường
└── README.md
```

## Trạng thái hiện tại

- [x] Khởi tạo cấu trúc monorepo & tài liệu nền
- [x] Chuẩn bị OpenAPI spec mẫu & cấu hình Swagger UI preview
- [ ] Thiết kế Database Schema & API Specification chi tiết
- [ ] Setup Backend (`apps/api` — NestJS + Prisma + `@nestjs/swagger`)
- [ ] Setup Frontend (`apps/web` — Next.js + Tailwind CSS)
- [ ] Tích hợp AI Service (`services/ai-service` — FastAPI)

## Test & Xem API trên Swagger

Dự án hỗ trợ **2 cách dùng Swagger**:

1. **Swagger Preview (ngay khi chưa code Backend):**
   Chạy Docker Compose để xem & kiểm tra hợp đồng API trong `docs/api/openapi.yaml`:
   ```bash
   docker compose up -d swagger-ui
   ```
   Sau đó mở trình duyệt tại: `http://localhost:8080`

2. **Swagger trực tiếp từ Backend NestJS (sau khi setup `apps/api`):**
   NestJS sẽ tích hợp `@nestjs/swagger` tại `http://localhost:3001/api/docs` (hỗ trợ Authorize bằng Bearer JWT) để test trực tiếp API thật mà không cần Frontend.

## Chạy PostgreSQL local

```bash
cp .env.example .env
docker compose up -d postgres
```

