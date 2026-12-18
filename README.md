# VocabStudy

Nền tảng học từ vựng tiếng Anh thực tế (Web App) theo kiến trúc **Modular Monolith**, hỗ trợ nhiều chế độ học, thuật toán SRS, Gamification và sẵn sàng mở rộng **AI Service (Python/FastAPI)**.

> - Tài liệu yêu cầu sản phẩm: [docs/prd/VocabStudy_PRD.md](./docs/prd/VocabStudy_PRD.md)
> - Tài liệu Database v1.6: [docs/architecture/DATABASE_v1.6_README.md](./docs/architecture/DATABASE_v1.6_README.md)
> - Hợp đồng Backend NestJS: [docs/architecture/SERVICE_RULES.md](./docs/architecture/SERVICE_RULES.md)

## Cấu trúc Repository

```text
VocabStudy/
├── apps/
│   ├── web/                # Frontend — Next.js + React + TypeScript + Tailwind CSS (port 3000)
│   └── api/                # Backend — NestJS + TypeScript + Prisma 7 + Swagger (port 3001)
│       ├── prisma/         # schema.prisma (28 models), manual_constraints.sql, tests/
│       └── src/            # Modular Monolith (config, common, prisma, modules/)
├── services/
│   └── ai-service/         # AI Service (Phase 4) — Python + FastAPI + LLM
├── packages/
│   └── shared/             # Types / constants dùng chung
├── docs/
│   ├── api/                # OpenAPI 3.0 spec (openapi.yaml)
│   ├── architecture/       # DATABASE_v1.6_README.md, SERVICE_RULES.md, REGRESSION_TEST_MATRIX_v1.6.md
│   └── prd/                # VocabStudy_PRD.md
├── infra/docker/           # Dockerfiles, Nginx config, deployment scripts
├── docker-compose.yml      # PostgreSQL 16 + Swagger UI preview
└── package.json            # Root scripts điều phối cả 2 ứng dụng
```

## Chạy cả dự án chỉ với 1 câu lệnh (Docker Compose)

Bật **Docker Desktop**, rồi chạy đúng 1 lệnh ở thư mục gốc:
```bash
docker compose up -d --build
```
*(hoặc `npm.cmd run docker:up`)*

Hệ thống tự động khởi chạy **PostgreSQL 16 → tự chạy Prisma migration + seed dữ liệu mẫu (dev) → Backend NestJS + Swagger → Frontend Next.js**:
- **Web App (Frontend):** `http://localhost:3000`
- **Swagger UI (Test API trực tiếp):** `http://localhost:3001/api/docs`
- **API Health:** `http://localhost:3001/api/v1/health`
- Xem log OTP khi test đăng ký: `docker compose logs -f api`
- Tắt toàn bộ stack: `docker compose down`

---

## Chạy 2 ứng dụng độc lập (Dev watch mode trên máy)

### 1. Cài dependencies
```bash
npm run install:all
```

### 2. Khởi chạy PostgreSQL (Docker)
```bash
docker compose up -d postgres
```

### 3. Generate Prisma Client & chạy Backend (`apps/api`)
```bash
npm run db:generate
npm run dev:api
```
- API Health: `http://localhost:3001/api/v1/health`
- **Swagger UI (test API trực tiếp):** `http://localhost:3001/api/docs`

### 4. Chạy Frontend (`apps/web`)
```bash
npm run dev:web
```
- Web App: `http://localhost:3000`

## Scripts hữu ích ở thư mục gốc

- `npm run check` (hoặc `npm run ci`) — Chạy trọn bộ kiểm tra trước khi merge (`db:validate`, `format:check`, `lint`, `typecheck`, `test`, `build`)
- `npm run test` / `npm run test:api:integration` — Chạy Unit + E2E tests / API Integration tests với PostgreSQL thật
- `npm run build` (`build:api`, `build:web`) — Build cả 2 ứng dụng
- `npm run lint` (`lint:api`, `lint:web`) — Kiểm tra ESLint
- `npm run typecheck` (`typecheck:api`, `typecheck:web`) — Kiểm tra TypeScript
- `npm run format` / `npm run format:check` — Định dạng & kiểm tra Prettier
- `npm run db:validate` / `npm run db:generate` / `npm run db:seed` — Quản lý Prisma 7 & seed dữ liệu mẫu

## CI (GitHub Actions)

Workflow tại [.github/workflows/ci.yml](./.github/workflows/ci.yml) tự động chạy trên mọi `push` và `pull_request` vào `main`/`develop`:
- **Job `api`:** Dựng PostgreSQL 16 thật, kiểm tra Prisma schema/migration v1.6 (`manual_constraints.sql`), chạy `integrity_smoke.sql`, `completion_concurrency.mjs`, `db:seed` (2 lần), `format:check`, `lint`, `typecheck`, Unit/E2E/Integration tests và `build`.
- **Job `web`:** Chạy `format:check`, `lint`, `typecheck` và `next build`.
