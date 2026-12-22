import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { AuthMailService, type SendOtpEmailParams } from '../src/modules/auth/auth-mail.service';
import { PrismaService } from '../src/prisma/prisma.service';

const MS_PER_HOUR = 3_600_000;

describe('Learning Module Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];
  const historyUserIds: string[] = [];
  const deletableUserIds: string[] = [];
  const historyGlobalEntryIds: string[] = [];
  const deletableGlobalEntryIds: string[] = [];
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
    // Clean up any temporary test achievements first (user_achievements has ON DELETE RESTRICT).
    if (createdAchievementIds.length > 0) {
      await prisma.userAchievement.deleteMany({
        where: { achievementId: { in: createdAchievementIds } },
      });
      await prisma.achievement.deleteMany({
        where: { id: { in: createdAchievementIds } },
      });
    }

    // Users with append-only review_logs / xp_events cannot be hard-deleted; anonymize cleanly.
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
      await prisma.studyAnswer.deleteMany({
        where: { item: { session: { userId: { in: deletableUserIds } } } },
      });
      await prisma.studySessionItem.deleteMany({
        where: { session: { userId: { in: deletableUserIds } } },
      });
      await prisma.studySession.deleteMany({
        where: { userId: { in: deletableUserIds } },
      });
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

  async function createVerifiedUser(prefix: string, willHaveImmutableHistory = false) {
    const email = `learn-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const password = 'LearnUser123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `Learner ${prefix}`, email, password })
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
      accessToken: verifyRes.body.accessToken as string,
    };
  }

  async function createGlobalWord(
    termPrefix: string,
    meaningVi: string,
    options?: { audioUrl?: string | null; willHaveImmutableHistory?: boolean },
  ) {
    const term = `${termPrefix}${randomUUID().slice(0, 5)}`;
    const entry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term,
        normalizedTerm: term.toLowerCase(),
        language: 'en',
        ipa: `/${term}/`,
        audioUrl: options?.audioUrl ?? null,
        visibility: 'GLOBAL',
        senses: {
          create: {
            senseOrder: 1,
            partOfSpeech: 'noun',
            meaningVi,
            definitionEn: `A formal definition explaining ${term} clearly.`,
            examples: {
              create: {
                position: 1,
                sentenceEn: `Use ${term} in an academic essay.`,
                translationVi: `Sử dụng ${term} trong bài luận học thuật.`,
              },
            },
          },
        },
      },
      include: { senses: true },
    });
    if (options?.willHaveImmutableHistory) {
      historyGlobalEntryIds.push(entry.id);
    } else {
      deletableGlobalEntryIds.push(entry.id);
    }
    return {
      entryId: entry.id,
      senseId: entry.senses[0].id,
      term: entry.term,
      meaningVi,
    };
  }

  async function createPrivateDeckWithSenses(
    accessToken: string,
    title: string,
    senseIds: string[],
  ): Promise<string> {
    const deckRes = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ title })
      .expect(201);

    if (senseIds.length > 0) {
      await request(app.getHttpServer())
        .post(`/api/v1/decks/${deckRes.body.id}/items`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ senseIds })
        .expect(200);
    }
    return deckRes.body.id as string;
  }

  it('1. Guards, DTO validation, DECK/DAILY_REVIEW rules, MATCHING ambiguity check, owner isolation, and forged completion rejection', async () => {
    await request(app.getHttpServer()).get('/api/v1/learning/hub').expect(401);
    await request(app.getHttpServer()).post('/api/v1/learning/sessions').send({}).expect(401);
    await request(app.getHttpServer()).get('/api/v1/learning/sessions').expect(401);

    const userA = await createVerifiedUser('guard-a');
    const userB = await createVerifiedUser('guard-b');

    const w1 = await createGlobalWord('guardalpha', 'nghĩa trùng lặp');
    const w2 = await createGlobalWord('guardbeta', 'Nghĩa Trùng Lặp'); // duplicate meaning!

    const emptyDeckId = await createPrivateDeckWithSenses(userA.accessToken, 'Empty Deck', []);
    const dupMeaningDeckId = await createPrivateDeckWithSenses(
      userA.accessToken,
      'Duplicate Meaning Deck',
      [w1.senseId, w2.senseId],
    );
    const foreignDeckId = await createPrivateDeckWithSenses(userB.accessToken, 'Secret Deck B', [
      w1.senseId,
    ]);

    // Missing Idempotency-Key -> 400
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId: dupMeaningDeckId })
      .expect(400);

    // DECK without deckId -> 400
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD' })
      .expect(400);

    // DAILY_REVIEW with deckId -> 400
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ source: 'DAILY_REVIEW', mode: 'FLASHCARD', deckId: dupMeaningDeckId })
      .expect(400);

    // Foreign PRIVATE deck -> 404
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId: foreignDeckId })
      .expect(404);

    // Empty deck -> 422
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId: emptyDeckId })
      .expect(422);

    // DAILY_REVIEW with 0 due words -> 422
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ source: 'DAILY_REVIEW', mode: 'FLASHCARD' })
      .expect(422);

    // MATCHING with 2 words sharing identical meaning -> 422 (PRD 8.6 anti-ambiguity!)
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'MATCHING', deckId: dupMeaningDeckId })
      .expect(422);

    // Start valid session for User A, then test User B isolation (404) & forged complete payload (400)
    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId: dupMeaningDeckId })
      .expect(201);

    const sessionId = createdRes.body.id as string;
    const itemId = createdRes.body.items[0].id as string;

    await request(app.getHttpServer())
      .get(`/api/v1/learning/sessions/${sessionId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${itemId}/answer`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/complete`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({})
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/abandon`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(404);

    // Forged elapsedMs / xp in complete payload -> 400 Bad Request
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/complete`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ elapsedMs: 1, xp: 999 })
      .expect(400);
  });

  it('2. Start session idempotency: concurrent double-click creates exactly 1 session, mismatched payload returns 409, and replay returns live state', async () => {
    const user = await createVerifiedUser('idem');
    const w1 = await createGlobalWord('idemone', 'một');
    const w2 = await createGlobalWord('idemtwo', 'hai');
    const deckId = await createPrivateDeckWithSenses(user.accessToken, 'Idempotency Deck', [
      w1.senseId,
      w2.senseId,
    ]);

    const key = `start-idem-${randomUUID()}`;
    const payload = { source: 'DECK', mode: 'QUIZ', deckId, limit: 2 };

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/learning/sessions')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('Idempotency-Key', key)
        .send(payload),
      request(app.getHttpServer())
        .post('/api/v1/learning/sessions')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('Idempotency-Key', key)
        .send(payload),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    expect(r1.body.id).toBe(r2.body.id);

    const sessionCount = await prisma.studySession.count({
      where: { userId: user.id, startRequestKey: key },
    });
    expect(sessionCount).toBe(1);

    // Different mode/limit with same Idempotency-Key -> 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', key)
      .send({ source: 'DECK', mode: 'TYPING', deckId, limit: 2 })
      .expect(409);

    // Answer item 1, then replay startSession -> live state shows answeredCount=1 and hides item 2's answerSpec
    const item1 = r1.body.items[0];
    const optId = item1.promptSnapshot.options[0].id as string;
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${r1.body.id}/items/${item1.id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ submittedAnswer: { selectedOptionId: optId } })
      .expect(200);

    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', key)
      .send(payload)
      .expect(200);

    expect(replayRes.body.answeredCount).toBe(1);
    expect(replayRes.body.items[0].revealedAnswer).not.toBeNull();
    expect(replayRes.body.items[1].revealedAnswer).toBeNull();
  });

  it('3. DECK + FLASHCARD full lifecycle: SRS update, answer retry/tamper 409, concurrent complete idempotency, XP/Streak/Achievement once', async () => {
    const user = await createVerifiedUser('fc-full', true);
    const w1 = await createGlobalWord('fcgood', 'từ nhớ tốt', { willHaveImmutableHistory: true });
    const w2 = await createGlobalWord('fcagain', 'từ cần ôn lại', {
      willHaveImmutableHistory: true,
    });
    const deckId = await createPrivateDeckWithSenses(user.accessToken, 'Flashcard SRS Deck', [
      w1.senseId,
      w2.senseId,
    ]);

    const startRes = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `fc-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId })
      .expect(201);

    const sessionId = startRes.body.id as string;
    expect(startRes.body.updatesSrs).toBe(true);
    expect(startRes.body.items).toHaveLength(2);
    expect(startRes.body.items[0].revealedAnswer).toBeNull();

    const item1Id = startRes.body.items[0].id as string;
    const item2Id = startRes.body.items[1].id as string;

    // Premature complete before answering all items -> 422
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/complete`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({})
      .expect(422);

    // FLASHCARD rejects submittedAnswer -> 400
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${item1Id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ submittedAnswer: { text: 'wrong-field' } })
      .expect(400);

    // Answer item 1: GOOD -> updates SRS + appends ReviewLog
    const ans1 = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${item1Id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ recallRating: 'GOOD', responseMs: 1400 })
      .expect(200);

    expect(ans1.body.alreadyAnswered).toBe(false);
    expect(ans1.body.isCorrect).toBeNull();
    expect(ans1.body.recallRating).toBe('GOOD');
    expect(ans1.body.srsProgress).toMatchObject({
      state: 'LEARNING',
      repetitionCount: 1,
      intervalDays: 1,
      easeFactor: 2.5,
      reviewCount: 1,
      rowVersion: 1,
    });

    // Exact retry -> idempotent (alreadyAnswered=true, rowVersion still 1)
    const ans1Retry = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${item1Id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(200);
    expect(ans1Retry.body.alreadyAnswered).toBe(true);
    expect(ans1Retry.body.srsProgress.rowVersion).toBe(1);

    // Changing rating after answering -> 409 Conflict (anti-cheat!)
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${item1Id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ recallRating: 'EASY' })
      .expect(409);

    // Answer item 2: AGAIN -> lapseCount=1
    const ans2 = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${item2Id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ recallRating: 'AGAIN', responseMs: 2100 })
      .expect(200);
    expect(ans2.body.srsProgress).toMatchObject({
      state: 'LEARNING',
      repetitionCount: 0,
      lapseCount: 1,
      rowVersion: 1,
    });

    // Concurrent double-click POST /complete -> exactly 1 newly completed, 1 replay; XP & Achievement awarded ONCE!
    const [compA, compB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/learning/sessions/${sessionId}/complete`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({}),
      request(app.getHttpServer())
        .post(`/api/v1/learning/sessions/${sessionId}/complete`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({}),
    ]);

    expect(compA.status).toBe(200);
    expect(compB.status).toBe(200);
    expect([compA.body.wasNewlyCompleted, compB.body.wasNewlyCompleted].sort()).toEqual([
      false,
      true,
    ]);

    const winner = compA.body.wasNewlyCompleted ? compA.body : compB.body;
    const loser = compA.body.wasNewlyCompleted ? compB.body : compA.body;

    // 2 items, 1 correct (GOOD), 1 incorrect (AGAIN) -> 10 + 1*2 = 12 XP + FIRST_STUDY_DAY (20 XP) = 32 XP!
    expect(winner).toMatchObject({
      sessionId,
      wasNewlyCompleted: true,
      itemCount: 2,
      correctCount: 1,
      incorrectCount: 1,
      accuracyPercent: 50,
      xpGranted: 12,
      achievementXpGranted: 20,
    });
    expect(winner.newAchievements.map((a: { code: string }) => a.code)).toContain(
      'FIRST_STUDY_DAY',
    );
    expect(winner.wordsToReview).toHaveLength(1);
    expect(winner.wordsToReview[0].senseId).toBe(w2.senseId);
    expect(winner.stats).toMatchObject({
      xpTotal: 32,
      level: 1,
      currentStreak: 1,
    });

    expect(loser.wasNewlyCompleted).toBe(false);
    expect(loser.xpGranted).toBe(12);
    expect(loser.achievementXpGranted).toBe(0);
    expect(loser.newAchievements).toEqual([]);

    // Verify DB integrity: 1 STUDY_SESSION xp_event, 1 ACHIEVEMENT xp_event, 2 review_logs, qualifyingReviewCount=2
    const [xpEvents, reviewLogCount, dailyActivity] = await Promise.all([
      prisma.xpEvent.findMany({ where: { userId: user.id } }),
      prisma.reviewLog.count({ where: { userId: user.id } }),
      prisma.userDailyActivity.findFirstOrThrow({ where: { userId: user.id } }),
    ]);
    expect(xpEvents).toHaveLength(2);
    expect(reviewLogCount).toBe(2);
    expect(dailyActivity.qualifyingSessions).toBe(1);
    expect(dailyActivity.qualifyingReviewCount).toBe(2);

    // Hub & session history reflect completed session cleanly
    const [hubRes, listRes] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/learning/hub')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/learning/sessions')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .query({ status: 'COMPLETED', mode: 'FLASHCARD' })
        .expect(200),
    ]);

    expect(hubRes.body.inProgressSession).toBeNull();
    expect(hubRes.body.stats).toMatchObject({
      xpTotal: 32,
      level: 1,
      currentStreak: 1,
      completedSessions: 1,
    });
    expect(listRes.body.meta.total).toBe(1);
    expect(listRes.body.items[0].xpGranted).toBe(12);
  });

  it('4. Pure practice DECK + QUIZ / LISTENING / TYPING / MATCHING: zero answerSpec leakage, accurate server grading, ZERO SRS mutations', async () => {
    const user = await createVerifiedUser('practice-modes', true);
    const words = [
      await createGlobalWord('pracalpha', 'nghĩa thứ nhất', {
        audioUrl: 'https://cdn.example.com/a.mp3',
        willHaveImmutableHistory: true,
      }),
      await createGlobalWord('pracbeta', 'nghĩa thứ hai', {
        audioUrl: null,
        willHaveImmutableHistory: true,
      }),
      await createGlobalWord('pracgamma', 'nghĩa thứ ba', { willHaveImmutableHistory: true }),
      await createGlobalWord('pracdelta', 'nghĩa thứ tư', { willHaveImmutableHistory: true }),
    ];
    const deckId = await createPrivateDeckWithSenses(
      user.accessToken,
      'Practice 4 Modes Deck',
      words.map((w) => w.senseId),
    );
    const wordBySenseId = new Map(words.map((w) => [w.senseId, w]));

    // --- 4A. DECK + QUIZ ---
    const quizStart = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `quiz-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'QUIZ', deckId })
      .expect(201);
    expect(quizStart.body.updatesSrs).toBe(false);
    expect(JSON.stringify(quizStart.body.items)).not.toContain('correctOptionId');

    // Reject recallRating on QUIZ (400) and unknown selectedOptionId (400)
    await request(app.getHttpServer())
      .post(
        `/api/v1/learning/sessions/${quizStart.body.id}/items/${quizStart.body.items[0].id}/answer`,
      )
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(400);
    await request(app.getHttpServer())
      .post(
        `/api/v1/learning/sessions/${quizStart.body.id}/items/${quizStart.body.items[0].id}/answer`,
      )
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ submittedAnswer: { selectedOptionId: 'opt_invalid' } })
      .expect(400);

    for (const item of quizStart.body.items) {
      const targetWord = wordBySenseId.get(item.senseId)!;
      const correctOpt = (item.promptSnapshot.options as Array<{ id: string; label: string }>).find(
        (o) => o.label === targetWord.meaningVi,
      )!;
      const ans = await request(app.getHttpServer())
        .post(`/api/v1/learning/sessions/${quizStart.body.id}/items/${item.id}/answer`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ submittedAnswer: { selectedOptionId: correctOpt.id } })
        .expect(200);
      expect(ans.body.isCorrect).toBe(true);
      expect(ans.body.recallRating).toBeNull();
      expect(ans.body.srsProgress).toBeNull();
      expect(ans.body.revealedAnswer.correctOptionId).toBe(correctOpt.id);
    }
    const quizComp = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${quizStart.body.id}/complete`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({})
      .expect(200);
    expect(quizComp.body.accuracyPercent).toBe(100);

    // --- 4B. DECK + LISTENING ---
    const listenStart = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `listen-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'LISTENING', deckId, limit: 2 })
      .expect(201);
    expect(listenStart.body.items[0].promptSnapshot.audioAvailable).toBe(true);
    expect(listenStart.body.items[0].promptSnapshot.fallbackHint).toBeNull();
    expect(listenStart.body.items[1].promptSnapshot.audioAvailable).toBe(false);
    expect(listenStart.body.items[1].promptSnapshot.fallbackHint.meaningVi).toBe('nghĩa thứ hai');

    // --- 4C. DECK + TYPING ---
    const typingStart = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `typing-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'TYPING', deckId, limit: 2 })
      .expect(201);

    // Prompt must NOT leak target English terms!
    expect(JSON.stringify(typingStart.body.items[0].promptSnapshot).toLowerCase()).not.toContain(
      words[0].term.toLowerCase(),
    );

    const typingExact = await request(app.getHttpServer())
      .post(
        `/api/v1/learning/sessions/${typingStart.body.id}/items/${typingStart.body.items[0].id}/answer`,
      )
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ submittedAnswer: { text: `  ${words[0].term.toUpperCase()}!  ` } })
      .expect(200);
    expect(typingExact.body.isCorrect).toBe(true);
    expect(typingExact.body.feedbackCode).toBe('EXACT');

    const typoInput = words[1].term.slice(0, -1); // 1 missing character -> NEAR_MISS_SPELLING
    const typingTypo = await request(app.getHttpServer())
      .post(
        `/api/v1/learning/sessions/${typingStart.body.id}/items/${typingStart.body.items[1].id}/answer`,
      )
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ submittedAnswer: { text: typoInput } })
      .expect(200);
    expect(typingTypo.body.isCorrect).toBe(false);
    expect(typingTypo.body.feedbackCode).toBe('NEAR_MISS_SPELLING');

    // --- 4D. DECK + MATCHING ---
    const matchStart = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `match-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'MATCHING', deckId })
      .expect(201);
    expect(JSON.stringify(matchStart.body.items)).not.toContain('correctMatchId');

    for (const item of matchStart.body.items) {
      const targetWord = wordBySenseId.get(item.senseId)!;
      const rightCard = (
        item.promptSnapshot.boardRightCards as Array<{ matchId: string; meaning: string }>
      ).find((c) => c.meaning === targetWord.meaningVi)!;
      const ans = await request(app.getHttpServer())
        .post(`/api/v1/learning/sessions/${matchStart.body.id}/items/${item.id}/answer`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ submittedAnswer: { selectedMatchId: rightCard.matchId } })
        .expect(200);
      expect(ans.body.isCorrect).toBe(true);
      expect(ans.body.srsProgress).toBeNull();
    }

    // Confirm ZERO SRS mutations occurred across all 4 pure-practice modes!
    const [progressCount, reviewLogCount] = await Promise.all([
      prisma.userWordProgress.count({ where: { userId: user.id } }),
      prisma.reviewLog.count({ where: { userId: user.id } }),
    ]);
    expect(progressCount).toBe(0);
    expect(reviewLogCount).toBe(0);
  });

  it('5. DAILY_REVIEW + QUIZ maps correctness to GOOD/AGAIN in SRS and enforces the 200 XP/day STUDY_SESSION cap', async () => {
    const user = await createVerifiedUser('daily-cap', true);
    const wDue1 = await createGlobalWord('dailyone', 'ôn tập thứ nhất', {
      willHaveImmutableHistory: true,
    });
    const wDue2 = await createGlobalWord('dailytwo', 'ôn tập thứ hai', {
      willHaveImmutableHistory: true,
    });

    const pastDue = new Date(Date.now() - 2 * MS_PER_HOUR);
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: user.id,
          senseId: wDue1.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          easeFactor: '2.50',
          dueAt: pastDue,
          reviewCount: 1,
          rowVersion: 1,
        },
        {
          userId: user.id,
          senseId: wDue2.senseId,
          state: 'REVIEW',
          repetitionCount: 2,
          intervalDays: 6,
          easeFactor: '2.50',
          dueAt: pastDue,
          reviewCount: 2,
          rowVersion: 2,
        },
      ],
    });

    const startRes = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `daily-${randomUUID()}`)
      .send({ source: 'DAILY_REVIEW', mode: 'QUIZ' })
      .expect(201);

    expect(startRes.body.updatesSrs).toBe(true);
    expect(startRes.body.items).toHaveLength(2);

    const bySense = new Map([
      [wDue1.senseId, wDue1],
      [wDue2.senseId, wDue2],
    ]);

    // Answer item 0 correctly (-> GOOD, rep 1->2, REVIEW), item 1 wrongly (-> AGAIN, rep->0, LEARNING)
    const item0 = startRes.body.items[0];
    const item0Word = bySense.get(item0.senseId)!;
    const item0CorrectOpt = (
      item0.promptSnapshot.options as Array<{ id: string; label: string }>
    ).find((o) => o.label === item0Word.meaningVi)!;

    const a0 = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${startRes.body.id}/items/${item0.id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ submittedAnswer: { selectedOptionId: item0CorrectOpt.id } })
      .expect(200);
    expect(a0.body.isCorrect).toBe(true);
    expect(a0.body.recallRating).toBe('GOOD');
    expect(a0.body.srsProgress).not.toBeNull();

    const item1 = startRes.body.items[1];
    const item1Word = bySense.get(item1.senseId)!;
    const item1WrongOpt = (
      item1.promptSnapshot.options as Array<{ id: string; label: string }>
    ).find((o) => o.label !== item1Word.meaningVi)!;

    const a1 = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${startRes.body.id}/items/${item1.id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ submittedAnswer: { selectedOptionId: item1WrongOpt.id } })
      .expect(200);
    expect(a1.body.isCorrect).toBe(false);
    expect(a1.body.recallRating).toBe('AGAIN');
    expect(a1.body.srsProgress.state).toBe('LEARNING');
    expect(a1.body.srsProgress.repetitionCount).toBe(0);

    // Pre-seed today's STUDY_SESSION XP to 195 via a completed fixture session so the 200/day cap triggers!
    const priorSession = await prisma.studySession.create({
      data: {
        userId: user.id,
        source: 'DAILY_REVIEW',
        mode: 'FLASHCARD',
        status: 'COMPLETED',
        startRequestKey: `prior-cap-${randomUUID()}`,
        itemCount: 1,
        correctCount: 1,
        elapsedMs: 1000,
        completedAt: new Date(),
      },
    });
    await prisma.xpEvent.create({
      data: {
        userId: user.id,
        source: 'STUDY_SESSION',
        studySessionId: priorSession.id,
        delta: 195,
        occurredAt: new Date(),
      },
    });
    await prisma.userStats.upsert({
      where: { userId: user.id },
      update: { xpTotal: 195 },
      create: { userId: user.id, xpTotal: 195 },
    });

    // Completing this DAILY_REVIEW session would request 10 + 2 + 5 = 17 XP,
    // but PostgreSQL MUST clamp STUDY_SESSION grant to 200 - 195 = 5 XP!
    const compRes = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${startRes.body.id}/complete`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({})
      .expect(200);

    expect(compRes.body.wasNewlyCompleted).toBe(true);
    expect(compRes.body.xpGranted).toBe(5);
    expect(compRes.body.achievementXpGranted).toBe(20); // FIRST_STUDY_DAY is ACHIEVEMENT XP (outside daily session cap)
    expect(compRes.body.stats.xpTotal).toBe(220); // 195 + 5 + 20
  });

  it('6. Abandonment idempotency, COMPLETED abandon rejection (409), and moderated HIDDEN PUBLIC deck session handling', async () => {
    const author = await createVerifiedUser('mod-author', true);
    const learner = await createVerifiedUser('mod-learner', true);

    const privWord = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        term: `modlearn-${randomUUID().slice(0, 6)}`,
        sense: { meaningVi: 'nội dung sẽ bị kiểm duyệt' },
      })
      .expect(201);

    const srcDeckId = await createPrivateDeckWithSenses(author.accessToken, 'Public Study Source', [
      privWord.body.createdSense.id,
    ]);
    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${srcDeckId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({})
      .expect(201);
    const pubDeckId = pubRes.body.publicDeckId as string;

    // 6A. Start & complete a session -> attempting abandon MUST return 409
    const sCompleted = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .set('Idempotency-Key', `comp-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId: pubDeckId })
      .expect(201);
    await request(app.getHttpServer())
      .post(
        `/api/v1/learning/sessions/${sCompleted.body.id}/items/${sCompleted.body.items[0].id}/answer`,
      )
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sCompleted.body.id}/complete`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({})
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sCompleted.body.id}/abandon`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(409);

    // 6B. Start another session -> Admin moderates pubDeckId to HIDDEN mid-session!
    const sMod = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .set('Idempotency-Key', `mod-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId: pubDeckId })
      .expect(201);

    await prisma.deck.update({
      where: { id: pubDeckId },
      data: { moderationStatus: 'HIDDEN' },
    });

    // Detail masks title & redacts violating promptSnapshot; answer & complete blocked (409)
    const modDetail = await request(app.getHttpServer())
      .get(`/api/v1/learning/sessions/${sMod.body.id}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(200);
    expect(modDetail.body.deckTitle).toBe('Bộ từ không còn khả dụng');
    expect(modDetail.body.items[0].promptSnapshot).toEqual({ unavailable: true });

    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sMod.body.id}/items/${sMod.body.items[0].id}/answer`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(409);

    // Abandon STILL succeeds (idempotently) so the learner can cleanly dismiss the moderated session!
    const ab1 = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sMod.body.id}/abandon`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(200);
    expect(ab1.body).toMatchObject({ status: 'ABANDONED', wasAlreadyAbandoned: false });

    const ab2 = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sMod.body.id}/abandon`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(200);
    expect(ab2.body).toMatchObject({ status: 'ABANDONED', wasAlreadyAbandoned: true });

    // Abandoned session rejects complete (409)
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sMod.body.id}/complete`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({})
      .expect(409);
  });

  it('7. Zero-XP achievement (xpReward = 0) unlocks into user_achievements WITHOUT creating an xp_events row', async () => {
    const zeroAch = await prisma.achievement.create({
      data: {
        code: `ZERO_XP_TEST_${randomUUID().slice(0, 8).toUpperCase()}`,
        title: 'Huy hiệu 0 XP',
        description: 'Kiểm thử thành tích có xpReward = 0 không tạo xp_events.',
        ruleKind: 'COMPLETED_SESSIONS',
        ruleConfig: { minSessions: 1 },
        xpReward: 0,
        isActive: true,
      },
    });
    createdAchievementIds.push(zeroAch.id);

    const user = await createVerifiedUser('zero-xp-ach', true);
    const w = await createGlobalWord('zeroxpword', 'từ kiểm thử huy hiệu 0 XP', {
      willHaveImmutableHistory: true,
    });
    const deckId = await createPrivateDeckWithSenses(user.accessToken, 'Zero XP Deck', [w.senseId]);

    const s = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `zeroxp-${randomUUID()}`)
      .send({ source: 'DECK', mode: 'FLASHCARD', deckId })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${s.body.id}/items/${s.body.items[0].id}/answer`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(200);

    const compRes = await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${s.body.id}/complete`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({})
      .expect(200);

    expect(compRes.body.newAchievements.map((a: { code: string }) => a.code)).toContain(
      zeroAch.code,
    );

    const [awardedRow, zeroXpEventCount] = await Promise.all([
      prisma.userAchievement.findUnique({
        where: { userId_achievementId: { userId: user.id, achievementId: zeroAch.id } },
      }),
      prisma.xpEvent.count({
        where: { userId: user.id, achievementId: zeroAch.id },
      }),
    ]);
    expect(awardedRow).not.toBeNull();
    expect(zeroXpEventCount).toBe(0);
  });

  it('8. P1 regression: DAILY_REVIEW blocks moderated HIDDEN PUBLIC sense across GET, submitAnswer, and complete (zero ReviewLog, zero XP), while abandon still succeeds', async () => {
    const author = await createVerifiedUser('dr-mod-author', true);
    const learner = await createVerifiedUser('dr-mod-learner', true);

    const privWord = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        term: `drmod-${randomUUID().slice(0, 6)}`,
        sense: { meaningVi: 'từ PUBLIC sẽ bị ẩn trong lúc đang ôn DAILY_REVIEW' },
      })
      .expect(201);

    const srcDeckId = await createPrivateDeckWithSenses(
      author.accessToken,
      'Daily Review Moderation Deck',
      [privWord.body.createdSense.id],
    );
    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${srcDeckId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({})
      .expect(201);
    const pubDeckId = pubRes.body.publicDeckId as string;
    const pubItem = await prisma.deckItem.findFirstOrThrow({ where: { deckId: pubDeckId } });

    // Learner previously studied pubItem.senseId and it is now due for DAILY_REVIEW
    const goodWord = await createGlobalWord('drgood', 'từ GLOBAL bình thường', {
      willHaveImmutableHistory: true,
    });
    const pastDue = new Date(Date.now() - 2 * MS_PER_HOUR);
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: learner.id,
          senseId: pubItem.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          easeFactor: '2.50',
          dueAt: new Date(pastDue.getTime() - 10_000),
          reviewCount: 1,
          rowVersion: 1,
        },
        {
          userId: learner.id,
          senseId: goodWord.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          easeFactor: '2.50',
          dueAt: pastDue,
          reviewCount: 1,
          rowVersion: 1,
        },
      ],
    });

    // 1. Learner starts a DAILY_REVIEW session (deckId = null) capturing both senses
    const startRes = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .set('Idempotency-Key', `dr-mod-${randomUUID()}`)
      .send({ source: 'DAILY_REVIEW', mode: 'FLASHCARD' })
      .expect(201);

    const sessionId = startRes.body.id as string;
    const pubSessionItem = (startRes.body.items as Array<{ id: string; senseId: string }>).find(
      (i) => i.senseId === pubItem.senseId,
    )!;
    const goodSessionItem = (startRes.body.items as Array<{ id: string; senseId: string }>).find(
      (i) => i.senseId === goodWord.senseId,
    )!;

    // Learner answers the healthy GLOBAL word first before moderation happens
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${goodSessionItem.id}/answer`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(200);

    // 2. Admin moderates the PUBLIC deck to HIDDEN mid-session!
    await prisma.deck.update({
      where: { id: pubDeckId },
      data: { moderationStatus: 'HIDDEN' },
    });

    // 3. GET /sessions/:id redacts the HIDDEN sense's promptSnapshot & revealedAnswer (while keeping healthy GLOBAL item readable)
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/learning/sessions/${sessionId}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(200);

    const detailPubItem = (
      detailRes.body.items as Array<{
        id: string;
        promptSnapshot: Record<string, unknown>;
        revealedAnswer: unknown;
      }>
    ).find((i) => i.id === pubSessionItem.id)!;
    expect(detailPubItem.promptSnapshot).toEqual({ unavailable: true });
    expect(detailPubItem.revealedAnswer).toBeNull();

    // 4. submitAnswer on the HIDDEN sense -> 409 Conflict; ZERO ReviewLog created for it!
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/items/${pubSessionItem.id}/answer`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ recallRating: 'GOOD' })
      .expect(409);

    const [hiddenReviewLogs, progressRow] = await Promise.all([
      prisma.reviewLog.count({ where: { userId: learner.id, senseId: pubItem.senseId } }),
      prisma.userWordProgress.findUniqueOrThrow({
        where: { userId_senseId: { userId: learner.id, senseId: pubItem.senseId } },
      }),
    ]);
    expect(hiddenReviewLogs).toBe(0);
    expect(progressRow.rowVersion).toBe(1);

    // 5. Completing this DAILY_REVIEW session containing moderated content -> 409 Conflict, ZERO XP granted!
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/complete`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({})
      .expect(409);

    const xpCount = await prisma.xpEvent.count({ where: { userId: learner.id } });
    expect(xpCount).toBe(0);

    // 6. Abandoning the session STILL succeeds so learner is never stuck
    await request(app.getHttpServer())
      .post(`/api/v1/learning/sessions/${sessionId}/abandon`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(200);
  });

  it('9. P2 regression: DAILY_REVIEW + MATCHING paginates past duplicate-meaning overdue words across batches to collect limit=2 unambiguous pairs', async () => {
    const user = await createVerifiedUser('dr-match-batch', true);

    // Create 42 overdue GLOBAL words: first 41 share meaningVi='lớn' (exceeding single batch size 40!),
    // while the 42nd word has distinct meaningVi='nhỏ'.
    const baseDueMs = Date.now() - 10 * MS_PER_HOUR;
    const progressRows: Array<{
      userId: string;
      senseId: string;
      state: 'LEARNING';
      repetitionCount: number;
      intervalDays: number;
      easeFactor: string;
      dueAt: Date;
      reviewCount: number;
      rowVersion: number;
    }> = [];

    let firstLargeSenseId = '';
    for (let i = 0; i < 41; i += 1) {
      const w = await createGlobalWord(`bigsyn${i}`, 'lớn', { willHaveImmutableHistory: true });
      if (i === 0) {
        firstLargeSenseId = w.senseId;
      }
      progressRows.push({
        userId: user.id,
        senseId: w.senseId,
        state: 'LEARNING',
        repetitionCount: 1,
        intervalDays: 1,
        easeFactor: '2.50',
        dueAt: new Date(baseDueMs + i * 1_000),
        reviewCount: 1,
        rowVersion: 1,
      });
    }

    const smallWord = await createGlobalWord('smallsyn', 'nhỏ', { willHaveImmutableHistory: true });
    progressRows.push({
      userId: user.id,
      senseId: smallWord.senseId,
      state: 'LEARNING',
      repetitionCount: 1,
      intervalDays: 1,
      easeFactor: '2.50',
      dueAt: new Date(baseDueMs + 41 * 1_000),
      reviewCount: 1,
      rowVersion: 1,
    });

    await prisma.userWordProgress.createMany({ data: progressRows });

    // Request limit=2 -> must scan across batch boundary past the 41 duplicates and pair bigsyn0 ('lớn') with smallsyn ('nhỏ')!
    const startRes = await request(app.getHttpServer())
      .post('/api/v1/learning/sessions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', `dr-match-${randomUUID()}`)
      .send({ source: 'DAILY_REVIEW', mode: 'MATCHING', limit: 2 })
      .expect(201);

    expect(startRes.body.items).toHaveLength(2);
    const pickedSenseIds = (startRes.body.items as Array<{ senseId: string }>)
      .map((i) => i.senseId)
      .sort();
    expect(pickedSenseIds).toEqual([firstLargeSenseId, smallWord.senseId].sort());
  });

  it('10. P1 cross-item leak regression: DAILY_REVIEW in MATCHING, QUIZ, and LISTENING redacts ALL items when any PUBLIC sense is moderated HIDDEN so no term/meaning leaks via sibling options or boardRightCards', async () => {
    const author = await createVerifiedUser('crossleak-author', true);
    const learner = await createVerifiedUser('crossleak-learner', true);

    const secretTerm = `violatingterm${randomUUID().slice(0, 6)}`;
    const secretMeaning = `nội dung vi phạm đặc thù ${randomUUID().slice(0, 6)}`;

    const privWord = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        term: secretTerm,
        sense: { meaningVi: secretMeaning },
      })
      .expect(201);

    const srcDeckId = await createPrivateDeckWithSenses(author.accessToken, 'Cross Leak Deck', [
      privWord.body.createdSense.id,
    ]);
    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${srcDeckId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({})
      .expect(201);
    const pubDeckId = pubRes.body.publicDeckId as string;
    const pubItem = await prisma.deckItem.findFirstOrThrow({ where: { deckId: pubDeckId } });

    const healthyWord = await createGlobalWord('healthyword', 'nghĩa hoàn toàn hợp lệ', {
      willHaveImmutableHistory: true,
    });

    const pastDue = new Date(Date.now() - 3 * MS_PER_HOUR);
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: learner.id,
          senseId: pubItem.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          easeFactor: '2.50',
          dueAt: new Date(pastDue.getTime() - 10_000),
          reviewCount: 1,
          rowVersion: 1,
        },
        {
          userId: learner.id,
          senseId: healthyWord.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          easeFactor: '2.50',
          dueAt: pastDue,
          reviewCount: 1,
          rowVersion: 1,
        },
      ],
    });

    // Create DAILY_REVIEW sessions in ALL THREE cross-item modes BEFORE moderation happens
    const modes: Array<'MATCHING' | 'QUIZ' | 'LISTENING'> = ['MATCHING', 'QUIZ', 'LISTENING'];
    const createdSessions: Array<{
      mode: 'MATCHING' | 'QUIZ' | 'LISTENING';
      sessionId: string;
      healthyItemId: string;
      sampleAnswer: Record<string, unknown>;
    }> = [];

    for (const mode of modes) {
      const startRes = await request(app.getHttpServer())
        .post('/api/v1/learning/sessions')
        .set('Authorization', `Bearer ${learner.accessToken}`)
        .set('Idempotency-Key', `crossleak-${mode}-${randomUUID()}`)
        .send({ source: 'DAILY_REVIEW', mode })
        .expect(201);

      // Confirm that before moderation, the hidden term/meaning was indeed embedded across the session
      const preJson = JSON.stringify(startRes.body);
      expect(preJson.includes(secretTerm) || preJson.includes(secretMeaning)).toBe(true);

      const healthyItem = (
        startRes.body.items as Array<{
          id: string;
          senseId: string;
          promptSnapshot: Record<string, unknown>;
        }>
      ).find((i) => i.senseId === healthyWord.senseId)!;

      const sampleAnswer =
        mode === 'MATCHING'
          ? {
              selectedMatchId: (
                healthyItem.promptSnapshot.boardRightCards as Array<{ matchId: string }>
              )[0].matchId,
            }
          : {
              selectedOptionId: (healthyItem.promptSnapshot.options as Array<{ id: string }>)[0].id,
            };

      createdSessions.push({
        mode,
        sessionId: startRes.body.id as string,
        healthyItemId: healthyItem.id,
        sampleAnswer,
      });
    }

    // Admin moderates the PUBLIC deck to HIDDEN
    await prisma.deck.update({
      where: { id: pubDeckId },
      data: { moderationStatus: 'HIDDEN' },
    });

    // Across ALL THREE modes (MATCHING, QUIZ, LISTENING):
    // 1. GET /sessions/:id MUST NOT contain secretTerm or secretMeaning anywhere (every item redacted)
    // 2. Submitting an answer even on the healthy GLOBAL sibling item MUST return 409 Conflict
    // 3. Abandoning each session MUST still succeed (200 OK)
    for (const entry of createdSessions) {
      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/learning/sessions/${entry.sessionId}`)
        .set('Authorization', `Bearer ${learner.accessToken}`)
        .expect(200);

      const serialized = JSON.stringify(detailRes.body);
      expect(serialized).not.toContain(secretTerm);
      expect(serialized).not.toContain(secretMeaning);
      for (const item of detailRes.body.items as Array<{
        promptSnapshot: Record<string, unknown>;
        revealedAnswer: unknown;
      }>) {
        expect(item.promptSnapshot).toEqual({ unavailable: true });
        expect(item.revealedAnswer).toBeNull();
      }

      await request(app.getHttpServer())
        .post(`/api/v1/learning/sessions/${entry.sessionId}/items/${entry.healthyItemId}/answer`)
        .set('Authorization', `Bearer ${learner.accessToken}`)
        .send({ submittedAnswer: entry.sampleAnswer })
        .expect(409);

      await request(app.getHttpServer())
        .post(`/api/v1/learning/sessions/${entry.sessionId}/abandon`)
        .set('Authorization', `Bearer ${learner.accessToken}`)
        .expect(200);
    }

    // Zero ReviewLogs written across all 3 blocked submissions
    const logCount = await prisma.reviewLog.count({ where: { userId: learner.id } });
    expect(logCount).toBe(0);
  });
});
