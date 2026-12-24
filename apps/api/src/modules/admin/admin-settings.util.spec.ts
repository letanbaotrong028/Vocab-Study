import {
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import {
  deterministicSettingTargetUuid,
  normalizeSettingKey,
  rethrowMappedAdminPgError,
  validateAdminSettingValue,
  validateOptionalAudioUrl,
} from './admin-settings.util';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('admin-settings.util', () => {
  describe('normalizeSettingKey & validateAdminSettingValue', () => {
    it('accepts allowlisted community.facebook_url and rejects unknown or secret keys', () => {
      expect(normalizeSettingKey('  COMMUNITY.Facebook_Url ')).toBe('community.facebook_url');
      expect(() => normalizeSettingKey('jwt.secret')).toThrow(BadRequestException);
      expect(() => normalizeSettingKey('')).toThrow(BadRequestException);
    });

    it('validates https:// URL for community.facebook_url and returns null when clearing', () => {
      expect(
        validateAdminSettingValue(
          'community.facebook_url',
          ' https://www.facebook.com/vocabstudy ',
        ),
      ).toBe('https://www.facebook.com/vocabstudy');
      expect(validateAdminSettingValue('community.facebook_url', null)).toBeNull();
      expect(validateAdminSettingValue('community.facebook_url', '   ')).toBeNull();

      expect(() =>
        validateAdminSettingValue('community.facebook_url', 'http://facebook.com/vocabstudy'),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAdminSettingValue('community.facebook_url', 'javascript:alert(1)'),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAdminSettingValue('community.facebook_url', 'https://user:pass@facebook.com/x'),
      ).toThrow(BadRequestException);
    });
  });

  describe('validateOptionalAudioUrl', () => {
    it('accepts valid HTTPS audioUrl or null/undefined and rejects http or credentials', () => {
      expect(validateOptionalAudioUrl(undefined)).toBeUndefined();
      expect(validateOptionalAudioUrl(null)).toBeNull();
      expect(validateOptionalAudioUrl('  ')).toBeNull();
      expect(validateOptionalAudioUrl('https://cdn.example.com/audio/word.mp3')).toBe(
        'https://cdn.example.com/audio/word.mp3',
      );
      expect(() => validateOptionalAudioUrl('http://cdn.example.com/a.mp3')).toThrow(
        BadRequestException,
      );
      expect(() => validateOptionalAudioUrl('https://u:p@cdn.example.com/a.mp3')).toThrow(
        BadRequestException,
      );
    });
  });

  describe('deterministicSettingTargetUuid', () => {
    it('generates a stable RFC 4122 UUID for string setting keys', () => {
      const first = deterministicSettingTargetUuid('community.facebook_url');
      const second = deterministicSettingTargetUuid('community.facebook_url');
      expect(first).toBe(second);
      expect(first).toMatch(UUID_REGEX);
    });
  });

  describe('rethrowMappedAdminPgError', () => {
    it('maps P2002 to ConflictException and trigger messages to UnprocessableEntityException', () => {
      const p2002 = new Prisma.PrismaClientKnownRequestError('Unique failed', {
        code: 'P2002',
        clientVersion: '7.0.0',
      });
      expect(() => rethrowMappedAdminPgError(p2002)).toThrow(ConflictException);
      expect(() =>
        rethrowMappedAdminPgError(
          new Error('Cannot hide an official deck while its learning path is published'),
        ),
      ).toThrow(UnprocessableEntityException);
      expect(() =>
        rethrowMappedAdminPgError(new Error('OFFICIAL decks may contain only GLOBAL vocabulary')),
      ).toThrow(UnprocessableEntityException);
    });
  });
});
