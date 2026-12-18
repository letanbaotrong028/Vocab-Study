# VocabStudy — API Specification & Authorization Rules (v1.2 — Final)

> **Tài liệu liên quan:**
> - PRD: [docs/prd/VocabStudy_PRD.md](../prd/VocabStudy_PRD.md)
> - Database Schema (Prisma 7 — 30 models: 28 core + `idempotency_records`, `media_assets`): [apps/api/prisma/schema.prisma](../../apps/api/prisma/schema.prisma)
> - PostgreSQL Constraints & 7 SQL Workflows: [apps/api/prisma/manual_constraints.sql](../../apps/api/prisma/manual_constraints.sql)
> - Quy tắc dịch vụ bắt buộc: [docs/architecture/SERVICE_RULES.md](./SERVICE_RULES.md)

---

## 1. Quy ước chung (API Conventions)

### 1.1. Base URL & Swagger
- **Base URL:** `/api/v1` (local: `http://localhost:3001/api/v1`)
- **Swagger UI (live từ NestJS `@nestjs/swagger`):** `http://localhost:3001/api/docs`
- **Swagger & Cookie:** Cấu hình Swagger bật gửi cookie (`requestInterceptor` gắn `credentials: 'include'`) để test trực tiếp luồng `login → refresh → logout` trên Swagger UI.
- **Content-Type:** `application/json; charset=utf-8` (trừ endpoint import CSV dùng `multipart/form-data`).

### 1.2. Cơ chế xác thực, Cookie & Chống CSRF (Thống nhất duy nhất 1 chuẩn)
- **Access Token (JWT Bearer):**
  - **Chỉ trả trong JSON body** (`{ accessToken, expiresIn, user }`), thời hạn ngắn (`15 phút`).
  - Phía Frontend **chỉ lưu `accessToken` trong memory (RAM)**, **tuyệt đối KHÔNG lưu trong `localStorage` hoặc `sessionStorage`** (khi tải lại trang sẽ gọi `POST /auth/refresh` qua HttpOnly cookie để nhận lại `accessToken` mới).
  - Gửi kèm ở các API cần đăng nhập qua header `Authorization: Bearer <accessToken>`.
- **Refresh Token:**
  - **CHỈ gửi qua `Set-Cookie` HttpOnly** (`vocabstudy_refresh_token`), **tuyệt đối KHÔNG trả refresh token trong JSON body**.
  - Thuộc tính cookie: `HttpOnly; SameSite=Lax; Path=/api/v1/auth; Max-Age=2592000` (30 ngày); bật `Secure` khi chạy HTTPS / `production`.
  - Lưu dạng hash (`refreshTokenDigest`) trong `auth_sessions` và **xoay vòng (rotate)** mỗi lần gọi `/auth/refresh`.
- **Chống CSRF cho mọi endpoint dùng Cookie (`/auth/refresh`, `/auth/logout`, `/auth/logout-all`):**
  - CORS bắt buộc `credentials: true` với **whitelist origin cụ thể** từ `CORS_ORIGIN` (tuyệt đối không dùng `*`).
  - Guard kiểm tra header `Origin` (hoặc `Referer` nếu `Origin` vắng mặt) phải khớp whitelist origin cho phép (bao gồm origin API khi test trên Swagger); sai origin → `403 Forbidden`.
- **Nguyên tắc nhận diện chủ thể:** `actorUserId` luôn lấy từ JWT đã xác thực (`@CurrentUser()`), **tuyệt đối không tin `userId` do client truyền lên**.

### 1.3. Chuẩn hóa dữ liệu & Idempotency
- Email đầu vào chuẩn hóa: `email = email.trim().toLowerCase()`.
- Từ vựng đầu vào tạo khóa tìm kiếm: `normalizedTerm = term.trim().toLowerCase()`.
- Header `Idempotency-Key` (chuỗi opaque dài 1..100 ký tự, không bắt buộc UUID, định dạng `^[A-Za-z0-9._:-]{1,100}$`, ví dụ `repub-2026-12-18-001` hoặc UUID) **bắt buộc** cho 3 thao tác dễ bị double-click:
  - `POST /decks/:deckId/republish` (`action = 'REPUBLISH_DECK'`, đồng bộ thêm với `decks.publication_request_key`).
  - `POST /learning/sessions` (`action = 'START_STUDY_SESSION'`, đồng bộ thêm với `study_sessions.start_request_key`).
  - `POST /decks/:deckId/clone` (`action = 'CLONE_DECK'`).
- **Kiểm tra thay đổi payload (`requestHash`):** Cả 3 thao tác trên đều lưu bản ghi tại bảng `idempotency_records` (`UNIQUE(user_id, action, idempotency_key)`) kèm **`request_hash = SHA-256(canonicalJson({ pathParams, body }))`** trong cùng transaction:
  - Chưa có bản ghi → thực thi nghiệp vụ và lưu `{ requestHash, responseStatus, resourceId, responseBody, expiresAt }`.
  - Đã có bản ghi + **cùng `requestHash`** → trả lại đúng kết quả cũ (`200 OK`).
  - Đã có bản ghi + **khác `requestHash`** (tái sử dụng key với dữ liệu khác, vd clone `title = IELTS` rồi gửi lại cùng key với `title = TOEIC`) → từ chối ngay **`409 Conflict`**.

### 1.4. Phân trang & Phản hồi lỗi chuẩn
**Query phân trang:** `page` (mặc định `1`, tối thiểu `1`), `limit` (mặc định `20`, tối đa `100`), `search`, `sortBy` (whitelist theo endpoint), `sortOrder` (`asc` | `desc`).

**Response phân trang chuẩn:**
```json
{
  "items": [],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
  }
}
```

**Response lỗi chuẩn (khớp `AllExceptionsFilter`):**
```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": ["email must be an email"],
  "timestamp": "2026-12-18T07:00:00.000Z",
  "path": "/api/v1/auth/login"
}
```

