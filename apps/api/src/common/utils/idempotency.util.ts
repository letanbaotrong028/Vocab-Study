import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{1,100}$/;

/**
 * Validates the `Idempotency-Key` HTTP header per API_SPEC.md Section 1.3:
 * opaque string of 1..100 characters matching `^[A-Za-z0-9._:-]{1,100}$`.
 */
export function validateIdempotencyKeyHeader(rawHeader: string | string[] | undefined): string {
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';

  if (!trimmed) {
    throw new BadRequestException('Thiếu header bắt buộc Idempotency-Key');
  }

  if (!IDEMPOTENCY_KEY_REGEX.test(trimmed)) {
    throw new BadRequestException(
      'Header Idempotency-Key không hợp lệ (1-100 ký tự gồm chữ, số, ".", "_", ":", "-")',
    );
  }

  return trimmed;
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }

  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const canonicalObj: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    if (record[key] !== undefined) {
      canonicalObj[key] = canonicalizeValue(record[key]);
    }
  }
  return canonicalObj;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

/**
 * Computes a lowercase 64-character SHA-256 hex digest over canonicalized request parameters
 * (satisfies PostgreSQL CHECK `request_hash ~ '^[0-9a-f]{64}$'`).
 */
export function computeIdempotencyRequestHash(payload: unknown): string {
  return createHash('sha256').update(canonicalJsonStringify(payload)).digest('hex');
}
