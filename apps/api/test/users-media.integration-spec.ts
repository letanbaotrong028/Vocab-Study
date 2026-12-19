import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { getVietnamDateString, isoDateToUtcDate } from '../src/common/utils/streak.util';
import { AuthMailService, type SendOtpEmailParams } from '../src/modules/auth/auth-mail.service';
import {
  GoogleOAuthService,
  type VerifiedGoogleIdentity,
} from '../src/modules/auth/google-oauth.service';
import { PrismaService } from '../src/prisma/prisma.service';

// Minimal valid 1x1 PNG binary (starts with 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

const SPOOFED_SVG_BYTES = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert("xss")</script></svg>',
  'utf8',
);

describe('Users & Media Modules Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];
  const googleVerifyMock = jest.fn<Promise<VerifiedGoogleIdentity>, [string]>();
  const createdUserIds: string[] = [];
  const createdDeckIds: string[] = [];
  const createdSessionIds: string[] = [];
  const createdEntryIds: string[] = [];
  const createdPathIds: string[] = [];
  let testMediaDir: string;
  let previousMediaLocalDir: string | undefined;

  beforeAll(async () => {
    // Isolate test media files in an OS temp directory so dev `.local-media/` is never touched.
    testMediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vocabstudy-media-test-'));
    previousMediaLocalDir = process.env.MEDIA_LOCAL_DIR;
    process.env.MEDIA_LOCAL_DIR = testMediaDir;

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
    if (createdSessionIds.length > 0) {
      await prisma.studyAnswer.deleteMany({
        where: { item: { sessionId: { in: createdSessionIds } } },
      });
      await prisma.studySessionItem.deleteMany({
        where: { sessionId: { in: createdSessionIds } },
      });
      await prisma.studySession.deleteMany({
        where: { id: { in: createdSessionIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.userWordProgress.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.userDailyActivity.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.deck.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });
    }
    if (createdPathIds.length > 0) {
      await prisma.learningPath.deleteMany({ where: { id: { in: createdPathIds } } });
    }
    if (createdDeckIds.length > 0) {
      await prisma.deck.deleteMany({ where: { id: { in: createdDeckIds } } });
    }
    if (createdEntryIds.length > 0) {
      await prisma.vocabularySense.deleteMany({ where: { entryId: { in: createdEntryIds } } });
      await prisma.vocabularyEntry.deleteMany({ where: { id: { in: createdEntryIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.userStats.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }

    if (testMediaDir) {
      await fs.rm(testMediaDir, { recursive: true, force: true });
    }
    if (previousMediaLocalDir === undefined) {
      delete process.env.MEDIA_LOCAL_DIR;
    } else {
      process.env.MEDIA_LOCAL_DIR = previousMediaLocalDir;
    }
    await app.close();
  });

  function lastOtpFor(
    email: string,
    purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD' | 'DELETE_ACCOUNT',
  ): string {
    const match = [...sentEmails]
      .reverse()
      .find((entry) => entry.to === email && entry.purpose === purpose);
    if (!match) {
      throw new Error(`No OTP captured for ${email} (${purpose})`);
    }
    return match.otp;
  }

  async function registerAndVerifyUser(prefix: string, password = 'StrongUser123!') {
    const email = `${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `User ${prefix}`, email, password })
      .expect(201);

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email, 'VERIFY_EMAIL') })
      .expect(200);

    createdUserIds.push(verifyRes.body.user.id);
    return {
      id: verifyRes.body.user.id as string,
      email,
      password,
      accessToken: verifyRes.body.accessToken as string,
    };
  }

  async function createGoogleOnlyUser(prefix: string) {
    const email = `${prefix}-${randomUUID().slice(0, 8)}@gmail.com`;
    const sub = `google-sub-${randomUUID()}`;
    const nowSec = Math.floor(Date.now() / 1000);
    googleVerifyMock.mockResolvedValueOnce({
      sub,
      email,
      displayName: `Google ${prefix}`,
      avatarUrl: 'https://lh3.googleusercontent.com/initial-avatar.png',
      iat: nowSec - 15,
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'valid-google-id-token-initial' })
      .expect(200);

    createdUserIds.push(res.body.user.id);
    return {
      id: res.body.user.id as string,
      email,
      sub,
      accessToken: res.body.accessToken as string,
    };
  }

  it('1. GET /users/me, PATCH /users/me (displayName), and PATCH /users/me/preferences (4 themes, leaderboard, locked timezone)', async () => {
    const user = await registerAndVerifyUser('profile');

    // Give user 340 XP (Level 3, xpToNextLevel = 260) and a stale streak (5 days ago -> live streak 0)
    await prisma.userStats.update({
      where: { userId: user.id },
      data: {
        xpTotal: 340,
        currentStreak: 7,
        longestStreak: 12,
        completedSessions: 9,
        lastQualifiedDate: isoDateToUtcDate('2026-01-01'),
      },
    });

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    expect(meRes.body.email).toBe(user.email);
    expect(meRes.body.hasPassword).toBe(true);
    expect(meRes.body.passwordHash).toBeUndefined();
    expect(meRes.body.preferences).toEqual({
      theme: 'LIGHT',
      timezone: 'Asia/Ho_Chi_Minh',
      leaderboardVisible: true,
    });
    expect(meRes.body.stats).toMatchObject({
      xpTotal: 340,
      level: 3,
      xpToNextLevel: 260,
      currentStreak: 0, // stale lastQualifiedDate resets live streak to 0
      longestStreak: 12,
      completedSessions: 9,
    });

    // Reject whitespace-only displayName
    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ displayName: '    ' })
      .expect(400);

    // Update displayName cleanly
    const patchNameRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ displayName: '  Minh Anh  ' })
      .expect(200);
    expect(patchNameRes.body.displayName).toBe('Minh Anh');

    // MVP rule: passing timezone to PATCH /users/me/preferences MUST be rejected (400)
    await request(app.getHttpServer())
      .patch('/api/v1/users/me/preferences')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ theme: 'DARK', timezone: 'UTC' })
      .expect(400);

    // Reject stringified boolean ("false") for leaderboardVisible
    await request(app.getHttpServer())
      .patch('/api/v1/users/me/preferences')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ leaderboardVisible: 'false' })
      .expect(400);

    // Cycle through themes and toggle leaderboardVisible
    for (const theme of ['CREAM', 'NAVY', 'DARK', 'LIGHT'] as const) {
      const prefRes = await request(app.getHttpServer())
        .patch('/api/v1/users/me/preferences')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ theme, leaderboardVisible: theme === 'LIGHT' })
        .expect(200);
      expect(prefRes.body).toEqual({
        theme,
        timezone: 'Asia/Ho_Chi_Minh',
        leaderboardVisible: theme === 'LIGHT',
      });
    }
  });

  it('2. Media presign -> upload -> confirm (magic bytes & SVG spoof defense) -> update avatar -> delete media', async () => {
    const userA = await registerAndVerifyUser('media-a');
    const userB = await registerAndVerifyUser('media-b');

    // 2a. SVG strictly blocked at presign (400)
    await request(app.getHttpServer())
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ purpose: 'AVATAR', contentType: 'image/svg+xml', sizeBytes: 512 })
      .expect(400);

    // 2b. Avatar > 2MB blocked at presign (400)
    await request(app.getHttpServer())
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ purpose: 'AVATAR', contentType: 'image/png', sizeBytes: 3 * 1024 * 1024 })
      .expect(400);

    // 2c. Regular USER cannot presign ROADMAP_COVER (403)
    await request(app.getHttpServer())
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ purpose: 'ROADMAP_COVER', contentType: 'image/png', sizeBytes: 2048 })
      .expect(403);

    // 2d. Spoofed SVG uploaded under image/png presign -> confirm rejects 422 & deletes asset
    const spoofPresign = await request(app.getHttpServer())
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ purpose: 'AVATAR', contentType: 'image/png', sizeBytes: SPOOFED_SVG_BYTES.length })
      .expect(201);

    const spoofUploadPath =
      new URL(spoofPresign.body.uploadUrl).pathname + new URL(spoofPresign.body.uploadUrl).search;
    await request(app.getHttpServer())
      .put(spoofUploadPath)
      .set('Content-Type', 'image/png')
      .send(SPOOFED_SVG_BYTES)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/media/confirm')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ mediaId: spoofPresign.body.mediaId })
      .expect(422);

    const spoofRecord = await prisma.mediaAsset.findUniqueOrThrow({
      where: { id: spoofPresign.body.mediaId },
      select: { status: true },
    });
    expect(spoofRecord.status).toBe('DELETED');

    // 2e. Valid PNG presign -> upload -> confirm -> update avatar
    const validPresign = await request(app.getHttpServer())
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ purpose: 'AVATAR', contentType: 'image/png', sizeBytes: VALID_PNG_BYTES.length })
      .expect(201);

    // Tampered signature rejected (403)
    await request(app.getHttpServer())
      .put(
        `/api/v1/media/local-upload/${validPresign.body.mediaId}?expires=9999999999&sig=${'a'.repeat(64)}`,
      )
      .set('Content-Type', 'image/png')
      .send(VALID_PNG_BYTES)
      .expect(403);

    const validUploadUrl = new URL(validPresign.body.uploadUrl);
    await request(app.getHttpServer())
      .put(validUploadUrl.pathname + validUploadUrl.search)
      .set('Content-Type', 'image/png')
      .send(VALID_PNG_BYTES)
      .expect(200);

    // Unconfirmed (PENDING) file must NOT be publicly readable yet (404)
    await request(app.getHttpServer())
      .get(`/api/v1/media/local-files/${validPresign.body.mediaId}`)
      .expect(404);

    // User B cannot confirm User A's upload (403)
    await request(app.getHttpServer())
      .post('/api/v1/media/confirm')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ mediaId: validPresign.body.mediaId })
      .expect(403);

    // User A confirms (200) and repeat confirm is idempotent (200)
    const confirmRes = await request(app.getHttpServer())
      .post('/api/v1/media/confirm')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ mediaId: validPresign.body.mediaId })
      .expect(200);
    expect(confirmRes.body.url).toContain(`/api/v1/media/local-files/${validPresign.body.mediaId}`);

    // Confirmed URL must actually serve HTTP 200 with exact PNG bytes and nosniff header
    const confirmedUrlPath = new URL(confirmRes.body.url).pathname;
    const downloadRes = await request(app.getHttpServer())
      .get(confirmedUrlPath)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(downloadRes.headers['content-type']).toContain('image/png');
    expect(downloadRes.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(downloadRes.body as Buffer, VALID_PNG_BYTES)).toBe(0);

    const confirmRepeatRes = await request(app.getHttpServer())
      .post('/api/v1/media/confirm')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ mediaId: validPresign.body.mediaId })
      .expect(200);
    expect(confirmRepeatRes.body.url).toBe(confirmRes.body.url);

    // User B cannot hijack User A's confirmed avatar URL (422)
    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ avatarUrl: confirmRes.body.url })
      .expect(422);

    // Untrusted external URL rejected (422) & non-HTTPS rejected (400)
    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ avatarUrl: 'https://evil.example/avatar.png' })
      .expect(422);
    await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ avatarUrl: 'http://lh3.googleusercontent.com/pic.png' })
      .expect(400);

    // User A sets confirmed avatar URL -> 200
    const updatedAvatarRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ avatarUrl: confirmRes.body.url })
      .expect(200);
    expect(updatedAvatarRes.body.avatarUrl).toBe(confirmRes.body.url);

    // User B cannot delete User A's media (403)
    await request(app.getHttpServer())
      .delete(`/api/v1/media/${validPresign.body.mediaId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(403);

    // User A deletes media -> 204, clears own avatarUrl to null, and file URL returns 404
    await request(app.getHttpServer())
      .delete(`/api/v1/media/${validPresign.body.mediaId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(204);

    await request(app.getHttpServer()).get(confirmedUrlPath).expect(404);

    const afterDeleteMe = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(afterDeleteMe.body.avatarUrl).toBeNull();

    // 2f. Admin deletes an active ROADMAP_COVER -> clears LearningPath.coverUrl atomically & returns 404 on GET
    const adminUser = await registerAndVerifyUser('media-admin');
    await prisma.user.update({ where: { id: adminUser.id }, data: { role: 'ADMIN' } });

    const roadmapPresign = await request(app.getHttpServer())
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${adminUser.accessToken}`)
      .send({
        purpose: 'ROADMAP_COVER',
        contentType: 'image/png',
        sizeBytes: VALID_PNG_BYTES.length,
      })
      .expect(201);

    const roadmapUploadUrl = new URL(roadmapPresign.body.uploadUrl);
    await request(app.getHttpServer())
      .put(roadmapUploadUrl.pathname + roadmapUploadUrl.search)
      .set('Content-Type', 'image/png')
      .send(VALID_PNG_BYTES)
      .expect(200);

    const roadmapConfirm = await request(app.getHttpServer())
      .post('/api/v1/media/confirm')
      .set('Authorization', `Bearer ${adminUser.accessToken}`)
      .send({ mediaId: roadmapPresign.body.mediaId })
      .expect(200);

    const learningPath = await prisma.learningPath.create({
      data: {
        slug: `roadmap-cover-test-${randomUUID().slice(0, 8)}`,
        title: 'Roadmap Cover Cleanup Test',
        coverUrl: roadmapConfirm.body.url,
        isPublished: false,
      },
      select: { id: true },
    });
    createdPathIds.push(learningPath.id);

    await request(app.getHttpServer())
      .delete(`/api/v1/media/${roadmapPresign.body.mediaId}`)
      .set('Authorization', `Bearer ${adminUser.accessToken}`)
      .expect(204);

    const updatedPath = await prisma.learningPath.findUniqueOrThrow({
      where: { id: learningPath.id },
      select: { coverUrl: true },
    });
    expect(updatedPath.coverUrl).toBeNull();
    await request(app.getHttpServer()).get(new URL(roadmapConfirm.body.url).pathname).expect(404);
  });

  it('3. POST /users/me/change-password revokes other sessions & allows Google-only first password', async () => {
    const user = await registerAndVerifyUser('chgpwd', 'FirstPass123!');

    // Second login on Device B
    const loginB = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: user.password })
      .expect(200);

    // Wrong currentPassword -> 401
    await request(app.getHttpServer())
      .post('/api/v1/users/me/change-password')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ currentPassword: 'WrongPass999!', newPassword: 'SecondPass456!' })
      .expect(401);

    // Same password -> 400
    await request(app.getHttpServer())
      .post('/api/v1/users/me/change-password')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ currentPassword: user.password, newPassword: user.password })
      .expect(400);

    // Valid password change on Device A -> keeps A alive, revokes Device B immediately
    const changeRes = await request(app.getHttpServer())
      .post('/api/v1/users/me/change-password')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ currentPassword: user.password, newPassword: 'SecondPass456!' })
      .expect(200);
    expect(changeRes.body.revokedOtherSessionsCount).toBe(1);

    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${loginB.body.accessToken}`)
      .expect(401);

    // Google-only user sets password for the first time WITHOUT currentPassword
    const gUser = await createGoogleOnlyUser('firstpwd');
    const beforeSet = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${gUser.accessToken}`)
      .expect(200);
    expect(beforeSet.body.hasPassword).toBe(false);

    await request(app.getHttpServer())
      .post('/api/v1/users/me/change-password')
      .set('Authorization', `Bearer ${gUser.accessToken}`)
      .send({ newPassword: 'GoogleSetPass1!' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: gUser.email, password: 'GoogleSetPass1!' })
      .expect(200);
  });

  it('4. POST /users/me/anonymize enforces re-auth (password, fresh Google iat <= 5m, DELETE_ACCOUNT OTP) & blocks OFFICIAL deck owners', async () => {
    // 4a. Password user anonymization
    const pwdUser = await registerAndVerifyUser('anon-pwd', 'DeleteMe123!');

    // Wrong confirmationText -> 400
    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${pwdUser.accessToken}`)
      .send({ currentPassword: pwdUser.password, confirmationText: 'NOPE' })
      .expect(400);

    // Wrong password -> 401
    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${pwdUser.accessToken}`)
      .send({ currentPassword: 'WrongPassword1!', confirmationText: 'DELETE' })
      .expect(401);

    // Valid password re-auth -> 204 + session immediately invalidated + DB anonymized
    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${pwdUser.accessToken}`)
      .send({ currentPassword: pwdUser.password, confirmationText: 'DELETE' })
      .expect(204);

    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${pwdUser.accessToken}`)
      .expect(401);

    const anonymizedRow = await prisma.user.findUniqueOrThrow({
      where: { id: pwdUser.id },
      select: { email: true, displayName: true, status: true, passwordHash: true, avatarUrl: true },
    });
    expect(anonymizedRow.status).toBe('DELETED');
    expect(anonymizedRow.email).toBe(`deleted+${pwdUser.id}@vocabstudy.invalid`);
    expect(anonymizedRow.displayName).toBe('Deleted user');
    expect(anonymizedRow.passwordHash).toBeNull();
    expect(anonymizedRow.avatarUrl).toBeNull();

    // 4b. Google-only user: stale Google ID token (iat > 5m ago) rejected 401; fresh token succeeds 204
    const gUserToken = await createGoogleOnlyUser('anon-gtok');
    const nowSec = Math.floor(Date.now() / 1000);
    googleVerifyMock.mockResolvedValueOnce({
      sub: gUserToken.sub,
      email: gUserToken.email,
      displayName: 'Google Stale',
      avatarUrl: null,
      iat: nowSec - 600, // 10 minutes old -> MUST fail 401
    });

    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${gUserToken.accessToken}`)
      .send({ reauthGoogleIdToken: 'stale-google-id-token-value', confirmationText: 'DELETE' })
      .expect(401);

    googleVerifyMock.mockResolvedValueOnce({
      sub: gUserToken.sub,
      email: gUserToken.email,
      displayName: 'Google Fresh',
      avatarUrl: null,
      iat: nowSec - 30, // 30s old <= 5 minutes -> succeeds
    });

    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${gUserToken.accessToken}`)
      .send({ reauthGoogleIdToken: 'fresh-google-id-token-value', confirmationText: 'DELETE' })
      .expect(204);

    // 4c. Google-only user anonymization via DELETE_ACCOUNT OTP
    const gUserOtp = await createGoogleOnlyUser('anon-gotp');
    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize/request-otp')
      .set('Authorization', `Bearer ${gUserOtp.accessToken}`)
      .expect(200);

    const deleteOtp = lastOtpFor(gUserOtp.email, 'DELETE_ACCOUNT');
    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${gUserOtp.accessToken}`)
      .send({ reauthOtp: deleteOtp, confirmationText: 'DELETE' })
      .expect(204);

    // 4d. Account owning an OFFICIAL deck is blocked with 422
    const adminOwner = await registerAndVerifyUser('anon-admin', 'AdminOwned123!');
    await prisma.user.update({ where: { id: adminOwner.id }, data: { role: 'ADMIN' } });
    const officialDeck = await prisma.deck.create({
      data: {
        ownerUserId: adminOwner.id,
        kind: 'OFFICIAL',
        title: 'Temporary Official Deck',
        visibility: 'PUBLIC',
        publishedAt: new Date(),
      },
      select: { id: true },
    });
    createdDeckIds.push(officialDeck.id);

    await request(app.getHttpServer())
      .post('/api/v1/users/me/anonymize')
      .set('Origin', 'http://localhost:3000')
      .set('Authorization', `Bearer ${adminOwner.accessToken}`)
      .send({ currentPassword: adminOwner.password, confirmationText: 'DELETE' })
      .expect(422);
  });

  it('5. GET /users/me/dashboard returns real SRS due count, streak, 7-day weekly activity, recent decks, and in-progress session', async () => {
    const user = await registerAndVerifyUser('dash');
    const todayVn = getVietnamDateString(new Date());

    // Create 3 private vocab entries/senses and 1 personal deck
    const entry1 = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: user.id,
        term: `dash-due-${randomUUID().slice(0, 6)}`,
        normalizedTerm: `dash-due-${randomUUID().slice(0, 6)}`,
        visibility: 'PRIVATE',
        senses: { create: { senseOrder: 1, meaningVi: 'đến hạn' } },
      },
      include: { senses: true },
    });
    const entry2 = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: user.id,
        term: `dash-mastered-${randomUUID().slice(0, 6)}`,
        normalizedTerm: `dash-mastered-${randomUUID().slice(0, 6)}`,
        visibility: 'PRIVATE',
        senses: { create: { senseOrder: 1, meaningVi: 'đã thuộc' } },
      },
      include: { senses: true },
    });
    createdEntryIds.push(entry1.id, entry2.id);

    const deck = await prisma.deck.create({
      data: {
        ownerUserId: user.id,
        kind: 'USER',
        title: 'Dashboard Study Deck',
        visibility: 'PRIVATE',
        items: {
          create: [
            { senseId: entry1.senses[0].id, position: 1 },
            { senseId: entry2.senses[0].id, position: 2 },
          ],
        },
      },
      select: { id: true },
    });
    createdDeckIds.push(deck.id);

    // Seed real SRS progress (1 due LEARNING, 1 future MASTERED)
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: user.id,
          senseId: entry1.senses[0].id,
          state: 'LEARNING',
          dueAt: new Date(Date.now() - 60_000),
          reviewCount: 1,
        },
        {
          userId: user.id,
          senseId: entry2.senses[0].id,
          state: 'MASTERED',
          dueAt: new Date(Date.now() + 30 * 86400_000),
          reviewCount: 5,
        },
      ],
    });

    // Seed active streak & today's activity
    await prisma.userStats.update({
      where: { userId: user.id },
      data: {
        currentStreak: 4,
        longestStreak: 4,
        lastQualifiedDate: isoDateToUtcDate(todayVn),
      },
    });
    await prisma.userDailyActivity.create({
      data: {
        userId: user.id,
        activityDate: isoDateToUtcDate(todayVn),
        qualifyingSessions: 2,
        qualifyingReviewCount: 5,
        firstQualifiedAt: new Date(),
        lastQualifiedAt: new Date(),
      },
    });

    // Seed an IN_PROGRESS session with 2 items (1 answered)
    const session = await prisma.studySession.create({
      data: {
        userId: user.id,
        deckId: deck.id,
        deckTitleSnapshot: 'Dashboard Study Deck',
        source: 'DECK',
        mode: 'FLASHCARD',
        status: 'IN_PROGRESS',
        startRequestKey: `dash-sess-${randomUUID()}`,
        itemCount: 2,
        items: {
          create: [
            {
              senseId: entry1.senses[0].id,
              position: 1,
              promptSnapshot: { term: entry1.term },
              answerSpec: { secretAnswer: 'MUST_NEVER_LEAK' },
              answer: {
                create: { recallRating: 'GOOD' },
              },
            },
            {
              senseId: entry2.senses[0].id,
              position: 2,
              promptSnapshot: { term: entry2.term },
              answerSpec: { secretAnswer: 'MUST_NEVER_LEAK_2' },
            },
          ],
        },
      },
      select: { id: true },
    });
    createdSessionIds.push(session.id);

    const dashRes = await request(app.getHttpServer())
      .get('/api/v1/users/me/dashboard')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    expect(dashRes.body.dueCountToday).toBe(1);
    expect(dashRes.body.learnedWordsCount).toBe(2);
    expect(dashRes.body.masteredWordsCount).toBe(1);
    expect(dashRes.body.currentStreak).toBe(4);
    expect(dashRes.body.weeklyActivity).toHaveLength(7);

    const todayEntry = dashRes.body.weeklyActivity.find(
      (d: { date: string }) => d.date === todayVn,
    );
    expect(todayEntry).toMatchObject({
      date: todayVn,
      qualifyingSessions: 2,
      qualifyingReviewCount: 5,
      hasActivity: true,
    });

    expect(dashRes.body.recentDecks).toHaveLength(1);
    expect(dashRes.body.recentDecks[0]).toMatchObject({
      id: deck.id,
      title: 'Dashboard Study Deck',
      itemCount: 2,
    });

    expect(dashRes.body.inProgressSession).toMatchObject({
      id: session.id,
      mode: 'FLASHCARD',
      source: 'DECK',
      deckId: deck.id,
      deckTitle: 'Dashboard Study Deck',
      itemCount: 2,
      answeredCount: 1,
    });
    expect(JSON.stringify(dashRes.body)).not.toContain('MUST_NEVER_LEAK');
  });
});
