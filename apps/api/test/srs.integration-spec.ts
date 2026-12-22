import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  INestApplication,
  UnprocessableEntityException,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import type { RecallRating, StudyMode, StudySource } from '../generated/prisma/enums';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { AuthMailService, type SendOtpEmailParams } from '../src/modules/auth/auth-mail.service';
import { SrsService } from '../src/modules/srs/srs.service';
import { PrismaService } from '../src/prisma/prisma.service';

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

describe('SRS Module Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let srsService: SrsService;
  const sentEmails: SendOtpEmailParams[] = [];
  const historyUserIds: string[] = [];
  const deletableUserIds: string[] = [];
  const historyGlobalEntryIds: string[] = [];
  const deletableGlobalEntryIds: string[] = [];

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
    srsService = app.get(SrsService);
  });

  afterAll(async () => {
    // Users with append-only review_logs cannot be hard-deleted (trg_review_logs_append_only);
    // anonymize them cleanly via the production workflow so no active test data remains.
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
      await prisma.userWordProgress.deleteMany({ where: { userId: { in: deletableUserIds } } });
      await prisma.userVocabulary.deleteMany({ where: { userId: { in: deletableUserIds } } });
      await prisma.deckItem.deleteMany({
        where: { deck: { ownerUserId: { in: deletableUserIds } } },
      });
      await prisma.deck.deleteMany({
        where: { ownerUserId: { in: deletableUserIds }, isPublicationSnapshot: true },
      });
      await prisma.deck.deleteMany({ where: { ownerUserId: { in: deletableUserIds } } });
      await prisma.vocabularySense.updateMany({
        where: { entry: { ownerUserId: { in: deletableUserIds } }, originSenseId: { not: null } },
        data: { originSenseId: null },
      });
      await prisma.vocabularySense.deleteMany({
        where: { entry: { ownerUserId: { in: deletableUserIds } } },
      });
      await prisma.vocabularyEntry.deleteMany({
        where: { ownerUserId: { in: deletableUserIds } },
      });
      await prisma.userStats.deleteMany({ where: { userId: { in: deletableUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: deletableUserIds } } });
    }

    if (deletableGlobalEntryIds.length > 0) {
      await prisma.vocabularySense.deleteMany({
        where: { entryId: { in: deletableGlobalEntryIds } },
      });
      await prisma.vocabularyEntry.deleteMany({
        where: { id: { in: deletableGlobalEntryIds } },
      });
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

  async function createVerifiedUser(prefix: string, willHaveHistory = false) {
    const email = `srs-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const password = 'SrsUser123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `SRS ${prefix}`, email, password })
      .expect(201);

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email) })
      .expect(200);

    const id = verifyRes.body.user.id as string;
    if (willHaveHistory) {
      historyUserIds.push(id);
    } else {
      deletableUserIds.push(id);
    }
    return {
      id,
      email,
      accessToken: verifyRes.body.accessToken as string,
    };
  }

  async function createGlobalWord(termPrefix: string, meaningVi: string, willHaveHistory = false) {
    const term = `${termPrefix}-${randomUUID().slice(0, 6)}`;
    const entry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term,
        normalizedTerm: term.toLowerCase(),
        language: 'en',
        ipa: '/srs/',
        visibility: 'GLOBAL',
        senses: {
          create: {
            senseOrder: 1,
            partOfSpeech: 'verb',
            meaningVi,
            definitionEn: `Definition of ${term}`,
            examples: {
              create: {
                position: 1,
                sentenceEn: `Example sentence for ${term}.`,
                translationVi: `Câu ví dụ cho ${term}.`,
              },
            },
          },
        },
      },
      include: { senses: true },
    });
    if (willHaveHistory) {
      historyGlobalEntryIds.push(entry.id);
    } else {
      deletableGlobalEntryIds.push(entry.id);
    }
    return {
      entryId: entry.id,
      senseId: entry.senses[0].id,
      term: entry.term,
    };
  }

  async function createStudyAnswerFixture(
    userId: string,
    senseId: string,
    recallRating: RecallRating,
    options?: { source?: StudySource; mode?: StudyMode; deckTitleSnapshot?: string },
  ): Promise<string> {
    const source = options?.source ?? 'DAILY_REVIEW';
    const mode = options?.mode ?? 'FLASHCARD';
    const session = await prisma.studySession.create({
      data: {
        userId,
        source,
        mode,
        deckTitleSnapshot:
          source === 'DECK' ? (options?.deckTitleSnapshot ?? 'SRS Eligibility Deck') : null,
        status: 'IN_PROGRESS',
        startRequestKey: `srs-test-${randomUUID()}`,
        itemCount: 1,
        items: {
          create: {
            senseId,
            position: 1,
            promptSnapshot: { term: 'snapshot' },
            answerSpec: { expected: 'spec' },
            answer: {
              create: {
                recallRating,
                attemptCount: 1,
              },
            },
          },
        },
      },
      include: {
        items: { include: { answer: true } },
      },
    });

    const answerId = session.items[0]?.answer?.id;
    if (!answerId) {
      throw new Error('Failed to create StudyAnswer fixture');
    }
    return answerId;
  }

  it('1. Guards: unauthenticated requests return 401 and invalid UUID/query returns 400', async () => {
    await request(app.getHttpServer()).get('/api/v1/srs/due').expect(401);
    await request(app.getHttpServer()).get('/api/v1/srs/summary').expect(401);
    await request(app.getHttpServer()).get(`/api/v1/srs/progress/${randomUUID()}`).expect(401);

    const user = await createVerifiedUser('guard');
    await request(app.getHttpServer())
      .get('/api/v1/srs/due')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .query({ deckId: 'not-a-uuid' })
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/srs/progress/not-a-uuid')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(400);
  });

  it('2. SM-2 applyReviewInTx: full GOOD->MASTERED->AGAIN lifecycle, idempotent studyAnswerId replay, optimistic rowVersion 409, and append-only review_logs', async () => {
    const user = await createVerifiedUser('sm2-lifecycle', true);
    const word = await createGlobalWord('sm2word', 'từ kiểm thử SM-2', true);

    const baseTime = new Date('2026-12-20T08:00:00.000Z');
    const expectedSteps: Array<{
      rating: RecallRating;
      state: string;
      rep: number;
      interval: number;
      ef: number;
      lapses: number;
      rowVersion: number;
    }> = [
      { rating: 'GOOD', state: 'LEARNING', rep: 1, interval: 1, ef: 2.5, lapses: 0, rowVersion: 1 },
      { rating: 'GOOD', state: 'REVIEW', rep: 2, interval: 6, ef: 2.5, lapses: 0, rowVersion: 2 },
      { rating: 'GOOD', state: 'REVIEW', rep: 3, interval: 15, ef: 2.5, lapses: 0, rowVersion: 3 },
      {
        rating: 'GOOD',
        state: 'MASTERED',
        rep: 4,
        interval: 38,
        ef: 2.5,
        lapses: 0,
        rowVersion: 4,
      },
      {
        rating: 'AGAIN',
        state: 'LEARNING',
        rep: 0,
        interval: 1,
        ef: 1.7,
        lapses: 1,
        rowVersion: 5,
      },
    ];

    let lastAnswerId = '';
    for (let i = 0; i < expectedSteps.length; i += 1) {
      const step = expectedSteps[i];
      const answerId = await createStudyAnswerFixture(user.id, word.senseId, step.rating);
      lastAnswerId = answerId;

      const reviewedAt = new Date(baseTime.getTime() + i * MS_PER_HOUR);
      const applied = await prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: user.id,
          senseId: word.senseId,
          studyAnswerId: answerId,
          rating: step.rating,
          reviewedAt,
        }),
      );

      expect(applied.wasNewlyApplied).toBe(true);
      expect(applied.progress).toMatchObject({
        state: step.state,
        repetitionCount: step.rep,
        intervalDays: step.interval,
        easeFactor: step.ef,
        reviewCount: i + 1,
        lapseCount: step.lapses,
        rowVersion: step.rowVersion,
      });
    }

    // Sequential & concurrent idempotent replay of the exact same studyAnswerId -> no double update!
    const [replay1, replay2] = await Promise.all([
      prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: user.id,
          senseId: word.senseId,
          studyAnswerId: lastAnswerId,
          rating: 'AGAIN',
        }),
      ),
      prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: user.id,
          senseId: word.senseId,
          studyAnswerId: lastAnswerId,
          rating: 'AGAIN',
        }),
      ),
    ]);
    expect(replay1.wasNewlyApplied).toBe(false);
    expect(replay2.wasNewlyApplied).toBe(false);
    expect(replay1.progress.rowVersion).toBe(5);
    expect(replay1.progress.reviewCount).toBe(5);

    // Replaying the same studyAnswerId with a DIFFERENT rating MUST fail with 409 ConflictException
    await expect(
      prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: user.id,
          senseId: word.senseId,
          studyAnswerId: lastAnswerId,
          rating: 'GOOD', // original recorded rating was AGAIN
        }),
      ),
    ).rejects.toThrow(ConflictException);

    // Optimistic lock: stale expectedRowVersion MUST throw 409 ConflictException
    const nextAnswerId = await createStudyAnswerFixture(user.id, word.senseId, 'GOOD');
    await expect(
      prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: user.id,
          senseId: word.senseId,
          studyAnswerId: nextAnswerId,
          rating: 'GOOD',
          expectedRowVersion: 4, // stale (DB is at 5)
        }),
      ),
    ).rejects.toThrow(ConflictException);

    // True concurrent optimistic lock race: 2 distinct studyAnswerIds racing at expectedRowVersion=5 ->
    // exactly 1 commits (rowVersion=6) and 1 fails with 409 ConflictException!
    const raceAnswer1 = await createStudyAnswerFixture(user.id, word.senseId, 'GOOD');
    const raceAnswer2 = await createStudyAnswerFixture(user.id, word.senseId, 'EASY');
    const raceResults = await Promise.allSettled([
      prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: user.id,
          senseId: word.senseId,
          studyAnswerId: raceAnswer1,
          rating: 'GOOD',
          expectedRowVersion: 5,
          reviewedAt: new Date(baseTime.getTime() + 6 * MS_PER_HOUR),
        }),
      ),
      prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: user.id,
          senseId: word.senseId,
          studyAnswerId: raceAnswer2,
          rating: 'EASY',
          expectedRowVersion: 5,
          reviewedAt: new Date(baseTime.getTime() + 6 * MS_PER_HOUR),
        }),
      ),
    ]);
    const fulfilledRace = raceResults.filter((r) => r.status === 'fulfilled');
    const rejectedRace = raceResults.filter((r) => r.status === 'rejected');
    expect(fulfilledRace).toHaveLength(1);
    expect(rejectedRace).toHaveLength(1);
    if (rejectedRace[0].status === 'rejected') {
      expect(rejectedRace[0].reason).toBeInstanceOf(ConflictException);
    }

    // Append-only trigger check: deleting a review_log row MUST be rejected by PostgreSQL
    await expect(
      prisma.reviewLog.deleteMany({ where: { userId: user.id, senseId: word.senseId } }),
    ).rejects.toThrow();

    // GET /srs/progress/:senseId returns accurate metrics and newest-first reviewLogs respecting limit
    const progressRes = await request(app.getHttpServer())
      .get(`/api/v1/srs/progress/${word.senseId}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .query({ limit: 3 })
      .expect(200);

    expect(progressRes.body.sense.senseId).toBe(word.senseId);
    expect(progressRes.body.progress).toMatchObject({
      state: 'LEARNING',
      repetitionCount: 1,
      reviewCount: 6,
      lapseCount: 1,
      rowVersion: 6,
    });
    expect(progressRes.body.reviewLogs).toHaveLength(3);
    expect(progressRes.body.reviewLogs[0].beforeState).toMatchObject({
      state: 'LEARNING',
      rowVersion: 5,
    });
    expect(progressRes.body.reviewLogs[0].afterState).toMatchObject({
      state: 'LEARNING',
      rowVersion: 6,
    });
    expect(progressRes.body.reviewLogs[1].rating).toBe('AGAIN');
    expect(progressRes.body.reviewLogs[1].beforeState).toMatchObject({
      state: 'MASTERED',
      rowVersion: 4,
    });
    expect(progressRes.body.reviewLogs[1].afterState).toMatchObject({
      state: 'LEARNING',
      rowVersion: 5,
    });
  });

  it('3. GET /srs/due prioritizes most overdue first, filters by readable deckId, excludes future/archived senses, and blocks foreign private deck (404)', async () => {
    const userA = await createVerifiedUser('due-a');
    const userB = await createVerifiedUser('due-b');

    const wOldest = await createGlobalWord('dueoldest', 'quá hạn 3 ngày');
    const wRecent = await createGlobalWord('duerecent', 'quá hạn 1 giờ');
    const wFuture = await createGlobalWord('duefuture', 'chưa đến hạn');
    const wArchived = await createGlobalWord('duearchived', 'đã lưu trữ');

    const deckA = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'SRS Filter Deck A' })
      .expect(201);
    const deckB = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ title: 'Secret Private Deck B' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/items`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ senseIds: [wRecent.senseId, wFuture.senseId] })
      .expect(200);

    await request(app.getHttpServer())
      .put(`/api/v1/vocabulary/saved/${wOldest.senseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ personalNote: 'Cần ôn gấp' })
      .expect(200);

    const now = Date.now();
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: userA.id,
          senseId: wOldest.senseId,
          state: 'REVIEW',
          repetitionCount: 2,
          intervalDays: 6,
          easeFactor: '2.50',
          dueAt: new Date(now - 3 * MS_PER_DAY),
          lastReviewedAt: new Date(now - 9 * MS_PER_DAY),
          reviewCount: 2,
          rowVersion: 2,
        },
        {
          userId: userA.id,
          senseId: wRecent.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          easeFactor: '2.36',
          dueAt: new Date(now - MS_PER_HOUR),
          lastReviewedAt: new Date(now - 25 * MS_PER_HOUR),
          reviewCount: 1,
          rowVersion: 1,
        },
        {
          userId: userA.id,
          senseId: wFuture.senseId,
          state: 'MASTERED',
          repetitionCount: 5,
          intervalDays: 30,
          easeFactor: '2.60',
          dueAt: new Date(now + 2 * MS_PER_DAY),
          lastReviewedAt: new Date(now - MS_PER_DAY),
          reviewCount: 5,
          rowVersion: 5,
        },
        {
          userId: userA.id,
          senseId: wArchived.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          easeFactor: '2.50',
          dueAt: new Date(now - 2 * MS_PER_DAY),
          lastReviewedAt: new Date(now - 3 * MS_PER_DAY),
          reviewCount: 1,
          rowVersion: 1,
        },
      ],
    });

    await prisma.vocabularySense.update({
      where: { id: wArchived.senseId },
      data: { archivedAt: new Date() },
    });

    // All due words -> oldest overdue first, future and archived excluded
    const allDue = await request(app.getHttpServer())
      .get('/api/v1/srs/due')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    expect(allDue.body.meta.total).toBe(2);
    expect(allDue.body.items.map((i: { senseId: string }) => i.senseId)).toEqual([
      wOldest.senseId,
      wRecent.senseId,
    ]);
    expect(allDue.body.items[0]).toMatchObject({
      easeFactor: 2.5,
      isSaved: true,
      personalNote: 'Cần ôn gấp',
    });

    // Filter by deckA -> only wRecent is due in deckA
    const deckDue = await request(app.getHttpServer())
      .get('/api/v1/srs/due')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ deckId: deckA.body.id })
      .expect(200);
    expect(deckDue.body.items.map((i: { senseId: string }) => i.senseId)).toEqual([
      wRecent.senseId,
    ]);

    // Filter by User B's PRIVATE deck -> 404 Not Found
    await request(app.getHttpServer())
      .get('/api/v1/srs/due')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ deckId: deckB.body.id })
      .expect(404);
  });

  it('4. GET /srs/summary deduplicates NEW words across saved/decks, matches dashboard dueCountToday, and GET /srs/progress/:senseId isolates private senses (404)', async () => {
    const userA = await createVerifiedUser('summary-a');
    const userB = await createVerifiedUser('summary-b');

    const wNewBoth = await createGlobalWord('sumnewboth', 'từ mới ở cả saved và deck');
    const wNewDeckOnly = await createGlobalWord('sumnewdeck', 'từ mới chỉ ở deck');
    const wLearningDue = await createGlobalWord('sumlearn', 'đang học đến hạn');
    const wReviewSoon = await createGlobalWord('sumrev', 'sắp đến hạn trong 24h');
    const wMastered = await createGlobalWord('summast', 'đã thành thạo');

    // Save wNewBoth in user_vocabulary AND put both NEW words in a personal deck -> NEW must count 2 (not 3!)
    await request(app.getHttpServer())
      .put(`/api/v1/vocabulary/saved/${wNewBoth.senseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({})
      .expect(200);

    const deckA = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Summary Deck A' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/items`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ senseIds: [wNewBoth.senseId, wNewDeckOnly.senseId] })
      .expect(200);

    const now = Date.now();
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: userA.id,
          senseId: wLearningDue.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          dueAt: new Date(now - 2 * MS_PER_HOUR),
          reviewCount: 1,
          rowVersion: 1,
        },
        {
          userId: userA.id,
          senseId: wReviewSoon.senseId,
          state: 'REVIEW',
          repetitionCount: 2,
          intervalDays: 6,
          dueAt: new Date(now + 6 * MS_PER_HOUR),
          reviewCount: 2,
          rowVersion: 2,
        },
        {
          userId: userA.id,
          senseId: wMastered.senseId,
          state: 'MASTERED',
          repetitionCount: 5,
          intervalDays: 30,
          dueAt: new Date(now + 10 * MS_PER_DAY),
          reviewCount: 5,
          rowVersion: 5,
        },
      ],
    });

    const [summaryRes, dashboardRes] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/srs/summary')
        .set('Authorization', `Bearer ${userA.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/users/me/dashboard')
        .set('Authorization', `Bearer ${userA.accessToken}`)
        .expect(200),
    ]);

    expect(summaryRes.body).toEqual({
      counts: {
        NEW: 2,
        LEARNING: 1,
        REVIEW: 1,
        MASTERED: 1,
      },
      dueCountToday: 1,
      upcomingDue24h: 1,
      totalTrackedWords: 5,
      totalReviews: 8,
    });
    expect(summaryRes.body.dueCountToday).toBe(dashboardRes.body.dueCountToday);

    // Unreviewed GLOBAL sense returns default NEW progress metrics cleanly
    const unreviewedRes = await request(app.getHttpServer())
      .get(`/api/v1/srs/progress/${wNewBoth.senseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(unreviewedRes.body.progress).toEqual({
      state: 'NEW',
      repetitionCount: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      dueAt: null,
      lastReviewedAt: null,
      reviewCount: 0,
      lapseCount: 0,
      rowVersion: 0,
      isDue: false,
    });
    expect(unreviewedRes.body.reviewLogs).toEqual([]);

    // User B creates a PRIVATE word -> User A calling GET /srs/progress/:userBPrivateSenseId gets 404
    const userBWord = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({
        term: `secretpriv-${randomUUID().slice(0, 6)}`,
        sense: { meaningVi: 'từ riêng tư của B' },
      })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/srs/progress/${userBWord.body.createdSense.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(404);
  });

  it('5. Moderation vs Republish: HIDDEN PUBLIC deck sense is excluded from /srs/due, /srs/summary, /users/me/dashboard, and /srs/progress/:senseId, while deprecated ACTIVE republished snapshot sense remains readable', async () => {
    const author = await createVerifiedUser('mod-author', true);
    const learner = await createVerifiedUser('mod-learner', true);

    // Author creates two PRIVATE decks with PRIVATE words and publishes both to PUBLIC
    const wMod = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        term: `modterm-${randomUUID().slice(0, 6)}`,
        sense: { meaningVi: 'từ sẽ bị kiểm duyệt ẩn' },
      })
      .expect(201);
    const wRepub = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        term: `repubterm-${randomUUID().slice(0, 6)}`,
        sense: { meaningVi: 'từ phiên bản 1 sẽ được republish' },
      })
      .expect(201);

    const modSourceDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ title: 'Source Deck To Moderate' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${modSourceDeck.body.id}/items`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ senseIds: [wMod.body.createdSense.id] })
      .expect(200);
    const modPubRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${modSourceDeck.body.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({})
      .expect(201);
    const modPubDeckId = modPubRes.body.publicDeckId as string;

    const repubSourceDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ title: 'Source Deck To Republish' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${repubSourceDeck.body.id}/items`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ senseIds: [wRepub.body.createdSense.id] })
      .expect(200);
    const repubPubV1Res = await request(app.getHttpServer())
      .post(`/api/v1/decks/${repubSourceDeck.body.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({})
      .expect(201);
    const repubPubV1DeckId = repubPubV1Res.body.publicDeckId as string;

    const [modPubItem, repubV1Item] = await Promise.all([
      prisma.deckItem.findFirstOrThrow({ where: { deckId: modPubDeckId } }),
      prisma.deckItem.findFirstOrThrow({ where: { deckId: repubPubV1DeckId } }),
    ]);

    // Learner previously studied BOTH PUBLIC senses and both are now overdue
    const now = Date.now();
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: learner.id,
          senseId: modPubItem.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          dueAt: new Date(now - 2 * MS_PER_HOUR),
          reviewCount: 1,
          rowVersion: 1,
        },
        {
          userId: learner.id,
          senseId: repubV1Item.senseId,
          state: 'REVIEW',
          repetitionCount: 2,
          intervalDays: 6,
          dueAt: new Date(now - MS_PER_HOUR),
          reviewCount: 2,
          rowVersion: 2,
        },
      ],
    });

    // Admin moderates modPubDeckId to HIDDEN
    await prisma.deck.update({
      where: { id: modPubDeckId },
      data: { moderationStatus: 'HIDDEN' },
    });

    // Author edits wRepub and republishes -> v1 snapshot becomes archived (ACTIVE) with v1 sense preserved for history
    await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/senses/${wRepub.body.createdSense.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ meaningVi: 'từ phiên bản 2 đã cập nhật' })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${repubSourceDeck.body.id}/republish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('Idempotency-Key', `srs-repub-v2-${randomUUID()}`)
      .send({})
      .expect(201);

    // Learner's /srs/due, /srs/summary, and /users/me/dashboard exclude the HIDDEN sense and KEEP the republished v1 sense!
    const [dueRes, summaryRes, dashboardRes] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/srs/due')
        .set('Authorization', `Bearer ${learner.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/srs/summary')
        .set('Authorization', `Bearer ${learner.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/users/me/dashboard')
        .set('Authorization', `Bearer ${learner.accessToken}`)
        .expect(200),
    ]);

    expect(dueRes.body.meta.total).toBe(1);
    expect(dueRes.body.items[0].senseId).toBe(repubV1Item.senseId);
    expect(summaryRes.body.dueCountToday).toBe(1);
    expect(summaryRes.body.counts.LEARNING).toBe(0);
    expect(summaryRes.body.counts.REVIEW).toBe(1);
    expect(dashboardRes.body.dueCountToday).toBe(1);

    // /srs/progress/:senseId blocks moderated HIDDEN sense (404) but preserves deprecated ACTIVE v1 sense (200)
    await request(app.getHttpServer())
      .get(`/api/v1/srs/progress/${modPubItem.senseId}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(404);

    const repubProgressRes = await request(app.getHttpServer())
      .get(`/api/v1/srs/progress/${repubV1Item.senseId}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(200);
    expect(repubProgressRes.body.progress.state).toBe('REVIEW');

    // Defense-in-depth at SRS write boundary: applyReviewInTx MUST reject moderated HIDDEN sense (409)
    // and leave review_logs untouched.
    const hiddenAnswerId = await createStudyAnswerFixture(learner.id, modPubItem.senseId, 'GOOD', {
      source: 'DAILY_REVIEW',
      mode: 'FLASHCARD',
    });
    await expect(
      prisma.$transaction((tx) =>
        srsService.applyReviewInTx({
          tx,
          userId: learner.id,
          senseId: modPubItem.senseId,
          studyAnswerId: hiddenAnswerId,
          rating: 'GOOD',
        }),
      ),
    ).rejects.toThrow(ConflictException);
    const hiddenLogCount = await prisma.reviewLog.count({
      where: { userId: learner.id, senseId: modPubItem.senseId },
    });
    expect(hiddenLogCount).toBe(0);
  });

  it('6. Session eligibility guard: DECK + QUIZ/LISTENING/TYPING/MATCHING cannot mutate UserWordProgress or create ReviewLog, while DECK + FLASHCARD and DAILY_REVIEW + QUIZ succeed', async () => {
    const user = await createVerifiedUser('eligibility', true);
    const blockedWord = await createGlobalWord('deckquizword', 'từ luyện tập thuần', true);
    const deckFlashcardWord = await createGlobalWord('deckfcword', 'từ flashcard bộ từ', true);
    const dailyQuizWord = await createGlobalWord('dailyquizword', 'từ ôn tập hằng ngày', true);

    const practiceModes: StudyMode[] = ['QUIZ', 'LISTENING', 'TYPING', 'MATCHING'];
    for (const mode of practiceModes) {
      const answerId = await createStudyAnswerFixture(user.id, blockedWord.senseId, 'GOOD', {
        source: 'DECK',
        mode,
      });

      await expect(
        prisma.$transaction((tx) =>
          srsService.applyReviewInTx({
            tx,
            userId: user.id,
            senseId: blockedWord.senseId,
            studyAnswerId: answerId,
            rating: 'GOOD',
          }),
        ),
      ).rejects.toThrow(UnprocessableEntityException);
    }

    const [blockedProgress, blockedLogCount] = await Promise.all([
      prisma.userWordProgress.findUnique({
        where: { userId_senseId: { userId: user.id, senseId: blockedWord.senseId } },
      }),
      prisma.reviewLog.count({
        where: { userId: user.id, senseId: blockedWord.senseId },
      }),
    ]);
    expect(blockedProgress).toBeNull();
    expect(blockedLogCount).toBe(0);

    // DECK + FLASHCARD -> eligible
    const deckFcAnswerId = await createStudyAnswerFixture(
      user.id,
      deckFlashcardWord.senseId,
      'GOOD',
      { source: 'DECK', mode: 'FLASHCARD' },
    );
    const deckFcResult = await prisma.$transaction((tx) =>
      srsService.applyReviewInTx({
        tx,
        userId: user.id,
        senseId: deckFlashcardWord.senseId,
        studyAnswerId: deckFcAnswerId,
        rating: 'GOOD',
      }),
    );
    expect(deckFcResult.wasNewlyApplied).toBe(true);
    expect(deckFcResult.progress.state).toBe('LEARNING');

    // DAILY_REVIEW + QUIZ -> eligible
    const dailyQuizAnswerId = await createStudyAnswerFixture(
      user.id,
      dailyQuizWord.senseId,
      'GOOD',
      { source: 'DAILY_REVIEW', mode: 'QUIZ' },
    );
    const dailyQuizResult = await prisma.$transaction((tx) =>
      srsService.applyReviewInTx({
        tx,
        userId: user.id,
        senseId: dailyQuizWord.senseId,
        studyAnswerId: dailyQuizAnswerId,
        rating: 'GOOD',
      }),
    );
    expect(dailyQuizResult.wasNewlyApplied).toBe(true);
    expect(dailyQuizResult.progress.state).toBe('LEARNING');
  });
});
