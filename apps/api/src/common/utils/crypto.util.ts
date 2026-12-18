import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';

const SCRYPT_KEY_LENGTH = 64;
const DUMMY_SALT = '00000000000000000000000000000000';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Formats password hashes identically to prisma/seed.ts:
 *   scrypt$<16-byte-hex-salt>$<64-byte-hex-derived-key>
 */
export function hashPassword(plainPassword: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string | null): boolean {
  if (!storedHash) {
    // Perform dummy scrypt work to reduce user-existence timing side channels.
    scryptSync(plainPassword, DUMMY_SALT, SCRYPT_KEY_LENGTH);
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    scryptSync(plainPassword, DUMMY_SALT, SCRYPT_KEY_LENGTH);
    return false;
  }

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== SCRYPT_KEY_LENGTH * 2) {
    return false;
  }

  const derivedBuffer = scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH);
  const expectedBuffer = Buffer.from(expectedHex, 'hex');
  if (derivedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(derivedBuffer, expectedBuffer);
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  return randomInt(0, max).toString().padStart(digits, '0');
}

/**
 * Computes HMAC-SHA256 bound to secret pepper + challengeId + email + purpose + otp.
 * NEVER uses plain SHA-256 of a 6-digit OTP.
 */
export function hashOtp(
  pepper: string,
  challengeId: string,
  normalizedEmail: string,
  purpose: string,
  otp: string,
): string {
  const context = `${challengeId}:${normalizedEmail}:${purpose}:${otp}`;
  return createHmac('sha256', pepper).update(context).digest('hex');
}

export function verifyOtpHash(
  pepper: string,
  challengeId: string,
  normalizedEmail: string,
  purpose: string,
  otp: string,
  expectedDigestHex: string,
): boolean {
  const actualHex = hashOtp(pepper, challengeId, normalizedEmail, purpose, otp);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedDigestHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function generateOpaqueRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

export function hashRefreshToken(pepper: string, rawToken: string): string {
  return createHmac('sha256', pepper).update(rawToken).digest('hex');
}

/**
 * Extracts a valid IPv4/IPv6 string suitable for PostgreSQL INET column, or null.
 */
export function extractClientIp(request: Request): string | null {
  const forwarded = request.headers['x-forwarded-for'];
  const rawCandidate =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim()
      : Array.isArray(forwarded)
        ? forwarded[0]?.split(',')[0]?.trim()
        : request.ip || request.socket?.remoteAddress || '';

  if (!rawCandidate) {
    return null;
  }

  const cleaned = rawCandidate.startsWith('::ffff:') ? rawCandidate.slice(7) : rawCandidate;
  return isIP(cleaned) ? cleaned : null;
}
