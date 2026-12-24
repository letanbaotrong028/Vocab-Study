import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { extractPgErrorText } from '../decks/deck-pg-error.util';

export const PUBLIC_SETTING_KEYS = ['community.facebook_url'] as const;
export const ALLOWED_ADMIN_SETTING_KEYS = ['community.facebook_url'] as const;
export type AllowedAdminSettingKey = (typeof ALLOWED_ADMIN_SETTING_KEYS)[number];

export const ROADMAP_SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const ADMIN_MAX_PAGE = 10_000;
export const ADMIN_MAX_LIMIT = 100;

export function normalizeSettingKey(rawKey: string): AllowedAdminSettingKey {
  const normalized = rawKey.trim().toLowerCase();
  if (!(ALLOWED_ADMIN_SETTING_KEYS as readonly string[]).includes(normalized)) {
    throw new BadRequestException(
      `Khóa cấu hình '${normalized || rawKey}' không nằm trong danh sách cho phép (${ALLOWED_ADMIN_SETTING_KEYS.join(', ')})`,
    );
  }
  return normalized as AllowedAdminSettingKey;
}

/**
 * Validates and normalizes a `system_settings` value for an allowlisted key.
 * Returns `null` when clearing the setting (caller should delete the row so DB CHECK constraints stay satisfied).
 */
export function validateAdminSettingValue(
  key: AllowedAdminSettingKey,
  rawValue: string | null,
): string | null {
  if (rawValue === null) {
    return null;
  }

  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (key === 'community.facebook_url') {
    if (trimmed.length > 500) {
      throw new BadRequestException('URL cộng đồng Facebook không được vượt quá 500 ký tự');
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException('community.facebook_url phải là một URL hợp lệ');
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      throw new BadRequestException('community.facebook_url bắt buộc phải bắt đầu bằng https://');
    }
    if (parsed.username || parsed.password) {
      throw new BadRequestException('community.facebook_url không được chứa thông tin xác thực');
    }
    return trimmed;
  }

  return trimmed;
}

/**
 * Validates an optional audioUrl for GLOBAL vocabulary entries (HTTPS only, no credentials, max 2048 chars).
 */
export function validateOptionalAudioUrl(
  rawUrl: string | null | undefined,
): string | null | undefined {
  if (rawUrl === undefined) {
    return undefined;
  }
  if (rawUrl === null) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > 2048) {
    throw new BadRequestException('audioUrl không được vượt quá 2048 ký tự');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('audioUrl không đúng định dạng URL');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw new BadRequestException(
      'audioUrl bắt buộc sử dụng HTTPS hợp lệ và không chứa thông tin đăng nhập',
    );
  }
  return trimmed;
}

/**
 * Produces a deterministic valid UUID (v5-formatted SHA-256) for `admin_audit_logs.target_id`
 * when the target resource uses a string primary key (such as `system_settings.key`).
 */
export function deterministicSettingTargetUuid(key: string): string {
  const bytes = createHash('sha256')
    .update(`vocabstudy:system_setting:${key}`)
    .digest()
    .subarray(0, 16);
  // Set RFC 4122 version (5) and variant (10xx) bits
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Translates PostgreSQL trigger / constraint / workflow function errors raised during Admin operations
 * into clear NestJS HTTP exceptions instead of leaking raw 500 database errors.
 */
export function rethrowMappedAdminPgError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new ConflictException('Dữ liệu bị trùng khóa duy nhất (slug, thuật ngữ hoặc vị trí)');
  }

  const msg = extractPgErrorText(error);

  if (msg.includes('New admin must be different from actor')) {
    throw new UnprocessableEntityException(
      'Quản trị viên nhận chuyển quyền phải khác với người thực hiện',
    );
  }
  if (msg.includes('Transfer requires two active administrator accounts')) {
    throw new UnprocessableEntityException(
      'Chuyển quyền bộ từ OFFICIAL yêu cầu cả hai tài khoản đều là ADMIN đang hoạt động (ACTIVE)',
    );
  }
  if (msg.includes('Deck must be an active OFFICIAL deck')) {
    throw new NotFoundException('Không tìm thấy bộ từ OFFICIAL đang hoạt động');
  }
  if (
    msg.includes('OFFICIAL decks may contain only GLOBAL vocabulary') ||
    msg.includes('Convert legacy OFFICIAL deck content to GLOBAL before transfer')
  ) {
    throw new UnprocessableEntityException(
      'Bộ từ OFFICIAL chỉ được phép chứa từ vựng hệ thống GLOBAL',
    );
  }
  if (msg.includes('Cannot hide an official deck while its learning path is published')) {
    throw new UnprocessableEntityException(
      'Không thể ẩn, gỡ hoặc lưu trữ bộ từ OFFICIAL đang nằm trong lộ trình đã xuất bản',
    );
  }
  if (msg.includes('Published learning path contains a non-public or hidden deck')) {
    throw new UnprocessableEntityException(
      'Không thể xuất bản lộ trình khi còn bộ từ chưa công khai, bị ẩn hoặc đã lưu trữ',
    );
  }
  if (msg.includes('A published path requires a public active official deck')) {
    throw new UnprocessableEntityException(
      'Lộ trình đã xuất bản chỉ được gắn bộ từ OFFICIAL đang PUBLIC và ACTIVE',
    );
  }
  if (msg.includes('Learning path may only contain OFFICIAL decks')) {
    throw new UnprocessableEntityException('Lộ trình học chỉ được phép chứa bộ từ OFFICIAL');
  }
  if (msg.includes('Transfer OFFICIAL decks before anonymizing this account')) {
    throw new UnprocessableEntityException(
      'Cần chuyển quyền sở hữu toàn bộ bộ từ OFFICIAL trước khi ẩn danh tài khoản này',
    );
  }
  if (msg.includes('Archived vocabulary cannot be added to a deck')) {
    throw new UnprocessableEntityException('Không thể thêm từ vựng đã lưu trữ vào bộ từ');
  }

  throw error;
}