### 1.5. Mã trạng thái HTTP
| Mã | Ý nghĩa sử dụng |
|---|---|
| `200 OK` | Đọc dữ liệu, cập nhật, hoặc thao tác idempotent trả lại kết quả đã tạo trước đó |
| `201 Created` | Tạo mới tài nguyên thành công |
| `204 No Content` | Xóa / đăng xuất / ẩn danh / hủy lưu thành công không cần body |
| `400 Bad Request` | Lỗi validate DTO (`ValidationPipe`), thiếu `Idempotency-Key`, hoặc sai tham số `source/deckId` |
| `401 Unauthorized` | Thiếu/hết hạn/sai token, sai thông tin đăng nhập, hoặc cookie refresh không hợp lệ |
| `403 Forbidden` | Sai origin (CSRF), thiếu quyền `ADMIN`, không phải chủ sở hữu, thao tác lên snapshot bất biến, hoặc tài khoản `SUSPENDED`/`PENDING_VERIFICATION` |
| `404 Not Found` | Tài nguyên không tồn tại hoặc tài nguyên `PRIVATE` của người khác |
| `409 Conflict` | Trùng khóa duy nhất (email, slug, từ trong deck), xung đột `rowVersion`, hoặc tái sử dụng `Idempotency-Key` với payload khác (`requestHash` không khớp) |
| `422 Unprocessable Entity` | Vi phạm nghiệp vụ (chưa trả lời đủ câu khi complete, quá 2000 từ khi publish, quá 5 cấp thư mục, kích hoạt lại tài khoản `DELETED`, Admin ẩn danh khi còn giữ `OFFICIAL` deck) |
| `429 Too Many Requests` | Vượt giới hạn rate-limit (login, gửi/nhập OTP, API công khai) |

### 1.6. Trường dữ liệu TUYỆT ĐỐI CẤM LỘ qua API
- `User.passwordHash`
- `AuthChallenge.codeDigest`
- `AuthSession.refreshTokenDigest`
- `StudySessionItem.answerSpec` (đáp án đúng chỉ giữ ở server để chấm điểm; chỉ trả đáp án cho item sau khi người dùng đã nộp câu trả lời)
- Dữ liệu `PRIVATE` hoặc đã `ARCHIVED`/`REMOVED` của tài khoản khác

---

## 2. Quy tắc phân quyền (RBAC & Ownership)

| Vai trò / Trạng thái | Quyền truy cập |
|---|---|
| **Guest** | Xem `/health`, `/settings/public`, Lộ trình đã xuất bản (`isPublished = true`), Bộ từ công khai (`PUBLIC`, `ACTIVE`, chưa archive, chủ sở hữu `ACTIVE`), Bảng xếp hạng công khai. Không được lưu tiến độ hay tạo dữ liệu. |
| **User (`ACTIVE`)** | Toàn bộ quyền của Guest + quản lý hồ sơ, 4 theme, media của mình, kho từ `PRIVATE`, thư mục & bộ từ cá nhân, publish/republish bộ từ nguồn, bookmark/clone/report bộ từ công khai, học tập, SRS, Gamification. **Chỉ được sửa/xóa tài nguyên có `ownerUserId === currentUser.id`.** |
| **User (`PENDING_VERIFICATION`)** | Chỉ được gọi `POST /auth/verify-email` và `POST /auth/resend-verification`. Mọi API yêu cầu đăng nhập khác trả `403`. |
| **User (`SUSPENDED` / `DELETED`)** | Toàn bộ session bị thu hồi; mọi thao tác đăng nhập hoặc dùng token bị chặn (`401`/`403`). Tài khoản `DELETED` **không bao giờ được kích hoạt lại**. |
| **Admin (`ACTIVE`)** | Toàn bộ quyền của User + toàn bộ nhóm `/admin/*`. Mọi thao tác quản trị ghi `admin_audit_logs`. |

---

## 3. Đặc tả chi tiết theo từng Module

