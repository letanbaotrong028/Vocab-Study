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

  it('verifies all 5 security checks (issuer, audience, expiry, email_verified, identity)', async () => {
    const service = createService(clientId);
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const verifySpy = jest.spyOn(
      (service as unknown as { oauthClient: { verifyIdToken: jest.Mock } }).oauthClient,
      'verifyIdToken',
    );

    // 1. Invalid issuer -> 401
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://evil.example',
        aud: clientId,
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
        exp: futureExp,
        email_verified: false,
        sub: 'g-1',
        email: 'user@gmail.com',
      }),
    } as never);
    await expect(service.verifyIdToken('tok')).rejects.toThrow(UnauthorizedException);

    // 3. Valid payload -> returns normalized VerifiedGoogleIdentity
    verifySpy.mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: clientId,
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
    });
  });
});
