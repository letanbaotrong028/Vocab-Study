-- AlterTable
ALTER TABLE "idempotency_records" ADD COLUMN "request_hash" VARCHAR(64) NOT NULL;

-- Ensure request_hash is always a lowercase 64-char SHA-256 hex digest
ALTER TABLE "idempotency_records"
  ADD CONSTRAINT idempotency_records_request_hash_ck CHECK (request_hash ~ '^[0-9a-f]{64}$');