### 3.1. Health & Public Settings (`HealthModule` / `AdminModule`)
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/health` | Public | Kiểm tra trạng thái API & kết nối PostgreSQL (`status`, `service`, `database: up\|down`, `timestamp`) |
| `GET` | `/settings/public` | Public | Trả cấu hình công khai được duyệt (vd: `community.facebook_url` — không trả liên kết giả nếu chưa thiết lập) |

---

### 3.2. Media Upload (`MediaModule` — Object Storage R2/S3)
> **Quy định bảo mật:** Không lưu file ảnh trực tiếp trong PostgreSQL; dùng Object Storage (Cloudflare R2 / S3). Chỉ cho phép **`image/jpeg`**, **`image/png`**, **`image/webp`**. **Cấm tuyệt đối `image/svg+xml`** (chống Stored XSS) và file giả mạo MIME type (bước `confirm` bắt buộc đọc magic bytes đầu file trên storage). Giới hạn kích thước: **Avatar ≤ 2 MB**, **Cover Deck / Roadmap ≤ 5 MB**.

| Method | Path | Quyền | Request chính | Response / Ghi chú |
|---|---|---|---|---|
| `POST` | `/media/presign` | User / Admin | `{ purpose: 'AVATAR'\|'DECK_COVER'\|'ROADMAP_COVER', contentType, sizeBytes }` | Validate MIME (chặn SVG), kiểm tra giới hạn 2 MB / 5 MB, kiểm tra quyền (`AVATAR`/`DECK_COVER` cho `USER`/`ADMIN`; `ROADMAP_COVER` chỉ dành cho `ADMIN`). Trả `{ mediaId, uploadUrl, method: 'PUT', headers, expiresIn: 300 }`. |
| `POST` | `/media/confirm` | User (Owner) / Admin (Owner) | `{ mediaId }` | Chỉ chủ sở hữu (`ownerUserId === currentUser.id`, kể cả Admin) và đúng `purpose` đã cấp mới được confirm. Kiểm tra object đã tồn tại trên storage, đọc magic bytes xác nhận đúng JPEG/PNG/WebP và dung lượng hợp lệ (nếu giả MIME → xóa object trên storage và trả `422`). Trả `{ mediaId, url }`. |
| `DELETE` | `/media/:mediaId` | User (Owner) / Admin | — | Xóa file trên Object Storage và bản ghi sở hữu của chính user (chỉ xóa khi không thuộc tài nguyên người khác). Trả `204`. |

---

### 3.3. Authentication (`AuthModule` — Bước 11)
> **Bảo mật bắt buộc:**
> - Hash mật khẩu bằng `scrypt`/`argon2id`.
> - OTP 6 số lưu dạng `HMAC-SHA256(pepper, challengeId + email + purpose + otp)`; hết hạn 10 phút, tối đa 5 lần nhập sai, cooldown gửi lại 60 giây; chống dò email (user enumeration).
> - **Xác thực Google `idToken` (5 điều kiện bắt buộc qua `google-auth-library`):**
>   1. Chữ ký số hợp lệ theo Google JWKS công khai.
>   2. `iss` thuộc `['accounts.google.com', 'https://accounts.google.com']`.
>   3. `aud` khớp chính xác `GOOGLE_CLIENT_ID`.
>   4. Token chưa hết hạn (`exp > now`, `iat` hợp lệ).
>   5. `email_verified === true` (tuyệt đối không dựa vào email client gửi ngoài body để liên kết tài khoản).
> - **Xử lý trùng email Google:**
>   - User tồn tại + `ACTIVE`: liên kết `OAuthAccount (GOOGLE)` vào tài khoản đó.
>   - User tồn tại + `PENDING_VERIFICATION` *(chưa xác minh email)*: **chống pre-hijacking** bằng cách xóa `passwordHash` cũ (`NULL`), xóa các `auth_challenges` cũ, nâng lên `status = ACTIVE`, ghi `emailVerifiedAt = now()`, rồi liên kết `OAuthAccount (GOOGLE)`.
>   - User tồn tại + `SUSPENDED` hoặc `DELETED`: từ chối (`403`).

| Method | Path | Quyền | Request chính | Response / Ghi chú |
|---|---|---|---|---|
| `POST` | `/auth/register` | Public | `{ displayName, email, password }` | `201`: tạo `User (PENDING_VERIFICATION)` + `UserPreference` + `UserStats`, gửi OTP `VERIFY_EMAIL`. Trùng email → `409`. |
| `POST` | `/auth/verify-email` | Public | `{ email, otp }` | `200`: kích hoạt `User (ACTIVE)`, ghi `consumedAt`, đặt `Set-Cookie` refresh token (HttpOnly) và trả JSON `{ accessToken, expiresIn, user }`. Sai quá 5 lần → `429`. |
| `POST` | `/auth/resend-verification` | Public | `{ email }` | `200`: trả thông báo chung; chỉ gửi lại OTP nếu hợp lệ và qua cooldown 60s. |
| `POST` | `/auth/login` | Public | `{ email, password }` | `200`: đặt **`Set-Cookie` refresh token (HttpOnly)** và trả JSON **`{ accessToken, expiresIn, user }`** (không trả refresh token trong JSON). Sai email/mật khẩu → `401` cùng 1 thông báo chung. |
| `POST` | `/auth/google` | Public | `{ idToken }` | `200`: xác thực đủ 5 điều kiện Google ID token, xử lý liên kết tài khoản theo quy tắc trên, đặt `Set-Cookie` refresh token và trả `{ accessToken, expiresIn, user }`. |
| `POST` | `/auth/refresh` | Cookie + Origin check | Cookie `vocabstudy_refresh_token` | `200`: xoay vòng refresh token trong `auth_sessions`, đặt `Set-Cookie` mới và trả `{ accessToken, expiresIn }`. Phát hiện dùng lại token đã revoke → thu hồi toàn bộ phiên của user (`401`). |
| `POST` | `/auth/logout` | Cookie + Origin check | Cookie `vocabstudy_refresh_token` | `204`: đặt `revokedAt = now()` cho phiên hiện tại và xóa cookie `vocabstudy_refresh_token`. |
| `POST` | `/auth/logout-all` | User + Origin check | Header `Authorization` | `204`: thu hồi toàn bộ `auth_sessions` đang hoạt động của user và xóa cookie. |
| `POST` | `/auth/forgot-password` | Public | `{ email }` | `200`: luôn trả thông báo chung; gửi OTP `RESET_PASSWORD` nếu tài khoản đủ điều kiện và qua cooldown. |
| `POST` | `/auth/reset-password` | Public | `{ email, otp, newPassword }` | `200`: xác minh OTP, đổi `passwordHash`, ghi `consumedAt`, **thu hồi toàn bộ `auth_sessions` cũ** và xóa cookie. |

**Ví dụ Response `POST /auth/login` (`200 OK` + Header `Set-Cookie: vocabstudy_refresh_token=...; HttpOnly; SameSite=Lax; Path=/api/v1/auth`):**
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "expiresIn": 900,
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "demo@vocabstudy.local",
    "displayName": "Demo Learner",
    "avatarUrl": null,
    "role": "USER",
    "theme": "LIGHT"
  }
}
```

---

### 3.4. Users & Profile (`UsersModule` — Bước 12)
> **Quy tắc `timezone` ở MVP (DB v1.6):** Ở giai đoạn MVP, `timezone` khóa cố định ở **`Asia/Ho_Chi_Minh`** để đồng nhất 100% với hàm `vocabstudy_complete_study_session` v1.6. `PATCH /users/me/preferences` **chưa nhận trường `timezone`** ở MVP (truyền lên sẽ bị `forbidNonWhitelisted` chặn `400`). Chỉ mở thay đổi `timezone` cá nhân khi triển khai migration **v1.7**.

| Method | Path | Quyền | Request chính | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/users/me` | User | — | Trả hồ sơ cá nhân, `preferences`, `stats`, `levelInfo`, tổng từ đã học, tổng ngày học. |
| `PATCH` | `/users/me` | User | `{ displayName?, avatarUrl? }` | Đổi tên hiển thị hoặc `avatarUrl` (phải là URL đã xác nhận từ `/media/confirm` hoặc thuộc `MEDIA_ALLOWED_HOSTS` HTTPS). |
| `PATCH` | `/users/me/preferences` | User | `{ theme?, leaderboardVisible? }` | Đồng bộ 4 theme (`LIGHT`, `CREAM`, `NAVY`, `DARK`) và ẩn/hiện bảng xếp hạng (`timezone` khóa ở `Asia/Ho_Chi_Minh` trong MVP). |
| `POST` | `/users/me/change-password` | User | `{ currentPassword?, newPassword }` | Tài khoản có mật khẩu bắt buộc nhập `currentPassword`; tài khoản Google đặt mật khẩu lần đầu không cần `currentPassword`. Đổi xong thu hồi toàn bộ các phiên khác. |
| `POST` | `/users/me/anonymize` | User + Re-auth | Tài khoản mật khẩu: `{ currentPassword, confirmationText: "DELETE" }`<br>Tài khoản Google: `{ reauthGoogleIdToken?, reauthOtp?, confirmationText: "DELETE" }` | **Bắt buộc xác thực lại danh tính** (Google token mới `iat <= 5 phút` hoặc OTP email). Kiểm tra không còn giữ `OFFICIAL` deck (`422` nếu còn), thu hồi toàn bộ `auth_sessions`, xóa refresh cookie, rồi gọi `SELECT vocabstudy_anonymize_user($1)`. Trả `204`. |
| `GET` | `/users/me/dashboard` | User | — | Dữ liệu thật Trang chủ (PRD 4.3): `dueCountToday`, `learnedWordsCount`, `masteredWordsCount`, `currentStreak`, `weeklyActivity`, `recentDecks`, `inProgressSession`. |

**Ví dụ Response `GET /users/me` (`200 OK`):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "email": "demo@vocabstudy.local",
  "displayName": "Demo Learner",
  "avatarUrl": null,
  "role": "USER",
  "hasPassword": true,
  "createdAt": "2026-12-18T06:24:00.000Z",
  "preferences": {
    "theme": "LIGHT",
    "timezone": "Asia/Ho_Chi_Minh",
    "leaderboardVisible": true
  },
  "stats": {
    "xpTotal": 340,
    "level": 3,
    "xpToNextLevel": 260,
    "currentStreak": 5,
    "longestStreak": 12,
    "completedSessions": 18,
    "learnedWordsCount": 64,
    "masteredWordsCount": 21,
    "studyDaysCount": 14
  }
}
```

