-- CreateEnum
CREATE TYPE "MediaPurpose" AS ENUM ('AVATAR', 'DECK_COVER', 'ROADMAP_COVER');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DELETED');

-- CreateTable
CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "response_status" INTEGER NOT NULL,
    "resource_id" UUID,
    "response_body" JSONB,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "purpose" "MediaPurpose" NOT NULL,
    "status" "MediaStatus" NOT NULL DEFAULT 'PENDING',
    "object_key" VARCHAR(512) NOT NULL,
    "public_url" TEXT,
    "mime_type" VARCHAR(64) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_user_id_action_idempotency_key_key" ON "idempotency_records"("user_id", "action", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_object_key_key" ON "media_assets"("object_key");

-- CreateIndex
CREATE INDEX "media_assets_owner_user_id_status_created_at_idx" ON "media_assets"("owner_user_id", "status", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Additional PostgreSQL CHECK invariants for idempotency_records and media_assets
ALTER TABLE "idempotency_records"
  ADD CONSTRAINT idempotency_records_action_ck CHECK (length(btrim(action)) > 0),
  ADD CONSTRAINT idempotency_records_key_ck CHECK (length(btrim(idempotency_key)) > 0),
  ADD CONSTRAINT idempotency_records_status_ck CHECK (response_status >= 100 AND response_status <= 599),
  ADD CONSTRAINT idempotency_records_expiry_ck CHECK (expires_at > created_at);

ALTER TABLE "media_assets"
  ADD CONSTRAINT media_assets_object_key_ck CHECK (length(btrim(object_key)) > 0),
  ADD CONSTRAINT media_assets_mime_ck CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  ADD CONSTRAINT media_assets_size_ck CHECK (
    (purpose = 'AVATAR' AND size_bytes > 0 AND size_bytes <= 2097152)
    OR (purpose IN ('DECK_COVER', 'ROADMAP_COVER') AND size_bytes > 0 AND size_bytes <= 5242880)
  ),
  ADD CONSTRAINT media_assets_confirmed_ck CHECK (
    status <> 'CONFIRMED'
    OR (public_url IS NOT NULL AND left(public_url, 8) = 'https://' AND confirmed_at IS NOT NULL)
  );
