import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { calculateLevel } from '../src/common/utils/level.util';
import {
  addCalendarDays,
  getVietnamDateString,
  isoDateToUtcDate,
} from '../src/common/utils/streak.util';
import { AuthMailService, type SendOtpEmailParams } from '../src/modules/auth/auth-mail.service';
import {
  GAMIFICATION_TIMEZONE,
  getVietnamLeaderboardWindow,
} from '../src/modules/gamification/gamification-period.util';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Gamification Module Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];
  const historyUserIds: string[] = [];
  const deletableUserIds: string[] = [];
  const historyGlobalEntryIds: string[] = [];
  const createdAchievementIds: string[] = [];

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
    if (createdAchievementIds.length > 0) {
      await prisma.userAchievement.deleteMany({
        where: { achievementId: { in: createdAchievementIds } },
      });
      await prisma.achievement.deleteMany({
        where: { id: { in: createdAchievementIds } },
      });
    }

    // Users with immutable review_logs / xp_events are anonymized cleanly via production SQL workflow.
    for (const userId of historyUserIds) {
      await prisma.$executeRaw`SELECT vocabstudy_anonymize_user(${userId}::uuid)`;
    }

    if (historyGlobalEntryIds.length > 0) {
      const now = new Date();
      await prisma.vocabularySense.updateMany({
        where: { entryId: { in: historyGlobalEntryIds }, archivedAt: null },
        data: { archivedAt: now },
      });
      await prisma.vocabularyEntry.updateMany({
        where: { id: { in: historyGlobalEntryIds }, archivedAt: null },
        data: { archivedAt: now },
      });
    }

    if (deletableUserIds.length > 0) {
      await prisma.userDailyActivity.deleteMany({ where: { userId: { in: deletableUserIds } } });
      await prisma.userStats.deleteMany({ where: { userId: { in: deletableUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: deletableUserIds } } });
    }

    await app.close();
  });

  function lastOtpFor(email: string): string {
    const match = [...sentEmails]
      .reverse()
      .find((entry) => entry.to === email && entry.purpose === 'VERIFY_EMAIL');
    if (!match) {
      throw new Error(`No VERIFY_EMAIL OTP found for ${email}`);
    }
    return match.otp;
  }

  async function createVerifiedUser(prefix: string, willHaveImmutableHistory = false) {
    const email = `gami-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const password = 'GamiUser123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `Gami ${prefix}`, email, password })
      .expect(201);

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email) })
      .expect(200);

    const id = verifyRes.body.user.id as string;
    if (willHaveImmutableHistory) {
      historyUserIds.push(id);
    } else {
      deletableUserIds.push(id);
    }
    return {
      id,
      email,
      displayName: `Gami ${prefix}`,
      accessToken: verifyRes.body.accessToken as string,
    };
  }

  async function createGlobalWord(termPrefix: string, meaningVi: string) {
    const term = `${termPrefix}${randomUUID().slice(0, 5)}`;
    const entry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term,
        normalizedTerm: term.toLowerCase(),
        language: 'en',
        visibility: 'GLOBAL',
        senses: {
          create: {
            senseOrder: 1,
            partOfSpeech: 'noun',
            meaningVi,
          },
        },
      },
      include: { senses: true },
    });
    historyGlobalEntryIds.push(entry.id);
    return { entryId: entry.id, senseId: entry.senses[0].id };
  }

  async function seedXpEvent(userId: string, delta: number, occurredAt: Date): Promise<void> {
    const session = await prisma.studySession.create({
      data: {
        userId,
        source: 'DAILY_REVIEW',
        mode: 'FLASHCARD',
        status: 'COMPLETED',
        startRequestKey: `gami-seed-${randomUUID()}`,
        itemCount: 1,
        correctCount: 1,
        elapsedMs: 1000,
        completedAt: occurredAt,
      },
    });
    await prisma.xpEvent.create({
      data: {
        userId,
        source: 'STUDY_SESSION',
        studySessionId: session.id,
        delta,
        occurredAt,
      },
    });
  }

  it('1. Guards & validation: protected endpoints require JWT (401), leaderboard allows Guest (myRank=null) and rejects bad tokens (401), bad query returns 400', async () => {
    await request(app.getHttpServer()).get('/api/v1/gamification/streak').expect(401);
    await request(app.getHttpServer()).get('/api/v1/gamification/level').expect(401);
    await request(app.getHttpServer()).get('/api/v1/gamification/achievements').expect(401);

    // Guest leaderboard succeeds with myRank: null
    const guestBoard = await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .expect(200);
    expect(guestBoard.body.period).toBe('weekly');
    expect(guestBoard.body.timezone).toBe(GAMIFICATION_TIMEZONE);
    expect(guestBoard.body.myRank).toBeNull();

    // Tampered Bearer token on OptionalJwtAuthGuard MUST return 401
    await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);

    // Invalid query params -> 400
    const user = await createVerifiedUser('guard');
    await request(app.getHttpServer())
      .get('/api/v1/gamification/streak')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .query({ days: 0 })
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/gamification/streak')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .query({ days: 400 })
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .query({ period: 'yearly' })
      .expect(400);

    // Extremely large page (> 10_000 / unsafe JS integer) MUST return 400, never 500
    await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .query({ page: '999999999999999999999', limit: 50 })
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .query({ page: 10001, limit: 50 })
      .expect(400);
    const maxPageRes = await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .query({ page: 10000, limit: 50 })
      .expect(200);
    expect(maxPageRes.body.items).toEqual([]);
  });

  it('2. End-to-end gamification flow via LearningModule: streak, level, active achievements (excluding inactive), and leaderboard myRank stay 100% synced', async () => {
    // Add an inactive achievement to confirm GET /gamification/achievements excludes inactive records
    const inactiveAch = await prisma.achievement.create({
      data: {
        code: `INACTIVE_GAMI_${randomUUID().slice(0, 8).toUpperCase()}`,
        title: 'Thành tích đã tắt',
        description: 'Không được trả ra cho user.',
        ruleKind: 'COMPLETED_SESSIONS',
        ruleConfig: { minSessions: 1 },
        xpReward: 10,
        isActive: false,
      },
    });
    createdAchievementIds.push(inactiveAch.id);

    const user = await createVerifiedUser('e2e-flow', true);

    // Before studying: 0 XP, Level 1, streak 0, 0 unlocked achievements, myRank.rank = null
    const [initStreak, initLevel, initAch, initBoard] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/gamification/streak')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .query({ days: 7 })
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/level')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/achievements')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/leaderboard')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .query({ period: 'weekly' })
        .expect(200),
    ]);

    expect(initStreak.body).toMatchObject({
      currentStreak: 0,
      longestStreak: 0,
      lastQualifiedDate: null,
      timezone: GAMIFICATION_TIMEZONE,
      qualifiedToday: false,
      totalStudyDays: 0,
    });
    expect(initStreak.body.calendar).toHaveLength(7);
    expect(initLevel.body).toEqual({
      xpTotal: 0,
      level: 1,
      currentLevelXp: 0,
      nextLevelXp: 100,
      xpToNextLevel: 100,
      progressPercent: 0,
    });
    expect(initAch.body.unlockedCount).toBe(0);
    expect(
      (initAch.body.items as Array<{ code: string }>).some((a) => a.code === inactiveAch.code),
    ).toBe(false);
    expect(initBoard.body.myRank).toEqual({
      rank: null,
      xp: 0,
      level: 1,
      leaderboardVisible: true,
    });

    // Complete a real 2-word DECK + FLASHCARD study session (earns 14 study XP + 20 FIRST_STUDY_DAY XP = 34 XP)
    const w1 = await createGlobalWord('gamiw1', 'nghĩa một');
    const w2 = await createGlobalWord('gamiw2', 'nghĩa hai');
    const deckRes = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ title: 'Gamification Flow Deck' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckRes.body.id}/items`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ senseIds: [w1.senseId, w2.senseId] })
      .expect(200);

    const startRes = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `gami-sess-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId: deckRes.body.id })
      .expect(201);

    for (const item of startRes.body.items as Array<{ id: string }>) {
      await request(app.getHttpServer())
        .post(`/api/v1/learning/sessions/${startRes.body.id}/items/${item.id}/answer`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ recallRating: 'GOOD' })
        .expect(200);
    }
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${startRes.body.id}/complete`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({})
      .expect(200);

    // Re-check all 4 Gamification endpoints + /users/me consistency
    const [streakRes, levelRes, achRes, boardRes, meRes] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/gamification/streak')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .query({ days: 7 })
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/level')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/achievements')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/leaderboard')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .query({ period: 'weekly', limit: 50 })
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200),
    ]);

    const todayVn = getVietnamDateString(new Date());
    expect(streakRes.body).toMatchObject({
      currentStreak: 1,
      longestStreak: 1,
      lastQualifiedDate: todayVn,
      timezone: GAMIFICATION_TIMEZONE,
      qualifiedToday: true,
      totalStudyDays: 1,
    });
    expect(streakRes.body.calendar[6]).toEqual({
      date: todayVn,
      qualifyingSessions: 1,
      qualifyingReviewCount: 2,
      hasActivity: true,
    });

    // 10 base + 2*2 correct = 14 study XP + 20 FIRST_STUDY_DAY = 34 XP
    expect(levelRes.body).toEqual({
      xpTotal: 34,
      level: 1,
      currentLevelXp: 0,
      nextLevelXp: 100,
      xpToNextLevel: 66,
      progressPercent: 34,
    });
    expect(levelRes.body.xpTotal).toBe(meRes.body.stats.xpTotal);
    expect(levelRes.body.level).toBe(meRes.body.stats.level);

    expect(achRes.body.unlockedCount).toBe(1);
    const firstStudyDay = (
      achRes.body.items as Array<{ code: string; unlocked: boolean; awardedAt: string | null }>
    ).find((a) => a.code === 'FIRST_STUDY_DAY')!;
    expect(firstStudyDay.unlocked).toBe(true);
    expect(firstStudyDay.awardedAt).not.toBeNull();

    expect(boardRes.body.myRank).toMatchObject({
      xp: 34,
      level: 1,
      leaderboardVisible: true,
    });
    expect(typeof boardRes.body.myRank.rank).toBe('number');
    const selfRow = (
      boardRes.body.items as Array<{ userId: string; rank: number; xp: number }>
    ).find((r) => r.userId === user.id);
    if (selfRow) {
      expect(selfRow.rank).toBe(boardRes.body.myRank.rank);
      expect(selfRow.xp).toBe(34);
    }
  });

  it('3. Broken streak resets live currentStreak to 0 while preserving longestStreak and historical calendar', async () => {
    const user = await createVerifiedUser('broken-streak');
    const todayVn = getVietnamDateString(new Date());
    const threeDaysAgoIso = addCalendarDays(todayVn, -3);
    const threeDaysAgoDate = isoDateToUtcDate(threeDaysAgoIso);

    await prisma.userStats.update({
      where: { userId: user.id },
      data: {
        currentStreak: 6,
        longestStreak: 14,
        lastQualifiedDate: threeDaysAgoDate,
      },
    });
    await prisma.userDailyActivity.create({
      data: {
        userId: user.id,
        activityDate: threeDaysAgoDate,
        qualifyingSessions: 2,
        qualifyingReviewCount: 15,
        firstQualifiedAt: threeDaysAgoDate,
        lastQualifiedAt: threeDaysAgoDate,
      },
    });

    const streakRes = await request(app.getHttpServer())
      .get('/api/v1/gamification/streak')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .query({ days: 5 })
      .expect(200);

    expect(streakRes.body).toMatchObject({
      currentStreak: 0,
      longestStreak: 14,
      lastQualifiedDate: threeDaysAgoIso,
      qualifiedToday: false,
      totalStudyDays: 1,
    });
    expect(streakRes.body.calendar).toHaveLength(5);
    const activeDay = (
      streakRes.body.calendar as Array<{
        date: string;
        qualifyingSessions: number;
        qualifyingReviewCount: number;
        hasActivity: boolean;
      }>
    ).find((d) => d.date === threeDaysAgoIso)!;
    expect(activeDay).toEqual({
      date: threeDaysAgoIso,
      qualifyingSessions: 2,
      qualifyingReviewCount: 15,
      hasActivity: true,
    });
  });

  it('4. Leaderboard enforces weekly/monthly/all_time ICT windows, deterministic userId ASC tie-breaker, ACTIVE & leaderboardVisible privacy, and zero PII leak', async () => {
    const now = new Date();
    const weekWindow = getVietnamLeaderboardWindow('weekly', now);
    const monthWindow = getVietnamLeaderboardWindow('monthly', now);

    const uA = await createVerifiedUser('tie-a', true);
    const uB = await createVerifiedUser('tie-b', true);
    const uHidden = await createVerifiedUser('hidden', true);
    const uSuspended = await createVerifiedUser('suspended', true);
    const uOldMonth = await createVerifiedUser('old-month', true);
    const uBoundaryIn = await createVerifiedUser('bound-in', true);
    const uBoundaryOut = await createVerifiedUser('bound-out', true);

    // Deterministic tie-breaker: sort uA & uB by UUID string (PostgreSQL uuid < matches hex string order)
    const [smallerTieUser, largerTieUser] = uA.id < uB.id ? [uA, uB] : [uB, uA];

    // Give test users high distinct XP values so they sit deterministically at the top of the board
    const tieXp = 50_000;
    const boundaryInXp = 45_000;
    const boundaryOutXp = 60_000;
    const hiddenXp = 90_000;
    const suspendedXp = 80_000;
    const oldMonthXp = 70_000;

    // Seed events inside current week (including exact Monday 00:00:00.000+07:00 inclusive start!)
    await seedXpEvent(smallerTieUser.id, tieXp, now);
    await seedXpEvent(largerTieUser.id, tieXp, now);
    await seedXpEvent(uHidden.id, hiddenXp, now);
    await seedXpEvent(uSuspended.id, suspendedXp, now);
    await seedXpEvent(uBoundaryIn.id, boundaryInXp, weekWindow.periodStart!);

    // 1ms BEFORE Monday 00:00:00.000+07:00 -> MUST be excluded from weekly (half-open [start, end))!
    await seedXpEvent(
      uBoundaryOut.id,
      boundaryOutXp,
      new Date(weekWindow.periodStart!.getTime() - 1),
    );

    // Seed event strictly BEFORE current Vietnam month start for uOldMonth (excluded from weekly & monthly, included in all_time!)
    const beforeMonthStart = new Date(monthWindow.periodStart!.getTime() - 60_000);
    await seedXpEvent(uOldMonth.id, oldMonthXp, beforeMonthStart);

    // Sync user_stats.xpTotal accurately
    await Promise.all([
      prisma.userStats.update({ where: { userId: smallerTieUser.id }, data: { xpTotal: tieXp } }),
      prisma.userStats.update({ where: { userId: largerTieUser.id }, data: { xpTotal: tieXp } }),
      prisma.userStats.update({ where: { userId: uHidden.id }, data: { xpTotal: hiddenXp } }),
      prisma.userStats.update({
        where: { userId: uSuspended.id },
        data: { xpTotal: suspendedXp },
      }),
      prisma.userStats.update({ where: { userId: uOldMonth.id }, data: { xpTotal: oldMonthXp } }),
      prisma.userStats.update({
        where: { userId: uBoundaryIn.id },
        data: { xpTotal: boundaryInXp },
      }),
      prisma.userStats.update({
        where: { userId: uBoundaryOut.id },
        data: { xpTotal: boundaryOutXp },
      }),
    ]);

    // Opt uHidden out via real preferences API and suspend uSuspended in DB
    await request(app.getHttpServer())
      .patch('/api/v1/users/me/preferences')
      .set('Authorization', `Bearer ${uHidden.accessToken}`)
      .send({ leaderboardVisible: false })
      .expect(200);
    await prisma.user.update({
      where: { id: uSuspended.id },
      data: { status: 'SUSPENDED' },
    });

    // 4A. Weekly leaderboard: uHidden, uSuspended, and uOldMonth MUST be excluded; smallerTieUser = #1, largerTieUser = #2!
    const [weeklySmaller, weeklyLarger, weeklyHidden] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/gamification/leaderboard')
        .set('Authorization', `Bearer ${smallerTieUser.accessToken}`)
        .query({ period: 'weekly', page: 1, limit: 10 })
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/leaderboard')
        .set('Authorization', `Bearer ${largerTieUser.accessToken}`)
        .query({ period: 'weekly', page: 1, limit: 10 })
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/gamification/leaderboard')
        .set('Authorization', `Bearer ${uHidden.accessToken}`)
        .query({ period: 'weekly', page: 1, limit: 10 })
        .expect(200),
    ]);

    expect(weeklySmaller.body.periodStart).toBe(weekWindow.periodStartIso);
    expect(weeklySmaller.body.periodEnd).toBe(weekWindow.periodEndIso);

    const weeklyIds = (weeklySmaller.body.items as Array<{ userId: string }>).map((i) => i.userId);
    expect(weeklyIds).not.toContain(uHidden.id);
    expect(weeklyIds).not.toContain(uSuspended.id);
    expect(weeklyIds).not.toContain(uOldMonth.id);
    expect(weeklyIds).not.toContain(uBoundaryOut.id);
    expect(weeklySmaller.body.items[0]).toMatchObject({
      rank: 1,
      userId: smallerTieUser.id,
      xp: tieXp,
      level: calculateLevel(tieXp),
    });
    expect(weeklySmaller.body.items[1]).toMatchObject({
      rank: 2,
      userId: largerTieUser.id,
      xp: tieXp,
      level: calculateLevel(tieXp),
    });
    expect(weeklySmaller.body.items[2]).toMatchObject({
      rank: 3,
      userId: uBoundaryIn.id,
      xp: boundaryInXp,
    });
    // Zero PII leak check
    expect(weeklySmaller.body.items[0].email).toBeUndefined();

    // myRank matches exact tie-breaker ranks and hides rank for opted-out user
    expect(weeklySmaller.body.myRank).toEqual({
      rank: 1,
      xp: tieXp,
      level: calculateLevel(tieXp),
      leaderboardVisible: true,
    });
    expect(weeklyLarger.body.myRank).toEqual({
      rank: 2,
      xp: tieXp,
      level: calculateLevel(tieXp),
      leaderboardVisible: true,
    });
    expect(weeklyHidden.body.myRank).toEqual({
      rank: null,
      xp: hiddenXp,
      level: calculateLevel(hiddenXp),
      leaderboardVisible: false,
    });

    // 4B. Pagination check (limit=1, page=2 returns #2 largerTieUser without overlap)
    const page2 = await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .query({ period: 'weekly', page: 2, limit: 1 })
      .expect(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0]).toMatchObject({ rank: 2, userId: largerTieUser.id });

    // 4C. Monthly leaderboard excludes uOldMonth (before month start)
    const monthlyRes = await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .query({ period: 'monthly', limit: 10 })
      .expect(200);
    expect(monthlyRes.body.periodStart).toBe(monthWindow.periodStartIso);
    expect(monthlyRes.body.periodEnd).toBe(monthWindow.periodEndIso);
    expect((monthlyRes.body.items as Array<{ userId: string }>).map((i) => i.userId)).not.toContain(
      uOldMonth.id,
    );

    // 4D. All-time leaderboard INCLUDES uOldMonth at #1 (70_000 > 50_000), while still excluding uHidden & uSuspended!
    const allTimeRes = await request(app.getHttpServer())
      .get('/api/v1/gamification/leaderboard')
      .set('Authorization', `Bearer ${uOldMonth.accessToken}`)
      .query({ period: 'all_time', limit: 10 })
      .expect(200);

    expect(allTimeRes.body.periodStart).toBeNull();
    expect(allTimeRes.body.periodEnd).toBeNull();
    expect(allTimeRes.body.items[0]).toMatchObject({
      rank: 1,
      userId: uOldMonth.id,
      xp: oldMonthXp,
      level: calculateLevel(oldMonthXp),
    });
    expect(allTimeRes.body.items[1]).toMatchObject({
      rank: 2,
      userId: uBoundaryOut.id,
      xp: boundaryOutXp,
    });
    expect(allTimeRes.body.items[2]).toMatchObject({ rank: 3, userId: smallerTieUser.id });
    expect(allTimeRes.body.items[3]).toMatchObject({ rank: 4, userId: largerTieUser.id });
    expect(allTimeRes.body.myRank).toEqual({
      rank: 1,
      xp: oldMonthXp,
      level: calculateLevel(oldMonthXp),
      leaderboardVisible: true,
    });
  });
});