---

### 3.5. Vocabulary (`VocabularyModule` — Bước 13)
> **Quy tắc bất biến DB v1.6:**
> - **CHỈ cho phép chủ sở hữu chỉnh sửa `VocabularyEntry` / `VocabularySense` / `SenseExample` ở trạng thái `PRIVATE` (nội dung nguồn cá nhân).**
> - Từ/nghĩa thuộc **snapshot `PUBLIC` đã xuất bản (hoặc `GLOBAL`) là BẤT BIẾN (read-only)** → gọi `PATCH` hoặc `DELETE` trực tiếp trả `403 Forbidden`. Muốn cập nhật bản công khai, chỉnh ở nguồn `PRIVATE` rồi gọi `POST /decks/:sourceDeckId/republish`.
> - Trước khi sửa `sense` hoặc `example` thuộc các bộ nguồn `PRIVATE`, backend **bắt buộc khóa dòng các `decks` liên quan (`SELECT ... FOR UPDATE`) trong cùng transaction** để tránh race với `publish/republish`.
> - Không hard-delete từ đang được tham chiếu — luôn dùng `archivedAt`.

| Method | Path | Quyền | Query / Body | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/vocabulary` | User | `scope=saved\|mine\|global`, `search`, `partOfSpeech`, `srsState`, `page`, `limit`, `sortBy` | Tìm kiếm substring nhờ index `pg_trgm`; trả kèm `personalNote`, `srsState`, danh sách deck cá nhân đang chứa. |
| `GET` | `/vocabulary/lookup` | Public | `q` (bắt buộc) | Tra nhanh kho `GLOBAL` (và từ `PRIVATE` cá nhân nếu đã đăng nhập) trước khi tạo từ mới. |
| `GET` | `/vocabulary/entries/:entryId` | Public / Owner | — | Chi tiết từ gồm tất cả `senses`, `examples`, IPA, audio, đồng/trái nghĩa. Chỉ cho xem `GLOBAL`, `PUBLIC` (active) hoặc `PRIVATE` của chính chủ. |
| `POST` | `/vocabulary/entries` | User | `{ term, ipa?, audioUrl?, language?, sense: { partOfSpeech?, meaningVi?, definitionEn?, synonyms?, antonyms?, examples?[] }, personalNote?, deckId? }` | Tạo/tái sử dụng `VocabularyEntry (PRIVATE)` + `VocabularySense` + `SenseExample`, lưu `UserVocabulary`, gắn vào `deckId` (phải là deck nguồn `PRIVATE` của user) nếu truyền. |
| `PATCH` | `/vocabulary/entries/:entryId` | User (Owner `PRIVATE`) | `{ term?, ipa?, audioUrl? }` | Chỉ cho sửa entry `visibility = PRIVATE` của chính user. Entry `PUBLIC` snapshot hoặc `GLOBAL` → `403`. |
| `PATCH` | `/vocabulary/senses/:senseId` | User (Owner `PRIVATE`) | `{ partOfSpeech?, meaningVi?, definitionEn?, synonyms?, antonyms?, examples?[] }` | Chỉ cho sửa sense thuộc entry `visibility = PRIVATE`; khóa các `decks` liên quan (`FOR UPDATE`), cập nhật và tăng `contentVersion + 1`. |
| `DELETE` | `/vocabulary/senses/:senseId` | User (Owner `PRIVATE`) | — | Đặt `archivedAt = now()` (soft-archive), không hard-delete. |
| `PUT` | `/vocabulary/saved/:senseId` | User | `{ personalNote? }` | Lưu từ vào kho cá nhân (`user_vocabulary`) hoặc cập nhật ghi chú. |
| `DELETE` | `/vocabulary/saved/:senseId` | User | — | Bỏ lưu khỏi `user_vocabulary` (không mất lịch sử SRS). |
| `POST` | `/vocabulary/import-csv` | User | `multipart/form-data` (`file`, `deckId?`) | **Giới hạn:** tối đa **2 MB**, tối đa **1,000 dòng**, encoding **UTF-8** (tự bỏ BOM). Cột chuẩn: `term,ipa,partOfSpeech,meaningVi,definitionEn,exampleEn,exampleVi,personalNote`. Xử lý lỗi từng dòng, trả `{ importedCount, skippedDuplicatesCount, failedCount, errors[] }` (tối đa 100 lỗi đầu). |
| `GET` | `/vocabulary/export-csv` | User | `deckId?` | Xuất kho từ cá nhân ra file CSV UTF-8. |

---

### 3.6. Decks & Folders (`DecksModule` — Bước 14)
> **Quy tắc bất biến Snapshot Deck (DB v1.6):**
> - **Tất cả thao tác chỉnh sửa nội dung** (`PATCH /decks/:deckId`, `POST /decks/:deckId/items`, `PATCH /decks/:deckId/items/reorder`, `DELETE /decks/:deckId/items/:itemId`) **CHỈ áp dụng cho bộ nguồn `PRIVATE` (`isPublicationSnapshot = false`, `kind = USER`)**. Mọi thao tác sửa trực tiếp lên snapshot `PUBLIC` đều trả `403 Forbidden`.
> - Thêm từ công khai của người khác vào bộ cá nhân gọi `vocabstudy_add_sense_to_user_deck(...)` (deep-copy độc lập; `GLOBAL` chia sẻ trực tiếp).
> - `POST /decks/:deckId/clone` chạy trọn gói trong **1 transaction duy nhất** và lưu khóa chống trùng tại bảng `idempotency_records` theo `UNIQUE(user_id, action, idempotency_key)`.

#### Thư mục (`deck_folders`)
| Method | Path | Quyền | Request chính | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/deck-folders` | User | — | Cây thư mục của user (tối đa 5 cấp). |
| `POST` | `/deck-folders` | User | `{ name, parentId?, position? }` | Tạo thư mục (vượt 5 cấp → `422`). |
| `PATCH` | `/deck-folders/:folderId` | User (Owner) | `{ name?, parentId?, position? }` | Đổi tên / di chuyển (tạo cycle hoặc vượt 5 cấp → `422`). |
| `DELETE` | `/deck-folders/:folderId` | User (Owner) | — | Xóa thư mục rỗng (các deck bên trong về `folderId = null`). |

