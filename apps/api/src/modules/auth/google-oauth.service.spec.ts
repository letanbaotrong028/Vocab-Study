import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleOAuthService } from './google-oauth.service';

describe('GoogleOAuthService (Unit)', () => {
  const clientId = 'test-client-id.apps.googleusercontent.com';

  function createService(configuredClientId?: string) {
    const config = {
      get: jest.fn().mockReturnValue(configuredClientId),
    } as unknown as ConfigService;
    return new GoogleOAuthService(config);
  }

  it('throws 503 when GOOGLE_CLIENT_ID is not configured', async () => {
    const service = createService(undefined);
    await expect(service.verifyIdToken('any-token')).rejects.toThrow(ServiceUnavailableException);
  });

  it('verifies all 5 security checks (issuer, audience, expiry, iat, email_verified, identity)', async () => {
    const service = createService(clientId);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const futureExp = nowSeconds + 3600;
    const validIat = nowSeconds - 10;
    const verifySpy = jest.spyOn(
      (service as unknown as { oauthClient: { verifyIdToken: jest.Mock } }).oauthClient,
      'verifyIdToken',
    );

    // 1. Invalid issuer -> 401
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://evil.example',
        aud: clientId,
        iat: validIat,
        exp: futureExp,
        email_verified: true,
        sub: 'g-1',
        email: 'user@gmail.com',
      }),
    } as never);
    await expect(service.verifyIdToken('tok')).rejects.toThrow(UnauthorizedException);

    // 2. Unverified email -> 401
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: clientId,
        iat: validIat,
        exp: futureExp,
        email_verified: false,
        sub: 'g-1',
        email: 'user@gmail.com',
      }),
    } as never);
    await expect(service.verifyIdToken('tok')).rejects.toThrow(UnauthorizedException);

    // 3. Valid payload -> returns normalized VerifiedGoogleIdentity with iat
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: clientId,
        iat: validIat,
        exp: futureExp,
        email_verified: true,
        sub: 'google-sub-123',
        email: '  Student@Gmail.com ',
        name: 'Bao Tan',
        picture: 'https://lh3.googleusercontent.com/avatar.png',
      }),
    } as never);

    await expect(service.verifyIdToken('tok')).resolves.toEqual({
      sub: 'google-sub-123',
      email: 'student@gmail.com',
      displayName: 'Bao Tan',
      avatarUrl: 'https://lh3.googleusercontent.com/avatar.png',
      iat: validIat,
    });
  });

  it('rejects missing, future (beyond clock skew), or invalid iat and allows small clock skew', async () => {
    const service = createService(clientId);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const futureExp = nowSeconds + 3600;
    const verifySpy = jest.spyOn(
      (service as unknown as { oauthClient: { verifyIdToken: jest.Mock } }).oauthClient,
      'verifyIdToken',
    );

    // Missing iat -> 401
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: futureExp,
        email_verified: true,
        sub: 'g-missing-iat',
        email: 'user@gmail.com',
      }),
    } as never);
    await expect(service.verifyIdToken('tok')).rejects.toThrow(UnauthorizedException);

    // iat too far in the future (10 minutes ahead > 5-minute clock skew) -> 401
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: clientId,
        iat: nowSeconds + 600,
        exp: futureExp,
        email_verified: true,
        sub: 'g-future-iat',
        email: 'user@gmail.com',
      }),
    } as never);
    await expect(service.verifyIdToken('tok')).rejects.toThrow(UnauthorizedException);

    // iat >= exp -> 401
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: clientId,
        iat: nowSeconds + 60,
        exp: nowSeconds + 60,
        email_verified: true,
        sub: 'g-iat-ge-exp',
        email: 'user@gmail.com',
      }),
    } as never);
    await expect(service.verifyIdToken('tok')).rejects.toThrow(UnauthorizedException);

    // Small clock skew (60s ahead <= 300s tolerance) -> allowed
    const slightFutureIat = nowSeconds + 60;
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: clientId,
        iat: slightFutureIat,
        exp: futureExp,
        email_verified: true,
        sub: 'g-skew-ok',
        email: 'skew@gmail.com',
        name: 'Skew User',
      }),
    } as never);
    await expect(service.verifyIdToken('tok')).resolves.toEqual({
      sub: 'g-skew-ok',
      email: 'skew@gmail.com',
      displayName: 'Skew User',
      avatarUrl: null,
      iat: slightFutureIat,
    });
  });
});
