import { BadRequestException } from '@nestjs/common';
import {
  canonicalJsonStringify,
  computeIdempotencyRequestHash,
  validateIdempotencyKeyHeader,
} from './idempotency.util';

describe('idempotency.util', () => {
  describe('validateIdempotencyKeyHeader', () => {
    it('accepts valid opaque keys (UUID, alphanumeric, ".", "_", ":", "-") and trims whitespace', () => {
      expect(validateIdempotencyKeyHeader('repub-2026-12-20:001_v1.0')).toBe(
        'repub-2026-12-20:001_v1.0',
      );
      expect(validateIdempotencyKeyHeader('  550e8400-e29b-41d4-a716-446655440000  ')).toBe(
        '550e8400-e29b-41d4-a716-446655440000',
      );
      expect(validateIdempotencyKeyHeader(['first-key', 'second-key'])).toBe('first-key');
      expect(validateIdempotencyKeyHeader('a'.repeat(100))).toBe('a'.repeat(100));
    });

    it('rejects missing, empty, overly long, or malformed headers with BadRequestException', () => {
      expect(() => validateIdempotencyKeyHeader(undefined)).toThrow(BadRequestException);
      expect(() => validateIdempotencyKeyHeader('')).toThrow(BadRequestException);
      expect(() => validateIdempotencyKeyHeader('   ')).toThrow(BadRequestException);
      expect(() => validateIdempotencyKeyHeader('a'.repeat(101))).toThrow(BadRequestException);
      expect(() => validateIdempotencyKeyHeader('key with spaces')).toThrow(BadRequestException);
      expect(() => validateIdempotencyKeyHeader('key/with/slash')).toThrow(BadRequestException);
      expect(() => validateIdempotencyKeyHeader('key$special')).toThrow(BadRequestException);
    });
  });

  describe('canonicalJsonStringify & computeIdempotencyRequestHash', () => {
    it('produces identical canonical JSON and SHA-256 hex digest regardless of key ordering', () => {
      const payloadA = {
        action: 'CLONE_DECK',
        deckId: '11111111-1111-4111-8111-111111111111',
        title: 'IELTS',
        folderId: null,
        nested: { b: 2, a: 1, ignored: undefined },
      };
      const payloadB = {
        nested: { a: 1, b: 2 },
        folderId: null,
        title: 'IELTS',
        deckId: '11111111-1111-4111-8111-111111111111',
        action: 'CLONE_DECK',
      };

      expect(canonicalJsonStringify(payloadA)).toBe(canonicalJsonStringify(payloadB));

      const hashA = computeIdempotencyRequestHash(payloadA);
      const hashB = computeIdempotencyRequestHash(payloadB);
      expect(hashA).toBe(hashB);
      expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    });

    it('produces distinct SHA-256 digests when payload values differ', () => {
      const hashIelts = computeIdempotencyRequestHash({
        action: 'CLONE_DECK',
        deckId: '11111111-1111-4111-8111-111111111111',
        title: 'IELTS',
        folderId: null,
      });
      const hashToeic = computeIdempotencyRequestHash({
        action: 'CLONE_DECK',
        deckId: '11111111-1111-4111-8111-111111111111',
        title: 'TOEIC',
        folderId: null,
      });

      expect(hashIelts).not.toBe(hashToeic);
    });

    it('preserves array order when computing canonical request hash', () => {
      const hash1 = computeIdempotencyRequestHash({ ids: ['a', 'b'] });
      const hash2 = computeIdempotencyRequestHash({ ids: ['b', 'a'] });
      expect(hash1).not.toBe(hash2);
    });
  });
});