#### Bộ từ (`decks`)
| Method | Path | Quyền | Query / Body | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/decks/mine` | User | `folderId?`, `search`, `page`, `limit`, `sortBy` | Bộ từ nguồn cá nhân (`isPublicationSnapshot = false`, `archivedAt IS NULL`), kèm số từ, tiến độ học và `activePublicDeckId` nếu đang xuất bản. |
| `GET` | `/decks/bookmarks` | User | `page`, `limit` | Danh sách bộ công khai đã lưu. Nếu bản đã bị archive sau republish → trả `isDeprecated: true` + `latestPublicDeckId` để UI gợi ý mở bản mới. |
| `GET` | `/decks/public` | Public | `search`, `page`, `limit`, `sortBy=popular\|newest` | Khám phá cộng đồng: chỉ trả `visibility = PUBLIC`, `moderationStatus = ACTIVE`, `archivedAt IS NULL`, chủ sở hữu `ACTIVE`. |
| `GET` | `/decks/:deckId` | Public / Owner | — | Chi tiết bộ từ + danh sách items. Nếu là snapshot đã archive → trả `{ status: 'DEPRECATED', message: 'Bản đã ngừng xuất bản', latestPublicDeckId }`. |
| `POST` | `/decks` | User | `{ title, description?, coverUrl?, folderId? }` | Tạo bộ từ cá nhân mới (`kind = USER`, `visibility = PRIVATE`). |
| `PATCH` | `/decks/:deckId` | User (Owner `PRIVATE` source) | `{ title?, description?, coverUrl?, folderId? }` | Chỉ cho sửa bộ nguồn `PRIVATE` (`isPublicationSnapshot = false`). Sửa trực tiếp snapshot `PUBLIC` → `403`. |
| `DELETE` | `/decks/:deckId` | User (Owner) | — | Archive bộ từ (`archivedAt = now()`). |
| `POST` | `/decks/:deckId/items` | User (Owner `PRIVATE` source) | `{ senseIds: uuid[] }` | Chỉ cho thêm vào bộ nguồn `PRIVATE`. Lặp gọi `vocabstudy_add_sense_to_user_deck(...)` trong 1 transaction, bỏ qua trùng lặp, không xóa từ khỏi lộ trình gốc. |
| `PATCH` | `/decks/:deckId/items/reorder` | User (Owner `PRIVATE` source) | `{ orderedItemIds: uuid[] }` | Chỉ cho sắp xếp bộ nguồn `PRIVATE`; cập nhật `position` (1..N) trong 1 transaction. |
| `DELETE` | `/decks/:deckId/items/:itemId` | User (Owner `PRIVATE` source) | — | Chỉ cho gỡ item khỏi bộ nguồn `PRIVATE`. |
| `POST` | `/decks/:deckId/publish` | User (Owner `PRIVATE` source) | — | **"Xuất bản bản sao":** gọi `SELECT vocabstudy_publish_deck_copy($1, $2)` (idempotent khi đã có snapshot active, tối đa 2000 từ). |
| `POST` | `/decks/:deckId/republish` | User (Owner `PRIVATE` source) | Header `Idempotency-Key` (bắt buộc) | **"Xuất bản phiên bản mới":** gọi `SELECT vocabstudy_republish_deck_copy($1, $2, $3)`. Archive bản cũ, tạo bản mới phản ánh nghĩa/ví dụ đã chỉnh. Retry cùng key trả lại cùng `publicDeckId`. |
| `POST` | `/decks/:deckId/clone` | User | Header `Idempotency-Key` (bắt buộc)<br>Body: `{ title?, folderId? }` | Deep-copy toàn bộ bộ từ sang 1 bộ `PRIVATE` mới trong **1 transaction duy nhất** kèm ghi `idempotency_records (user_id, 'CLONE_DECK', idempotency_key)` để retry trả lại đúng `clonedDeckId` cũ. |
| `POST` / `DELETE` | `/decks/:deckId/bookmark` | User | — | Lưu / bỏ lưu bộ từ công khai (`deck_bookmarks`). |
| `POST` | `/decks/:deckId/reports` | User | `{ reason, details? }` | Báo cáo bộ từ công khai vi phạm (`content_reports`). |

**Ví dụ Response `POST /decks/:deckId/republish` (`201 Created` hoặc `200 OK` khi retry cùng key):**
```json
{
  "sourceDeckId": "11111111-1111-1111-1111-111111111111",
  "publicDeckId": "22222222-2222-2222-2222-222222222222",
  "requestKey": "repub-2026-12-18-001",
  "publishedAt": "2026-12-18T07:15:00.000Z"
}
```

---

### 3.7. Learning Paths / Roadmaps (`RoadmapsModule` — Bước 15)
> **Định nghĩa trạng thái tiến độ 1 bộ từ trong lộ trình (thống nhất duy nhất):**
> Với bộ từ gồm $N$ mục từ ($N > 0$), tính từ `user_word_progress` của user hiện tại:
> - `learnedCount`: số từ có `reviewCount > 0` (`state !== 'NEW'`).
> - `qualifiedCount`: số từ đạt `state IN ('REVIEW', 'MASTERED')`.
> - `NOT_STARTED`: `learnedCount === 0` (hoặc $N = 0$).
> - `COMPLETED`: `qualifiedCount === N` (100% số từ trong bộ đạt `REVIEW` hoặc `MASTERED`).
> - `IN_PROGRESS`: các trường hợp còn lại (`learnedCount > 0` và `qualifiedCount < N`).

| Method | Path | Quyền | Query | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/roadmaps` | Public | `category?`, `level?`, `search?`, `page`, `limit`, `sortBy` | Danh sách lộ trình `isPublished = true`, kèm `deckCount`, `wordCount`, `category`, `level`, và `progress` (`completedDecks`, `totalDecks`, `completionPercent`) nếu đã đăng nhập. |
| `GET` | `/roadmaps/:slug` | Public | — | Chi tiết lộ trình + danh sách `OFFICIAL` decks theo `position`, mỗi deck kèm `{ status: 'NOT_STARTED'\|'IN_PROGRESS'\|'COMPLETED', learnedCount, qualifiedCount, totalCount }`. |
| `GET` | `/roadmaps/:slug/decks/:deckId` | Public | `search?`, `srsState?`, `sortBy?` | Chi tiết bộ từ chính thức trong lộ trình, danh sách từ và 5 chế độ học khả dụng. |

