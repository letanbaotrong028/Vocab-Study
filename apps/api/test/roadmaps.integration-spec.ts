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

describe('Roadmaps Module Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];
  const createdUserIds: string[] = [];
  const createdPathIds: string[] = [];
  const createdDeckIds: string[] = [];
  const createdGlobalEntryIds: string[] = [];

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
    if (createdUserIds.length > 0) {
      await prisma.userWordProgress.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.userVocabulary.deleteMany({ where: { userId: { in: createdUserIds } } });
    }

    if (createdPathIds.length > 0) {
      await prisma.learningPathDeck.deleteMany({ where: { pathId: { in: createdPathIds } } });
      await prisma.learningPath.deleteMany({ where: { id: { in: createdPathIds } } });
    }

    if (createdDeckIds.length > 0) {
      await prisma.deckItem.deleteMany({ where: { deckId: { in: createdDeckIds } } });
      await prisma.deck.deleteMany({ where: { id: { in: createdDeckIds } } });
    }

    if (createdUserIds.length > 0) {
      await prisma.deckItem.deleteMany({
        where: { deck: { ownerUserId: { in: createdUserIds } } },
      });
      await prisma.deck.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });
    }

    if (createdGlobalEntryIds.length > 0) {
      await prisma.vocabularySense.deleteMany({
        where: { entryId: { in: createdGlobalEntryIds } },
      });
      await prisma.vocabularyEntry.deleteMany({ where: { id: { in: createdGlobalEntryIds } } });
    }

    if (createdUserIds.length > 0) {
      await prisma.userStats.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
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

  async function createVerifiedUser(prefix: string) {
    const email = `roadmap-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const password = 'RoadmapUser123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `Roadmap ${prefix}`, email, password })
      .expect(201);

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email) })
      .expect(200);

    createdUserIds.push(verifyRes.body.user.id);
    return {
      id: verifyRes.body.user.id as string,
      email,
      accessToken: verifyRes.body.accessToken as string,
    };
  }

  async function createAdminUser(prefix: string): Promise<string> {
    const email = `roadmap-admin-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const admin = await prisma.user.create({
      data: {
        email,
        displayName: `Admin ${prefix}`,
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        stats: { create: {} },
      },
      select: { id: true },
    });
    createdUserIds.push(admin.id);
    return admin.id;
  }

  async function createGlobalWord(term: string, meaningVi: string, definitionEn: string) {
    const entry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term,
        normalizedTerm: term.trim().toLowerCase(),
        language: 'en',
        ipa: '/test/',
        visibility: 'GLOBAL',
        senses: {
          create: {
            senseOrder: 1,
            partOfSpeech: 'noun',
            meaningVi,
            definitionEn,
            examples: {
              create: {
                position: 1,
                sentenceEn: `Sentence with ${term}.`,
                translationVi: `Câu ví dụ với ${term}.`,
              },
            },
          },
        },
      },
      include: { senses: true },
    });
    createdGlobalEntryIds.push(entry.id);
    return {
      entryId: entry.id,
      senseId: entry.senses[0].id,
      term: entry.term,
    };
  }

  async function createOfficialDeck(
    adminId: string,
    title: string,
    senseIds: string[],
  ): Promise<string> {
    const deck = await prisma.deck.create({
      data: {
        ownerUserId: adminId,
        kind: 'OFFICIAL',
        title,
        description: `Description for ${title}`,
        visibility: 'PUBLIC',
        moderationStatus: 'ACTIVE',
        publishedAt: new Date(),
      },
      select: { id: true },
    });
    createdDeckIds.push(deck.id);

    for (let i = 0; i < senseIds.length; i += 1) {
      await prisma.deckItem.create({
        data: {
          deckId: deck.id,
          senseId: senseIds[i],
          position: i + 1,
        },
      });
    }

    return deck.id;
  }

  it('1. GET /roadmaps filters published-only, category/level/search/sortBy, hides drafts (404), and rejects invalid Bearer token (401)', async () => {
    const adminId = await createAdminUser('list');
    const tag = randomUUID().slice(0, 8);
    const w1 = await createGlobalWord(`rmalpha-${tag}`, 'từ alpha', 'alpha definition');
    const w2 = await createGlobalWord(`rmbeta-${tag}`, 'từ beta', 'beta definition');

    const officialDeck1 = await createOfficialDeck(adminId, `Official 1 ${tag}`, [
      w1.senseId,
      w2.senseId,
    ]);
    const officialDeck2 = await createOfficialDeck(adminId, `Official 2 ${tag}`, [w1.senseId]);

    const publishedIelts = await prisma.learningPath.create({
      data: {
        slug: `rm-ielts-${tag}`,
        title: `Roadmap IELTS ${tag}`,
        description: `Academic reading prep ${tag}`,
        category: `IELTS-${tag}`,
        level: `B2-${tag}`,
        isPublished: true,
        publishedAt: new Date(Date.now() - 10_000),
        deckLinks: {
          create: [{ deckId: officialDeck1, position: 1 }],
        },
      },
      select: { id: true, slug: true },
    });
    createdPathIds.push(publishedIelts.id);

    const publishedToeic = await prisma.learningPath.create({
      data: {
        slug: `rm-toeic-${tag}`,
        title: `Roadmap TOEIC ${tag}`,
        description: `Business listening prep ${tag}`,
        category: `TOEIC-${tag}`,
        level: `A2-${tag}`,
        isPublished: true,
        publishedAt: new Date(),
        deckLinks: {
          create: [{ deckId: officialDeck2, position: 1 }],
        },
      },
      select: { id: true, slug: true },
    });
    createdPathIds.push(publishedToeic.id);

    const draftPath = await prisma.learningPath.create({
      data: {
        slug: `rm-draft-${tag}`,
        title: `Roadmap Draft ${tag}`,
        description: `Unpublished draft ${tag}`,
        category: `IELTS-${tag}`,
        level: `B2-${tag}`,
        isPublished: false,
        publishedAt: null,
        deckLinks: {
          create: [{ deckId: officialDeck1, position: 1 }],
        },
      },
      select: { id: true, slug: true },
    });
    createdPathIds.push(draftPath.id);

    // Guest search by tag returns ONLY the 2 published roadmaps (draft excluded), ordered newest first, progress = null
    const guestList = await request(app.getHttpServer())
      .get('/api/v1/roadmaps')
      .query({ search: tag, sortBy: 'publishedAt', sortOrder: 'desc' })
      .expect(200);

    expect(guestList.body.meta.total).toBe(2);
    expect(guestList.body.items.map((p: { slug: string }) => p.slug)).toEqual([
      publishedToeic.slug,
      publishedIelts.slug,
    ]);
    expect(guestList.body.items[0]).toMatchObject({
      deckCount: 1,
      wordCount: 1,
      progress: null,
    });
    expect(guestList.body.items[1]).toMatchObject({
      deckCount: 1,
      wordCount: 2,
      progress: null,
    });

    // Case-insensitive category + level filtering
    const filteredList = await request(app.getHttpServer())
      .get('/api/v1/roadmaps')
      .query({ category: `ielts-${tag}`, level: `b2-${tag}` })
      .expect(200);
    expect(filteredList.body.items.map((p: { slug: string }) => p.slug)).toEqual([
      publishedIelts.slug,
    ]);

    // Draft roadmap returns 404 on both detail and nested deck endpoints
    await request(app.getHttpServer()).get(`/api/v1/roadmaps/${draftPath.slug}`).expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${draftPath.slug}/decks/${officialDeck1}`)
      .expect(404);

    // Malformed slug returns 404 cleanly
    await request(app.getHttpServer()).get('/api/v1/roadmaps/INVALID_SLUG!!').expect(404);

    // Invalid Bearer token rejected with 401 via OptionalJwtAuthGuard
    await request(app.getHttpServer())
      .get('/api/v1/roadmaps')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);
  });

  it('2. GET /roadmaps/:slug computes exact NOT_STARTED / IN_PROGRESS / COMPLETED deck statuses and roadmap completionPercent', async () => {
    const adminId = await createAdminUser('prog');
    const learner = await createVerifiedUser('prog-user');
    const tag = randomUUID().slice(0, 8);

    const w1 = await createGlobalWord(`prog1-${tag}`, 'nghĩa một', 'first word');
    const w2 = await createGlobalWord(`prog2-${tag}`, 'nghĩa hai', 'second word');
    const w3 = await createGlobalWord(`prog3-${tag}`, 'nghĩa ba', 'third word');
    const w4 = await createGlobalWord(`prog4-${tag}`, 'nghĩa bốn', 'fourth word');

    const deck1Id = await createOfficialDeck(adminId, `Deck 1 Completed ${tag}`, [
      w1.senseId,
      w2.senseId,
    ]);
    const deck2Id = await createOfficialDeck(adminId, `Deck 2 InProgress ${tag}`, [
      w3.senseId,
      w4.senseId,
    ]);
    const deck3EmptyId = await createOfficialDeck(adminId, `Deck 3 Empty ${tag}`, []);

    const roadmap = await prisma.learningPath.create({
      data: {
        slug: `rm-progress-${tag}`,
        title: `Progress Roadmap ${tag}`,
        category: 'IELTS',
        level: 'B2',
        isPublished: true,
        publishedAt: new Date(),
        deckLinks: {
          create: [
            { deckId: deck2Id, position: 2 },
            { deckId: deck1Id, position: 1 },
            { deckId: deck3EmptyId, position: 3 },
          ],
        },
      },
      select: { id: true, slug: true },
    });
    createdPathIds.push(roadmap.id);

    // Guest sees ordered decks (1, 2, 3), progress = null, every deck NOT_STARTED
    const guestDetail = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}`)
      .expect(200);
    expect(guestDetail.body.progress).toBeNull();
    expect(guestDetail.body.deckCount).toBe(3);
    expect(guestDetail.body.wordCount).toBe(4);
    expect(guestDetail.body.decks.map((d: { id: string }) => d.id)).toEqual([
      deck1Id,
      deck2Id,
      deck3EmptyId,
    ]);
    expect(
      guestDetail.body.decks.every((d: { status: string }) => d.status === 'NOT_STARTED'),
    ).toBe(true);

    // Seed learner progress:
    // Deck 1: w1 = REVIEW, w2 = MASTERED -> COMPLETED (100%)
    // Deck 2: w3 = LEARNING, w4 = untouched NEW -> IN_PROGRESS (learnedCount=1, qualifiedCount=0)
    // Deck 3: empty (N=0) -> stays NOT_STARTED
    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: learner.id,
          senseId: w1.senseId,
          state: 'REVIEW',
          repetitionCount: 2,
          intervalDays: 6,
          reviewCount: 2,
        },
        {
          userId: learner.id,
          senseId: w2.senseId,
          state: 'MASTERED',
          repetitionCount: 5,
          intervalDays: 30,
          reviewCount: 5,
        },
        {
          userId: learner.id,
          senseId: w3.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          reviewCount: 1,
        },
      ],
    });

    const authDetail = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(200);

    expect(authDetail.body.progress).toEqual({
      completedDecks: 1,
      inProgressDecks: 1,
      totalDecks: 3,
      completionPercent: 33,
    });
    expect(authDetail.body.decks[0]).toMatchObject({
      id: deck1Id,
      position: 1,
      status: 'COMPLETED',
      learnedCount: 2,
      qualifiedCount: 2,
      masteredCount: 1,
      totalCount: 2,
      completionPercent: 100,
    });
    expect(authDetail.body.decks[1]).toMatchObject({
      id: deck2Id,
      position: 2,
      status: 'IN_PROGRESS',
      learnedCount: 1,
      qualifiedCount: 0,
      masteredCount: 0,
      totalCount: 2,
      completionPercent: 0,
    });
    expect(authDetail.body.decks[2]).toMatchObject({
      id: deck3EmptyId,
      position: 3,
      status: 'NOT_STARTED',
      learnedCount: 0,
      qualifiedCount: 0,
      masteredCount: 0,
      totalCount: 0,
      completionPercent: 0,
    });

    // GET /roadmaps list matches the exact same aggregate progress for the authenticated learner
    const authList = await request(app.getHttpServer())
      .get('/api/v1/roadmaps')
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .query({ search: tag })
      .expect(200);
    expect(authList.body.items[0].progress).toEqual({
      completedDecks: 1,
      inProgressDecks: 1,
      totalDecks: 3,
      completionPercent: 33,
    });
  });

  it('3. GET /roadmaps/:slug/decks/:deckId returns 5 study modes, navigation, filters/sorting without distorting deck progress, and keeps words intact after adding to personal deck', async () => {
    const adminId = await createAdminUser('deck-detail');
    const learner = await createVerifiedUser('deck-detail-user');
    const tag = randomUUID().slice(0, 8);

    const wZebra = await createGlobalWord(
      `zebra-${tag}`,
      'ngựa vằn châu Phi',
      'striped African animal',
    );
    const wApple = await createGlobalWord(`apple-${tag}`, 'quả táo tươi', 'sweet crisp fruit');
    const wMango = await createGlobalWord(`mango-${tag}`, 'quả xoài chín', 'tropical stone fruit');

    const deck1Id = await createOfficialDeck(adminId, `Unit 1 ${tag}`, [
      wZebra.senseId,
      wApple.senseId,
      wMango.senseId,
    ]);
    const deck2EmptyId = await createOfficialDeck(adminId, `Unit 2 Empty ${tag}`, []);

    const roadmap = await prisma.learningPath.create({
      data: {
        slug: `rm-deck-detail-${tag}`,
        title: `Deck Detail Roadmap ${tag}`,
        category: 'General',
        level: 'A2',
        isPublished: true,
        publishedAt: new Date(),
        deckLinks: {
          create: [
            { deckId: deck1Id, position: 1 },
            { deckId: deck2EmptyId, position: 2 },
          ],
        },
      },
      select: { id: true, slug: true },
    });
    createdPathIds.push(roadmap.id);

    // Guest detail: 5 study modes, nextDeck navigation, personal fields omitted
    const guestDeckRes = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .expect(200);
    expect(guestDeckRes.body.availableModes).toEqual([
      'FLASHCARD',
      'QUIZ',
      'LISTENING',
      'TYPING',
      'MATCHING',
    ]);
    expect(guestDeckRes.body.navigation).toEqual({
      previousDeck: null,
      nextDeck: {
        id: deck2EmptyId,
        position: 2,
        title: `Unit 2 Empty ${tag}`,
      },
    });
    expect(guestDeckRes.body.items).toHaveLength(3);
    expect(guestDeckRes.body.items[0].srsState).toBeUndefined();
    expect(guestDeckRes.body.items[0].isSaved).toBeUndefined();

    // Empty official deck returns empty availableModes
    const emptyDeckRes = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck2EmptyId}`)
      .expect(200);
    expect(emptyDeckRes.body.availableModes).toEqual([]);
    expect(emptyDeckRes.body.navigation.previousDeck?.id).toBe(deck1Id);
    expect(emptyDeckRes.body.navigation.nextDeck).toBeNull();

    // Guest uppercase slug normalizes cleanly; Guest srsState=MASTERED returns 0 filtered items while keeping totalCount=3
    const guestFiltered = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug.toUpperCase()}/decks/${deck1Id}`)
      .query({ srsState: 'MASTERED' })
      .expect(200);
    expect(guestFiltered.body.totalCount).toBe(3);
    expect(guestFiltered.body.filteredCount).toBe(0);
    expect(guestFiltered.body.items).toEqual([]);

    // Non-UUID deckId and unknown query parameter rejected with 400
    await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/not-a-uuid`)
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .query({ unknownFlag: '1' })
      .expect(400);

    // Learner saves wApple with personalNote and progresses wZebra=MASTERED, wApple=LEARNING, wMango=NEW (no row)
    await request(app.getHttpServer())
      .put(`/api/v1/vocabulary/saved/${wApple.senseId}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ personalNote: 'Ghi chú ôn táo' })
      .expect(200);

    await prisma.userWordProgress.createMany({
      data: [
        {
          userId: learner.id,
          senseId: wZebra.senseId,
          state: 'MASTERED',
          repetitionCount: 5,
          intervalDays: 30,
          reviewCount: 5,
        },
        {
          userId: learner.id,
          senseId: wApple.senseId,
          state: 'LEARNING',
          repetitionCount: 1,
          intervalDays: 1,
          reviewCount: 1,
        },
      ],
    });

    // Filter by srsState=MASTERED -> returns 1 item, yet overall deck status stays IN_PROGRESS (totalCount=3!)
    const masteredFilterRes = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .query({ srsState: 'MASTERED' })
      .expect(200);
    expect(masteredFilterRes.body.totalCount).toBe(3);
    expect(masteredFilterRes.body.status).toBe('IN_PROGRESS');
    expect(masteredFilterRes.body.learnedCount).toBe(2);
    expect(masteredFilterRes.body.qualifiedCount).toBe(1);
    expect(masteredFilterRes.body.filteredCount).toBe(1);
    expect(masteredFilterRes.body.items.map((i: { senseId: string }) => i.senseId)).toEqual([
      wZebra.senseId,
    ]);

    // Filter by srsState=NEW -> returns untouched wMango
    const newFilterRes = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .query({ srsState: 'NEW' })
      .expect(200);
    expect(newFilterRes.body.items.map((i: { senseId: string }) => i.senseId)).toEqual([
      wMango.senseId,
    ]);

    // Search + personalNote check
    const searchRes = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .query({ search: 'quả táo' })
      .expect(200);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0]).toMatchObject({
      senseId: wApple.senseId,
      isSaved: true,
      personalNote: 'Ghi chú ôn táo',
      srsState: 'LEARNING',
    });

    // Sort by term ASC -> apple, mango, zebra
    const sortByTerm = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .query({ sortBy: 'term', sortOrder: 'asc' })
      .expect(200);
    expect(sortByTerm.body.items.map((i: { senseId: string }) => i.senseId)).toEqual([
      wApple.senseId,
      wMango.senseId,
      wZebra.senseId,
    ]);

    // Sort by srsState DESC -> MASTERED (zebra), LEARNING (apple), NEW (mango)
    const sortBySrsDesc = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .query({ sortBy: 'srsState', sortOrder: 'desc' })
      .expect(200);
    expect(sortBySrsDesc.body.items.map((i: { senseId: string }) => i.senseId)).toEqual([
      wZebra.senseId,
      wApple.senseId,
      wMango.senseId,
    ]);

    // PRD 5.4: Adding a roadmap word to a personal deck MUST NOT remove it from the roadmap
    const personalDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ title: `My Study List ${tag}` })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${personalDeck.body.id}/items`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ senseIds: [wApple.senseId] })
      .expect(200);

    const roadmapAfterAdd = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${roadmap.slug}/decks/${deck1Id}`)
      .expect(200);
    expect(roadmapAfterAdd.body.totalCount).toBe(3);
    expect(
      roadmapAfterAdd.body.items.some((i: { senseId: string }) => i.senseId === wApple.senseId),
    ).toBe(true);
  });

  it('4. Cross-roadmap/non-official deck access returns 404 and archived GLOBAL senses are excluded cleanly', async () => {
    const adminId = await createAdminUser('sec');
    const learner = await createVerifiedUser('sec-user');
    const tag = randomUUID().slice(0, 8);

    const activeWord = await createGlobalWord(`secactive-${tag}`, 'từ đang dùng', 'active word');
    const archivedWord = await createGlobalWord(
      `secarchived-${tag}`,
      'từ sẽ lưu trữ',
      'archived word',
    );

    const deckInPathA = await createOfficialDeck(adminId, `Path A Deck ${tag}`, [
      activeWord.senseId,
      archivedWord.senseId,
    ]);
    const deckInPathB = await createOfficialDeck(adminId, `Path B Deck ${tag}`, [
      activeWord.senseId,
    ]);

    const pathA = await prisma.learningPath.create({
      data: {
        slug: `rm-sec-a-${tag}`,
        title: `Sec Path A ${tag}`,
        isPublished: true,
        publishedAt: new Date(),
        deckLinks: { create: [{ deckId: deckInPathA, position: 1 }] },
      },
      select: { id: true, slug: true },
    });
    const pathB = await prisma.learningPath.create({
      data: {
        slug: `rm-sec-b-${tag}`,
        title: `Sec Path B ${tag}`,
        isPublished: true,
        publishedAt: new Date(),
        deckLinks: { create: [{ deckId: deckInPathB, position: 1 }] },
      },
      select: { id: true, slug: true },
    });
    createdPathIds.push(pathA.id, pathB.id);

    const privateDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .send({ title: `Private Deck ${tag}` })
      .expect(201);

    // Accessing deckInPathB via pathA's slug -> 404
    await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${pathA.slug}/decks/${deckInPathB}`)
      .expect(404);

    // Accessing a user's PRIVATE deck via roadmap endpoint -> 404
    await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${pathA.slug}/decks/${privateDeck.body.id}`)
      .set('Authorization', `Bearer ${learner.accessToken}`)
      .expect(404);

    // Archiving archivedWord excludes it from wordCount / totalCount / items
    await prisma.vocabularySense.update({
      where: { id: archivedWord.senseId },
      data: { archivedAt: new Date() },
    });

    const pathADetail = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${pathA.slug}`)
      .expect(200);
    expect(pathADetail.body.wordCount).toBe(1);
    expect(pathADetail.body.decks[0].totalCount).toBe(1);

    const deckADetail = await request(app.getHttpServer())
      .get(`/api/v1/roadmaps/${pathA.slug}/decks/${deckInPathA}`)
      .expect(200);
    expect(deckADetail.body.totalCount).toBe(1);
    expect(deckADetail.body.items.map((i: { senseId: string }) => i.senseId)).toEqual([
      activeWord.senseId,
    ]);
    // With only 1 active word left, MATCHING is excluded from availableModes
    expect(deckADetail.body.availableModes).toEqual(['FLASHCARD', 'QUIZ', 'LISTENING', 'TYPING']);
  });
});
