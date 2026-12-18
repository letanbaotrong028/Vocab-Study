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

  it('5. Concurrent refresh on same cookie commits full session revocation (Blocker 1)', async () => {
    const email = `auth-concref-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Concurrent Refresh', email, password: 'ConcRefresh1!' })
      .expect(201);

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email, 'VERIFY_EMAIL') })
      .expect(200);

    const initialCookie = extractCookieHeader(verifyRes.headers['set-cookie']);

    // Fire two simultaneous refresh requests using the exact same refresh cookie
    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', [initialCookie]),
      request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', [initialCookie]),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    // Even the winning request's freshly issued Access Token MUST now be revoked!
    const winner = res1.status === 200 ? res1 : res2;
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${winner.body.accessToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${verifyRes.body.accessToken}`)
      .expect(401);

    const activeSessions = await prisma.authSession.count({
      where: { user: { email }, revokedAt: null },
    });
    expect(activeSessions).toBe(0);
  });

  it('6. Concurrent OTP resend serializes cooldown and issues only one OTP (Blocker 2)', async () => {
    const email = `auth-conc-otp-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Concurrent OTP', email, password: 'ConcOtpPass1!' })
      .expect(201);

    // Backdate initial challenge by 2 minutes so cooldown has expired
    const past = new Date(Date.now() - 120_000);
    await prisma.authChallenge.updateMany({
      where: { targetEmail: email, purpose: 'VERIFY_EMAIL' },
      data: { createdAt: past },
    });

    const sentBefore = sentEmails.filter(
      (e) => e.to === email && e.purpose === 'VERIFY_EMAIL',
    ).length;

    // Fire two simultaneous resend-verification requests
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/auth/resend-verification').send({ email }),
      request(app.getHttpServer()).post('/api/v1/auth/resend-verification').send({ email }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const sentAfter = sentEmails.filter(
      (e) => e.to === email && e.purpose === 'VERIFY_EMAIL',
    ).length;
    expect(sentAfter - sentBefore).toBe(1);

    const totalChallenges = await prisma.authChallenge.count({
      where: { targetEmail: email, purpose: 'VERIFY_EMAIL' },
    });
    // 1 initial challenge from register + strictly 1 newly issued challenge from concurrent resend
    expect(totalChallenges).toBe(2);
  });

  it('7. OTP progressive backoff + hourly (5/h) and daily (10/24h) hard quotas block slow-drip spam', async () => {
    const email = `auth-quota-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Quota User', email, password: 'QuotaPassword1!' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email, 'VERIFY_EMAIL') })
      .expect(200);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      select: { id: true },
    });

    const countResetEmails = () =>
      sentEmails.filter((e) => e.to === email && e.purpose === 'RESET_PASSWORD').length;

    const nowMs = Date.now();
    // Seed 2 recent RESET_PASSWORD sends in last hour, latest 75s ago:
    // 75s exceeds base 60s cooldown, but progressive backoff for 2nd resend requires 120s!
    await prisma.authChallenge.createMany({
      data: [
        {
          userId: user.id,
          targetEmail: email,
          purpose: 'RESET_PASSWORD',
          codeDigest: `seed-1-${randomUUID()}`,
          expiresAt: new Date(nowMs + 600_000),
          consumedAt: new Date(nowMs - 300_000),
          createdAt: new Date(nowMs - 300_000),
        },
        {
          userId: user.id,
          targetEmail: email,
          purpose: 'RESET_PASSWORD',
          codeDigest: `seed-2-${randomUUID()}`,
          expiresAt: new Date(nowMs + 600_000),
          createdAt: new Date(nowMs - 75_000),
        },
      ],
    });

    // Attempt at 75s -> blocked by 120s progressive backoff (still returns 200 generic)
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(countResetEmails()).toBe(0);

    // Backdate latest challenge to 125s ago -> now allowed!
    await prisma.authChallenge.updateMany({
      where: {
        targetEmail: email,
        purpose: 'RESET_PASSWORD',
        createdAt: { gt: new Date(nowMs - 100_000) },
      },
      data: { createdAt: new Date(nowMs - 125_000) },
    });

    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(countResetEmails()).toBe(1);

    // Seed 2 more challenges so user has 5 total in last hour, all >= 15 minutes ago (past max 600s backoff)
    await prisma.authChallenge.updateMany({
      where: { targetEmail: email, purpose: 'RESET_PASSWORD' },
      data: { createdAt: new Date(nowMs - 20 * 60_000) },
    });
    await prisma.authChallenge.createMany({
      data: [
        {
          userId: user.id,
          targetEmail: email,
          purpose: 'RESET_PASSWORD',
          codeDigest: `seed-h4-${randomUUID()}`,
          expiresAt: new Date(nowMs + 600_000),
          createdAt: new Date(nowMs - 25 * 60_000),
        },
        {
          userId: user.id,
          targetEmail: email,
          purpose: 'RESET_PASSWORD',
          codeDigest: `seed-h5-${randomUUID()}`,
          expiresAt: new Date(nowMs + 600_000),
          createdAt: new Date(nowMs - 30 * 60_000),
        },
      ],
    });

    // 6th send within 1 hour -> blocked by hourly hard quota (5/h)
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(countResetEmails()).toBe(1);

    // Move all 5 challenges to 2h ago (0 in last hour) + add 5 more at 4h ago -> 10 total in 24h
    await prisma.authChallenge.updateMany({
      where: { targetEmail: email, purpose: 'RESET_PASSWORD' },
      data: { createdAt: new Date(nowMs - 2 * 60 * 60_000) },
    });
    await prisma.authChallenge.createMany({
      data: Array.from({ length: 5 }, (_, idx) => ({
        userId: user.id,
        targetEmail: email,
        purpose: 'RESET_PASSWORD' as const,
        codeDigest: `seed-d-${idx}-${randomUUID()}`,
        expiresAt: new Date(nowMs + 600_000),
        createdAt: new Date(nowMs - 4 * 60 * 60_000),
      })),
    });

    // 11th send within 24h -> blocked by daily hard quota (10/24h) even though 0 in last hour
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email })
      .expect(200);
    expect(countResetEmails()).toBe(1);
  });

  it('8. Concurrent wrong OTP verification attempts atomically enforce maxAttempts (5) without exceeding limit', async () => {
    const email = `auth-conc-verify-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Concurrent Verify', email, password: 'ConcVerify1!' })
      .expect(201);

    const realOtp = lastOtpFor(email, 'VERIFY_EMAIL');
    const wrongOtp = realOtp === '000000' ? '999999' : '000000';

    // Fire 8 simultaneous wrong OTP verification requests
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        request(app.getHttpServer())
          .post('/api/v1/auth/verify-email')
          .send({ email, otp: wrongOtp }),
      ),
    );

    const statusCounts = responses.reduce<Record<number, number>>((acc, res) => {
      acc[res.status] = (acc[res.status] ?? 0) + 1;
      return acc;
    }, {});

    // Strictly 4 wrong attempts return 400; the 5th attempt and all subsequent 3 attempts return 429
    expect(statusCounts[400]).toBe(4);
    expect(statusCounts[429]).toBe(4);

    // Challenge row must record failedAttempts === 5 (never > 5)
    const challenge = await prisma.authChallenge.findFirstOrThrow({
      where: { targetEmail: email, purpose: 'VERIFY_EMAIL' },
      orderBy: { createdAt: 'desc' },
      select: { failedAttempts: true, consumedAt: true },
    });
    expect(challenge.failedAttempts).toBe(5);
    expect(challenge.consumedAt).toBeNull();

    // Even submitting the real OTP afterward must be blocked with 429
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: realOtp })
      .expect(429);
  });
});