---

### 3.8. Learning Sessions & 5 Study Modes (`LearningModule` — Bước 16 & 17)
> **Quy tắc nghiệp vụ & chống gian lận (`SERVICE_RULES.md` Mục C):**
> 1. **Ràng buộc `source` và `deckId` khi tạo session (`POST /learning/sessions`):**
>    - `source = DECK`: **bắt buộc** truyền `deckId` (thiếu → `400`).
>    - `source = DAILY_REVIEW`: **không cần** `deckId` (nếu truyền `deckId` → từ chối `400` để tách bạch rõ luồng ôn tập toàn kho đến hạn).
> 2. **`answerSpec` không bao giờ được trả ra** khi câu hỏi chưa trả lời.
> 3. **Backend tự quyết định cập nhật SRS** (frontend không truyền cờ bật/tắt SRS):
>    - `source = DAILY_REVIEW` (mọi chế độ) → **Cập nhật SRS**.
>    - `source = DECK` + `mode = FLASHCARD` → **Cập nhật SRS**.
>    - `source = DECK` + `mode ∈ {QUIZ, LISTENING, TYPING, MATCHING}` → **Luyện tập thuần** (không ghi `ReviewLog`, không đổi lịch SRS).
> 4. **Hoàn thành buổi học (`POST /learning/sessions/:sessionId/complete`):**
>    - Chạy trong **1 transaction duy nhất**: gọi `SELECT * FROM vocabstudy_complete_study_session(sessionId, actorUserId, serverElapsedMs, serverCalculatedXp)` (khóa `study_sessions` → khóa `user_stats`).
>    - **`elapsedMs`:** Backend **không nhận/không tin `elapsedMs` từ client để tính XP**; server tự tính `serverElapsedMs = max(0, effectiveNow - session.startedAt)` và chỉ tính `serverCalculatedXp` từ các `study_answers` đã lưu trong DB.
>    - **Chỉ khi `wasNewlyCompleted === true`** mới xét mở khóa `Achievement`.
>    - **Achievement idempotency (trong cùng transaction, đã giữ lock `user_stats`):**
>      - Chèn `user_achievements` bằng `INSERT ... ON CONFLICT (user_id, achievement_id) DO NOTHING RETURNING achievement_id`.
>      - Chỉ các thành tích mới được chèn ở lượt này mới xử lý XP thưởng: nếu `xpReward > 0` mới tạo **đúng 1** `xp_events (source = 'ACHIEVEMENT')` và cộng `user_stats.xp_total += xpReward`; nếu `xpReward === 0` thì **KHÔNG tạo `xp_events`**.
>    - Nếu request hoàn thành được gửi lại (`wasNewlyCompleted === false`): **trả kết quả đã lưu**, không cộng XP, không cập nhật streak, không mở khóa thành tích lần 2.

| Method | Path | Quyền | Request chính | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/learning/hub` | User | — | Buổi học đang dở (`IN_PROGRESS`), `dueCountToday`, bộ từ học gần đây, lịch sử ngắn. |
| `POST` | `/learning/sessions` | User | Header `Idempotency-Key` (bắt buộc)<br>Body: `{ source: 'DECK'\|'DAILY_REVIEW', mode: 'FLASHCARD'\|'QUIZ'\|'LISTENING'\|'TYPING'\|'MATCHING', deckId?, pathId?, limit? }` | Validate `DECK` bắt buộc `deckId`, `DAILY_REVIEW` không nhận `deckId`. Sinh items (`promptSnapshot` không chứa `answerSpec`). Trùng `(userId, startRequestKey)` trả lại đúng session đã tạo. |
| `GET` | `/learning/sessions` | User | `status?`, `mode?`, `page`, `limit` | Lịch sử các phiên học. |
| `GET` | `/learning/sessions/:sessionId` | User (Owner) | — | Chi tiết buổi học để tiếp tục (chỉ lộ đáp án của các câu đã trả lời). |
| `POST` | `/learning/sessions/:sessionId/items/:itemId/answer` | User (Owner) | `FLASHCARD`: `{ recallRating, responseMs? }`<br>`QUIZ/LISTENING/TYPING/MATCHING`: `{ submittedAnswer, responseMs? }` | Validate đúng loại đầu vào theo `session.mode`. Chấm điểm ở server, lưu `StudyAnswer`. Nếu phiên thuộc nhóm cập nhật SRS thì cập nhật `UserWordProgress` (SM-2 + optimistic lock `rowVersion`) và ghi `ReviewLog` trong cùng transaction. |
| `POST` | `/learning/sessions/:sessionId/complete` | User (Owner) | `{}` | Gọi `vocabstudy_complete_study_session(...)` + mở khóa Achievement idempotent trong cùng transaction. Trả màn hình tổng kết buổi học. |
| `POST` | `/learning/sessions/:sessionId/abandon` | User (Owner) | — | Chuyển session `IN_PROGRESS` sang `ABANDONED`. |

**Ví dụ Response `POST /learning/sessions/:sessionId/complete` (`200 OK`):**
```json
{
  "sessionId": "33333333-3333-3333-3333-333333333333",
  "wasNewlyCompleted": true,
  "itemCount": 10,
  "correctCount": 8,
  "incorrectCount": 2,
  "accuracyPercent": 80,
  "elapsedMs": 142500,
  "xpGranted": 30,
  "achievementXpGranted": 20,
  "newAchievements": [
    { "code": "FIRST_STUDY_DAY", "title": "Ngày học đầu tiên", "xpReward": 20 }
  ],
  "wordsToReview": [
    { "senseId": "44444444-4444-4444-4444-444444444444", "term": "empirical", "meaningVi": "dựa trên thực nghiệm" }
  ],
  "stats": {
    "xpTotal": 50,
    "level": 1,
    "currentStreak": 1
  }
}
```

---

### 3.9. Spaced Repetition System — SM-2 (`SrsModule` — Bước 18)

#### Công thức SM-2 tất định cho từng mức đánh giá (`RecallRating`)
- Công thức Ease Factor: `EF' = Math.max(1.30, round2(EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))))`
- Làm tròn ngày (`intervalDays`): dùng `Math.round(...)`, luôn `>= 1` ngày; `dueAt = reviewedAt + intervalDays * 86400s`.

