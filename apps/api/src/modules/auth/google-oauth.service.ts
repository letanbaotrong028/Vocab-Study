import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import { normalizeEmail } from '../../common/utils/crypto.util';
import { GOOGLE_ALLOWED_ISSUERS } from './auth.constants';

export const GOOGLE_TOKEN_MAX_CLOCK_SKEW_SECONDS = 300;

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  iat?: number;
}

@Injectable()
export class GoogleOAuthService {
  private readonly oauthClient: OAuth2Client;
  private readonly clientId: string | undefined;

  constructor(private readonly configService: ConfigService) {
    this.clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim() || undefined;
    this.oauthClient = new OAuth2Client(this.clientId);
  }

  /**
   * Verifies all 5 mandatory checks from API_SPEC.md Section 3.3:
   * 1. Cryptographic signature (Google JWKS via google-auth-library)
   * 2. issuer in ['accounts.google.com', 'https://accounts.google.com']
   * 3. audience === GOOGLE_CLIENT_ID
   * 4. token timestamps: valid iat (not too far in future, iat < exp) and exp > now
   * 5. email_verified === true
   */
  async verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
    if (!this.clientId) {
      throw new ServiceUnavailableException(
        'Google Sign-In chưa được cấu hình trên máy chủ (thiếu GOOGLE_CLIENT_ID)',
      );
    }

    let payload;
    try {
      const ticket = await this.oauthClient.verifyIdToken({
        idToken,
        audience: this.clientId,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Google ID token không hợp lệ hoặc đã hết hạn');
    }

    if (!payload) {
      throw new UnauthorizedException('Không thể đọc thông tin từ Google ID token');
    }

    if (!payload.iss || !GOOGLE_ALLOWED_ISSUERS.has(payload.iss)) {
      throw new UnauthorizedException('Google token issuer không hợp lệ');
    }

    const audValid = Array.isArray(payload.aud)
      ? payload.aud.includes(this.clientId)
      : payload.aud === this.clientId;
    if (!audValid) {
      throw new UnauthorizedException('Google token audience không khớp');
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSeconds) {
      throw new UnauthorizedException('Google ID token đã hết hạn');
    }

    if (
      typeof payload.iat !== 'number' ||
      !Number.isFinite(payload.iat) ||
      payload.iat <= 0 ||
      payload.iat > nowSeconds + GOOGLE_TOKEN_MAX_CLOCK_SKEW_SECONDS ||
      payload.iat >= payload.exp
    ) {
      throw new UnauthorizedException('Google ID token có thời điểm phát hành (iat) không hợp lệ');
    }

    if (payload.email_verified !== true) {
      throw new UnauthorizedException('Email tài khoản Google chưa được xác minh');
    }

    if (!payload.sub || !payload.email) {
      throw new UnauthorizedException('Google ID token thiếu thông tin định danh bắt buộc');
    }

    const normalizedEmail = normalizeEmail(payload.email);
    const displayName = (payload.name?.trim() || normalizedEmail.split('@')[0] || 'Learner').slice(
      0,
      80,
    );
    const avatarUrl =
      typeof payload.picture === 'string' && payload.picture.startsWith('https://')
        ? payload.picture
        : null;

    return {
      sub: payload.sub,
      email: normalizedEmail,
      displayName,
      avatarUrl,
      iat: payload.iat,
    };
  }
}
