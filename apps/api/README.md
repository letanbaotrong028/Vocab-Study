# VocabStudy API (Backend chính)

> **Trạng thái:** Đã hoàn tất nền tảng (NestJS 11 + Prisma 7 + PostgreSQL 16 + Swagger + 3 tầng kiểm thử + CI).

## Kiến trúc & Công nghệ
- **Framework:** NestJS 11 + TypeScript (REST API, prefix `/api/v1`)
- **Kiến trúc:** Modular Monolith (`src/modules/*`)
- **Database:** PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg` + `pg`) + `manual_constraints.sql` v1.6
- **API Docs & Testing:** `@nestjs/swagger` tại `http://localhost:3001/api/docs` (hỗ trợ Bearer JWT)
- **Kiểm thử (3 tầng):**
  - DB Integrity & Concurrency: `prisma/tests/integrity_smoke.sql` & `prisma/tests/completion_concurrency.mjs`
  - Unit Tests: `npm run test` (`src/**/*.spec.ts`)
  - E2E Tests (mock DB): `npm run test:e2e` (`test/*.e2e-spec.ts`)
  - API Integration Tests (DB thật): `npm run test:integration` (`test/*.integration-spec.ts`)

## Các module trong `src/modules/`
- `health`, `auth`, `users`, `roadmaps`, `decks`, `vocabulary`, `learning`, `srs`, `gamification`, `admin`