| `RecallRating` | `q` | Thay đổi `EF` | `repetitionCount'` | Công thức `intervalDays'` |
|---|---|---|---|---|
| `AGAIN` | `0` | `max(1.30, EF - 0.80)` | `0` (`lapseCount + 1`) | `1` |
| `HARD` | `3` | `max(1.30, EF - 0.14)` | `rep + 1` | `rep === 0 → 1`; `rep === 1 → 4`; `rep >= 2 → Math.max(prevInterval + 1, Math.round(prevInterval * 1.2))` |
| `GOOD` | `4` | `max(1.30, EF + 0.00)` | `rep + 1` | `rep === 0 → 1`; `rep === 1 → 6`; `rep >= 2 → Math.round(prevInterval * EF')` |
| `EASY` | `5` | `max(1.30, EF + 0.10)` | `rep + 1` | `rep === 0 → 4`; `rep === 1 → 10`; `rep >= 2 → Math.max(Math.round(prevInterval * EF' * 1.3), Math.round(prevInterval * EF') + 1)` |

- Với phiên `DAILY_REVIEW` dùng `QUIZ/LISTENING/TYPING/MATCHING`: server tự ánh xạ `isCorrect = true → GOOD (4)`, `isCorrect = false → AGAIN (0)` để lưu `StudyAnswer.recallRating` và `ReviewLog` hợp lệ với `trg_review_log_origin`.
- **Quy tắc chuyển `SrsState` (đánh giá theo đúng thứ tự `if / else if / else`, phủ kín 100% mọi trường hợp):**
  1. Nếu `rating === 'AGAIN'` **hoặc** `repetitionCount' < 2` → **`LEARNING`**
  2. Ngược lại, nếu `repetitionCount' >= 4` **VÀ** `intervalDays' >= 21` **VÀ** `EF' >= 2.00` → **`MASTERED`**
  3. Ngược lại (mọi trường hợp còn lại có `repetitionCount' >= 2` — bao gồm cả khi `intervalDays' >= 21` nhưng `repetitionCount' < 4` hoặc `EF' < 2.00`) → **`REVIEW`**

