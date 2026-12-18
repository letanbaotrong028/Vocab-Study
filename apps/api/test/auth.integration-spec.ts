import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { REFRESH_TOKEN_COOKIE_NAME } from '../src/modules/auth/auth.constants';
import { AuthMailService, type SendOtpEmailParams } from '../src/modules/auth/auth-mail.service';
import {
  GoogleOAuthService,
  type VerifiedGoogleIdentity,
} from '../src/modules/auth/google-oauth.service';
import { PrismaService } from '../src/prisma/prisma.service';

function extractCookieHeader(setCookieHeader: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = cookies.find((c) => c.startsWith(`${REFRESH_TOKEN_COOKIE_NAME}=`));
  if (!match) {
    throw new Error(`Expected ${REFRESH_TOKEN_COOKIE_NAME} in Set-Cookie header`);
  }
  return match.split(';')[0];
}

describe('Authentication Module Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];
  const googleVerifyMock = jest.fn<Promise<VerifiedGoogleIdentity>, [string]>();
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthMailService)
      .useValue({
        sendOtpEmail: jest.fn(async (params: SendOtpEmailParams) => {
          sentEmails.push(params);
        }),
      })
      .overrideProvider(GoogleOAuthService)
      .useValue({
        verifyIdToken: googleVerifyMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.enableCors({
      origin: ['http://localhost:3000'],
      credentials: true,
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());

    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      const users = await prisma.user.findMany({
        where: { email: { in: createdEmails } },
        select: { id: true },
      });
      const ids = users.map((u) => u.id);
      if (ids.length > 0) {
        await prisma.userStats.deleteMany({ where: { userId: { in: ids } } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    }
    await app.close();
  });

  function lastOtpFor(email: string, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD'): string {
    const match = [...sentEmails]
      .reverse()
      .find((entry) => entry.to === email && entry.purpose === purpose);
    if (!match) {
      throw new Error(`No OTP captured for ${email} (${purpose})`);
    }
    return match.otp;
  }

  it('1. Full Register -> Verify OTP -> HttpOnly Cookie + Access Token -> GET /auth/me', async () => {
    const email = `auth-reg-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    // Register
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Test Learner', email, password: 'StrongPassword1!' })
      .expect(201);
    expect(regRes.body.email).toBe(email);

    // Duplicate register -> 409
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Duplicate', email, password: 'StrongPassword1!' })
      .expect(409);

    // Login before verification -> 403
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'StrongPassword1!' })
      .expect(403);

    // Wrong OTP -> 400
    const otp = lastOtpFor(email, 'VERIFY_EMAIL');
    const wrongOtp = otp === '000000' ? '999999' : '000000';
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: wrongOtp })
      .expect(400);

    // Valid OTP -> 200 + accessToken in JSON + HttpOnly refresh cookie (NO refreshToken in JSON)
    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp })
      .expect(200);

    expect(typeof verifyRes.body.accessToken).toBe('string');
    expect(verifyRes.body.refreshToken).toBeUndefined();
    expect(verifyRes.body.user.email).toBe(email);
    expect(verifyRes.body.user.passwordHash).toBeUndefined();

    const setCookies = verifyRes.headers['set-cookie'];
    const rawSetCookie = Array.isArray(setCookies) ? setCookies.join('; ') : String(setCookies);
    expect(rawSetCookie).toContain(`${REFRESH_TOKEN_COOKIE_NAME}=`);
    expect(rawSetCookie).toContain('HttpOnly');
    expect(rawSetCookie).toContain('Path=/api/v1/auth');

    // Authenticated GET /auth/me works
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${verifyRes.body.accessToken}`)
      .expect(200);
    expect(meRes.body.email).toBe(email);
    expect(meRes.body.status).toBe('ACTIVE');
  });

  it('2. Refresh Token Rotation, CSRF Origin check, and Reuse Detection revoking all sessions', async () => {
    const email = `auth-rot-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Rotate User', email, password: 'RotatePassword1!' })
      .expect(201);

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email, 'VERIFY_EMAIL') })
      .expect(200);

    const cookie1 = extractCookieHeader(verifyRes.headers['set-cookie']);

    // CSRF Origin guard rejects untrusted origin -> 403
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Cookie', [cookie1])
      .expect(403);

    // Valid Origin rotates refresh token -> 200
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [cookie1])
      .expect(200);

    expect(typeof refreshRes.body.accessToken).toBe('string');
    expect(refreshRes.body.refreshToken).toBeUndefined();
    const cookie2 = extractCookieHeader(refreshRes.headers['set-cookie']);
    expect(cookie2).not.toBe(cookie1);

    // New access token works
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshRes.body.accessToken}`)
      .expect(200);

    // Replaying OLD cookie1 triggers Reuse Detection -> 401 AND revokes session 2 immediately!
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [cookie1])
      .expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshRes.body.accessToken}`)
      .expect(401);
  });

  it('3. Login -> Logout & Logout All -> Forgot/Reset Password revokes old sessions', async () => {
    const email = `auth-pwd-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Password User', email, password: 'InitialPass123!' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email, 'VERIFY_EMAIL') })
      .expect(200);

    // Wrong password -> 401
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'WrongPassword1!' })
      .expect(401);

    // Two concurrent logins
    const loginA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'InitialPass123!' })
      .expect(200);
    const loginB = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'InitialPass123!' })
      .expect(200);

    const cookieA = extractCookieHeader(loginA.headers['set-cookie']);

    // Logout A revokes A only; B stays active
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [cookieA])
      .expect(204);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginA.body.accessToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginB.body.accessToken}`)
      .expect(200);

    // Logout All revokes B immediately
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout-all')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${loginB.body.accessToken}`)
      .expect(204);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginB.body.accessToken}`)
      .expect(401);

    // Login again before password reset
    const loginC = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'InitialPass123!' })
      .expect(200);

    // Forgot password (unknown email still returns 200 generic)
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'does-not-exist@example.com' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);

    // Reset password revokes loginC session
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ email, otp: lastOtpFor(email, 'RESET_PASSWORD'), newPassword: 'UpdatedPass456!' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginC.body.accessToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'InitialPass123!' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'UpdatedPass456!' })
      .expect(200);
  });

  it('4. OTP max-attempt lockout (429) & Google OAuth anti-pre-hijacking', async () => {
    const email = `auth-google-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    // Attacker pre-registers email without verifying
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'PreHijack', email, password: 'AttackerPass123!' })
      .expect(201);

    // 5 wrong OTP attempts -> 5th hits 429
    const realOtp = lastOtpFor(email, 'VERIFY_EMAIL');
    const wrongOtp = realOtp === '111111' ? '222222' : '111111';
    for (let i = 0; i < 4; i += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify-email')
        .send({ email, otp: wrongOtp })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: wrongOtp })
      .expect(429);

    // Real owner logs in with verified Google account -> clears unverified passwordHash & activates
    googleVerifyMock.mockResolvedValueOnce({
      sub: `google-${randomUUID()}`,
      email,
      displayName: 'Real Google Owner',
      avatarUrl: 'https://lh3.googleusercontent.com/real.png',
    });

    const gRes = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'mocked-google-id-token' })
      .expect(200);

    expect(typeof gRes.body.accessToken).toBe('string');
    expect(gRes.body.refreshToken).toBeUndefined();
    expect(gRes.body.user.email).toBe(email);

    // Attacker's pre-registered password MUST NOT work anymore!
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'AttackerPass123!' })
      .expect(401);

    const dbUser = await prisma.user.findUnique({
      where: { email },
      select: { passwordHash: true, status: true },
    });
    expect(dbUser?.passwordHash).toBeNull();
    expect(dbUser?.status).toBe('ACTIVE');
  });
});
