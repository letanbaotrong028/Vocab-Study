import type { Request } from 'express';
import {
  extractClientIp,
  generateNumericOtp,
  generateOpaqueRefreshToken,
  hashOtp,
  hashPassword,
  hashRefreshToken,
  normalizeEmail,
  verifyOtpHash,
  verifyPassword,
} from './crypto.util';

describe('crypto.util (Unit)', () => {
  it('normalizes email by trimming and lowercasing', () => {
    expect(normalizeEmail('  User.Name@Example.COM  ')).toBe('user.name@example.com');
  });

  it('hashes and verifies passwords with scrypt and unique salts', () => {
    const hash1 = hashPassword('StrongPass123!');
    const hash2 = hashPassword('StrongPass123!');

    expect(hash1).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(hash1).not.toBe(hash2);
    expect(verifyPassword('StrongPass123!', hash1)).toBe(true);
    expect(verifyPassword('WrongPass123!', hash1)).toBe(false);
    expect(verifyPassword('StrongPass123!', null)).toBe(false);
    expect(verifyPassword('StrongPass123!', 'invalid-format')).toBe(false);
  });

  it('generates 6-digit numeric OTPs and binds HMAC-SHA256 to full challenge context', () => {
    const otp = generateNumericOtp(6);
    expect(otp).toMatch(/^\d{6}$/);

    const pepper = 'super-secret-pepper-at-least-32-chars';
    const digest = hashOtp(pepper, 'chal-1', 'a@b.com', 'VERIFY_EMAIL', otp);

    expect(verifyOtpHash(pepper, 'chal-1', 'a@b.com', 'VERIFY_EMAIL', otp, digest)).toBe(true);
    expect(verifyOtpHash(pepper, 'chal-2', 'a@b.com', 'VERIFY_EMAIL', otp, digest)).toBe(false);
    expect(verifyOtpHash(pepper, 'chal-1', 'x@b.com', 'VERIFY_EMAIL', otp, digest)).toBe(false);
    expect(verifyOtpHash(pepper, 'chal-1', 'a@b.com', 'RESET_PASSWORD', otp, digest)).toBe(false);
    expect(verifyOtpHash(pepper, 'chal-1', 'a@b.com', 'VERIFY_EMAIL', '000000', digest)).toBe(
      otp === '000000',
    );
  });

  it('generates unique opaque refresh tokens and deterministic HMAC digests', () => {
    const t1 = generateOpaqueRefreshToken();
    const t2 = generateOpaqueRefreshToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(60);

    const pepper = 'refresh-pepper-at-least-32-chars-long';
    const d1 = hashRefreshToken(pepper, t1);
    const d2 = hashRefreshToken(pepper, t1);
    expect(d1).toBe(d2);
    expect(d1).toMatch(/^[0-9a-f]{64}$/);
  });

  it('extracts only valid IPv4/IPv6 strings for PostgreSQL INET columns', () => {
    const reqIpv4 = {
      headers: { 'x-forwarded-for': '203.0.113.42, 10.0.0.1' },
      ip: '127.0.0.1',
    } as unknown as Request;
    expect(extractClientIp(reqIpv4)).toBe('203.0.113.42');

    const reqMappedV6 = {
      headers: {},
      ip: '::ffff:127.0.0.1',
    } as unknown as Request;
    expect(extractClientIp(reqMappedV6)).toBe('127.0.0.1');

    const reqInvalid = {
      headers: { 'x-forwarded-for': 'not-an-ip' },
      ip: 'also-invalid',
    } as unknown as Request;
    expect(extractClientIp(reqInvalid)).toBeNull();
  });
});