| Method | Path | Quyền | Query | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/srs/due` | User | `deckId?`, `page`, `limit` | Danh sách từ đến hạn ôn (`dueAt <= now()`). |
| `GET` | `/srs/summary` | User | — | Đếm từ theo `NEW / LEARNING / REVIEW / MASTERED`, số từ đến hạn hôm nay, tổng lượt ôn. |
| `GET` | `/srs/progress/:senseId` | User | — | Tiến độ SM-2 hiện tại và lịch sử `review_logs` gần nhất của 1 mục từ. |

---

### 3.10. Gamification, Level, Timezone & Leaderboard (`GamificationModule` — Phase 3)

#### Quy tắc Múi giờ (Nhất quán MVP → v1.7)
- **Trong MVP (DB v1.6 hiện tại):** Cố định **`Asia/Ho_Chi_Minh`** cho cả **Streak**, **XP daily cap (200 XP/ngày cho `STUDY_SESSION`)** và **Leaderboard tuần/tháng** (tuần từ Thứ Hai 00:00 ICT, tháng từ ngày 1 lúc 00:00 ICT).
- **Lộ trình v1.7 (khi mở đa múi giờ):** Tạo migration cập nhật `vocabstudy_complete_study_session` để tách riêng **Streak** theo `user_preferences.timezone` (kèm cooldown đổi timezone chống hack streak), trong khi **XP daily cap** và **Leaderboard tuần/tháng** vẫn cố định `Asia/Ho_Chi_Minh`.

#### Công thức Level duy nhất (Single Source of Truth tại `common/utils/level.util.ts`)
- Ngưỡng XP tích lũy để đạt Level $L$ ($L \ge 1$): `xpForLevel(L) = 50 * (L - 1) * L`
  - Level 1: `0 XP` (cần 100 XP lên Level 2)
  - Level 2: `100 XP` (cần 200 XP lên Level 3)
  - Level 3: `300 XP` (cần 300 XP lên Level 4)
  - Level $L$ lên $L + 1$ cần thêm `100 * L` XP.
- Tính Level từ `xpTotal` (từ phương trình $50L^2 - 50L - \text{xpTotal} = 0$):
  `level = Math.floor((1 + Math.sqrt(1 + (8 * xpTotal) / 100)) / 2)`
  *(Kiểm chứng mốc: `0→Lv1`, `99→Lv1`, `100→Lv2`, `200→Lv2`, `299→Lv2`, `300→Lv3`, `600→Lv4`.)*

| Method | Path | Quyền | Query | Response / Ghi chú |
|---|---|---|---|---|
| `GET` | `/gamification/streak` | User | `days=30` | `currentStreak`, `longestStreak`, `lastQualifiedDate`, `timezone`, `qualifiedToday`, `calendar[]`. |
| `GET` | `/gamification/level` | User | — | `xpTotal`, `level`, `currentLevelXp`, `nextLevelXp`, `xpToNextLevel`. |
| `GET` | `/gamification/achievements` | User | — | Danh sách thành tích đang kích hoạt kèm `awardedAt` (null nếu chưa mở khóa). |
| `GET` | `/gamification/leaderboard` | Public | `period=weekly\|monthly\|all_time`, `page`, `limit` | Chỉ gồm user `status = ACTIVE` và `leaderboardVisible = true`. Tie-breaker theo `userId ASC`. Trả thêm `myRank` nếu đã đăng nhập. |

**Ví dụ Response `GET /gamification/leaderboard?period=weekly` (`200 OK`):**
```json
{
  "period": "weekly",
  "timezone": "Asia/Ho_Chi_Minh",
  "periodStart": "2026-12-14T00:00:00+07:00",
  "periodEnd": "2026-12-21T00:00:00+07:00",
  "items": [
    { "rank": 1, "userId": "...", "displayName": "Minh Anh", "avatarUrl": null, "xp": 940, "level": 4 }
  ],
  "myRank": { "rank": 12, "xp": 320, "level": 3, "leaderboardVisible": true },
  "meta": { "page": 1, "limit": 20, "total": 128, "totalPages": 7 }
}
```

---

### 3.11. Admin Portal (`AdminModule` — Phase 3)
> **Bảo mật bắt buộc:** Toàn bộ `/admin/*` yêu cầu `JwtAuthGuard` + `RolesGuard(ADMIN)` + `status = ACTIVE`. Tách rõ CRUD từng hành động để kiểm soát quyền và ghi `admin_audit_logs` đầy đủ.

#### Quản lý Người dùng & Tổng quan
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/admin/overview` | Admin | Thống kê tổng hợp (users, active users, GLOBAL vocab, public decks, open reports). |
| `GET` | `/admin/users` | Admin | Danh sách & tìm kiếm user (`status`, `role`, `search`, phân trang). |
| `PATCH` | `/admin/users/:userId/status` | Admin | Chỉ cho phép chuyển qua lại **`ACTIVE ↔ SUSPENDED`** (thu hồi `auth_sessions` khi khóa) + ghi `AdminAuditLog`. **Cấm kích hoạt lại tài khoản có `status = DELETED` (`422`)**. |
| `POST` | `/admin/users/:userId/anonymize` | Admin | Gọi `vocabstudy_anonymize_user($1)` + ghi `AdminAuditLog`. |

#### Quản lý Từ vựng `GLOBAL` (Tách rõ CRUD)
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/admin/vocabulary/global` | Admin | Danh sách & tìm kiếm từ `GLOBAL` (tùy chọn lọc đã archive). |
| `POST` | `/admin/vocabulary/global` | Admin | Tạo mới từ vựng `GLOBAL` (`ownerUserId = NULL`) kèm senses & examples + ghi `AdminAuditLog`. |
| `PATCH` | `/admin/vocabulary/global/:entryId` | Admin | Cập nhật metadata entry `GLOBAL` (`term`, `ipa`, `audioUrl`, `sourceNote`) + ghi `AdminAuditLog`. |
| `PATCH` | `/admin/vocabulary/global/senses/:senseId` | Admin | Cập nhật nghĩa/ví dụ của sense `GLOBAL` (tăng `contentVersion + 1`) + ghi `AdminAuditLog`. |
| `DELETE` | `/admin/vocabulary/global/:entryId` | Admin | Soft-archive entry `GLOBAL` (`archivedAt = now()`) + ghi `AdminAuditLog`. |
| `DELETE` | `/admin/vocabulary/global/senses/:senseId` | Admin | Soft-archive 1 sense `GLOBAL` (`archivedAt = now()`) + ghi `AdminAuditLog`. |

#### Quản lý Bộ từ `OFFICIAL` & Lộ trình (Tách rõ CRUD)
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/admin/decks/official` | Admin | Danh sách bộ từ `OFFICIAL`. |
| `POST` | `/admin/decks/official` | Admin | Tạo bộ từ `OFFICIAL` (chỉ chứa từ `GLOBAL`) + ghi `AdminAuditLog`. |
| `PATCH` | `/admin/decks/official/:deckId` | Admin | Cập nhật thông tin / thêm-gỡ-sắp xếp từ `GLOBAL` trong bộ `OFFICIAL` + ghi `AdminAuditLog`. |
| `DELETE` | `/admin/decks/official/:deckId` | Admin | Archive bộ từ `OFFICIAL` (trigger chặn nếu đang thuộc `LearningPath` đang xuất bản) + ghi `AdminAuditLog`. |
| `POST` | `/admin/decks/official/:deckId/transfer` | Admin | Chuyển quyền sở hữu bộ `OFFICIAL` sang Admin `ACTIVE` khác bằng `SELECT vocabstudy_transfer_official_deck($1, $2, $3)`. |
| `GET` | `/admin/roadmaps` | Admin | Danh sách tất cả lộ trình (nháp + đã xuất bản). |
| `POST` | `/admin/roadmaps` | Admin | Tạo lộ trình mới (`isPublished = false`) + ghi `AdminAuditLog`. |
| `PATCH` | `/admin/roadmaps/:pathId` | Admin | Cập nhật thông tin lộ trình & sắp xếp danh sách `OFFICIAL` decks + ghi `AdminAuditLog`. |
| `POST` | `/admin/roadmaps/:pathId/publish` | Admin | Xuất bản lộ trình (trigger tự kiểm tra toàn bộ deck bên trong phải `OFFICIAL + PUBLIC + ACTIVE`) + ghi `AdminAuditLog`. |
| `DELETE` | `/admin/roadmaps/:pathId` | Admin | Hủy xuất bản / xóa lộ trình nháp + ghi `AdminAuditLog`. |

#### Kiểm duyệt, Cấu hình & Audit Log
| Method | Path | Quyền | Mô tả |
|---|---|---|---|
| `GET` | `/admin/reports` | Admin | Danh sách báo cáo vi phạm (`status=OPEN\|REVIEWING\|RESOLVED\|REJECTED`). |
| `PATCH` | `/admin/reports/:reportId` | Admin | Xử lý báo cáo + tùy chọn ẩn/gỡ deck (`HIDDEN`/`REMOVED`) + ghi `AdminAuditLog`. |
| `GET` / `PUT` | `/admin/settings/:key` | Admin | Đọc / cập nhật `system_settings` (vd: `community.facebook_url` phải bắt đầu bằng `https://`) + ghi `AdminAuditLog`. |
| `GET` | `/admin/audit-logs` | Admin | Tra cứu nhật ký quản trị (`admin_audit_logs`, lọc theo `actorAdminId`, `action`, `targetType`). |

---

## 4. Ranh giới AI Service (Phase 4 — Dự kiến)
- Frontend không gọi trực tiếp Python FastAPI (`services/ai-service`).
- NestJS mở các endpoint proxy dưới `/api/v1/ai/*` (xác thực JWT, rate-limit, kiểm tra hạn mức chi phí, timeout và validate schema đầu ra), giao tiếp nội bộ với `services/ai-service` bằng shared service token.

---

## 5. Lộ trình triển khai API theo Vertical Slice (Giai đoạn 3)
1. **Cột mốc 1 (Bước 11–14):** `Auth` → `Users` → `Vocabulary` → `Decks` *(chạy trọn luồng: Đăng ký → OTP → Đăng nhập → Tạo bộ từ → Thêm từ → Test sạch trên Swagger)*.
2. **Cột mốc 2 (Bước 15–18):** `Roadmaps` → `Learning (5 chế độ)` → `Study History` → `SRS (SM-2)`.
3. **Cột mốc 3 (Phase 3):** `Gamification` → `Media Upload (R2/S3)` → `Community (Publish/Republish, Bookmark, Report)` → `Admin Portal`.
