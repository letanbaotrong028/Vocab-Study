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

describe('Vocabulary Module Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];
  const createdUserIds: string[] = [];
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
      await prisma.deck.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });
      await prisma.vocabularySense.deleteMany({
        where: { entry: { ownerUserId: { in: createdUserIds } } },
      });
      await prisma.vocabularyEntry.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });
      await prisma.userStats.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdGlobalEntryIds.length > 0) {
      await prisma.vocabularySense.deleteMany({
        where: { entryId: { in: createdGlobalEntryIds } },
      });
      await prisma.vocabularyEntry.deleteMany({ where: { id: { in: createdGlobalEntryIds } } });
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
    const email = `vocab-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const password = 'VocabUser123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `Vocab ${prefix}`, email, password })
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

  it('1. GET /vocabulary/lookup (Guest vs Authenticated, pg_trgm) & GET /vocabulary/entries/:entryId visibility', async () => {
    const userA = await createVerifiedUser('lookup-a');
    const userB = await createVerifiedUser('lookup-b');
    const uniqueStem = `xyloph${randomUUID().slice(0, 6)}`;

    // Seed 1 GLOBAL entry matching uniqueStem
    const globalEntry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term: `${uniqueStem}global`,
        normalizedTerm: `${uniqueStem}global`,
        language: 'en',
        visibility: 'GLOBAL',
        senses: {
          create: {
            senseOrder: 1,
            partOfSpeech: 'noun',
            meaningVi: 'từ toàn cục test',
          },
        },
      },
      include: { senses: true },
    });
    createdGlobalEntryIds.push(globalEntry.id);

    // User A creates 1 PRIVATE entry matching uniqueStem
    const privateCreateRes = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        term: `${uniqueStem}private`,
        ipa: '/test/',
        sense: {
          partOfSpeech: 'verb',
          meaningVi: 'từ riêng tư của User A',
          examples: [{ sentenceEn: 'Private example sentence.' }],
        },
        personalNote: 'Ghi chú riêng của A',
      })
      .expect(201);

    const privateEntryId = privateCreateRes.body.entry.id as string;

    // Guest lookup sees GLOBAL only (never leaks User A's PRIVATE word)
    const guestLookup = await request(app.getHttpServer())
      .get('/api/v1/vocabulary/lookup')
      .query({ q: uniqueStem })
      .expect(200);
    expect(guestLookup.body.items.map((i: { id: string }) => i.id)).toEqual([globalEntry.id]);

    // User A lookup sees BOTH GLOBAL and User A's PRIVATE word
    const userALookup = await request(app.getHttpServer())
      .get('/api/v1/vocabulary/lookup')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ q: uniqueStem })
      .expect(200);
    expect(userALookup.body.items.map((i: { id: string }) => i.id)).toEqual([
      globalEntry.id,
      privateEntryId,
    ]);

    // Invalid Bearer token on optional-auth endpoint returns 401
    await request(app.getHttpServer())
      .get('/api/v1/vocabulary/lookup')
      .set('Authorization', 'Bearer invalid-token')
      .query({ q: uniqueStem })
      .expect(401);

    // Entry detail visibility: GLOBAL public (200), User A PRIVATE visible to A (200), hidden from Guest/B (404)
    await request(app.getHttpServer())
      .get(`/api/v1/vocabulary/entries/${globalEntry.id}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/vocabulary/entries/${privateEntryId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/vocabulary/entries/${privateEntryId}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/vocabulary/entries/${privateEntryId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(404);
  });

  it('2. POST /vocabulary/entries reuses PRIVATE entry (including concurrently) and enforces deck ownership', async () => {
    const userA = await createVerifiedUser('create-a');
    const userB = await createVerifiedUser('create-b');

    const deckA = await prisma.deck.create({
      data: {
        ownerUserId: userA.id,
        kind: 'USER',
        title: 'User A Private Deck',
        visibility: 'PRIVATE',
      },
      select: { id: true },
    });
    const deckB = await prisma.deck.create({
      data: {
        ownerUserId: userB.id,
        kind: 'USER',
        title: 'User B Private Deck',
        visibility: 'PRIVATE',
      },
      select: { id: true },
    });

    // Reject missing both meaningVi and definitionEn -> 400
    await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ term: 'incomplete', sense: { partOfSpeech: 'noun' } })
      .expect(400);

    // Reject adding to User B's deck -> 403
    await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        term: 'forbidden-deck',
        sense: { meaningVi: 'không được phép' },
        deckId: deckB.id,
      })
      .expect(403);

    // Concurrent creates of the exact same term (different casing) serialize via advisory lock and reuse 1 entry
    const sharedTerm = `Resilience-${randomUUID().slice(0, 6)}`;
    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/vocabulary/entries')
        .set('Authorization', `Bearer ${userA.accessToken}`)
        .send({
          term: sharedTerm,
          sense: { partOfSpeech: 'noun', meaningVi: 'khả năng phục hồi' },
          deckId: deckA.id,
        }),
      request(app.getHttpServer())
        .post('/api/v1/vocabulary/entries')
        .set('Authorization', `Bearer ${userA.accessToken}`)
        .send({
          term: sharedTerm.toLowerCase(),
          sense: { partOfSpeech: 'noun', meaningVi: 'sự bền bỉ' },
        }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);
    expect(res1.body.entry.id).toBe(res2.body.entry.id);
    expect(res1.body.deckItemId).toBeTruthy();

    const sensesCount = await prisma.vocabularySense.count({
      where: { entryId: res1.body.entry.id },
    });
    expect(sensesCount).toBe(2);
  });

  it('3. Immutability (403 on PUBLIC snapshot & GLOBAL), PATCH sense increments contentVersion, and DELETE soft-archives without hard-delete', async () => {
    const userA = await createVerifiedUser('edit-a');
    const userB = await createVerifiedUser('edit-b');

    const sourceDeck = await prisma.deck.create({
      data: {
        ownerUserId: userA.id,
        kind: 'USER',
        title: 'Source Deck for Publish',
        visibility: 'PRIVATE',
      },
      select: { id: true },
    });

    const created = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        term: `immutable-${randomUUID().slice(0, 6)}`,
        ipa: '/old/',
        sense: {
          partOfSpeech: 'adjective',
          meaningVi: 'nghĩa ban đầu',
          examples: [{ sentenceEn: 'Original example.' }],
        },
        deckId: sourceDeck.id,
      })
      .expect(201);

    const privateEntryId = created.body.entry.id as string;
    const privateSenseId = created.body.createdSense.id as string;

    // Publish sourceDeck using real PostgreSQL v1.6 workflow to create an immutable PUBLIC snapshot!
    const pubRows = await prisma.$queryRaw<Array<{ vocabstudy_publish_deck_copy: string }>>`
      SELECT vocabstudy_publish_deck_copy(${sourceDeck.id}::uuid, ${userA.id}::uuid)
    `;
    const publicDeckId = pubRows[0].vocabstudy_publish_deck_copy;

    const publicDeckItem = await prisma.deckItem.findFirstOrThrow({
      where: { deckId: publicDeckId },
      select: { senseId: true, sense: { select: { entryId: true, meaningVi: true } } },
    });
    const publicEntryId = publicDeckItem.sense.entryId;
    const publicSenseId = publicDeckItem.senseId;

    // Mutating PUBLIC snapshot entry or sense MUST return 403 Forbidden (even for the owner!)
    await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/entries/${publicEntryId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ ipa: '/hacked/' })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/senses/${publicSenseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ meaningVi: 'cố sửa snapshot public' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/api/v1/vocabulary/senses/${publicSenseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(403);

    // User B cannot edit User A's PRIVATE entry or sense -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/entries/${privateEntryId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ ipa: '/stolen/' })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/senses/${privateSenseId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ meaningVi: 'cố sửa của người khác' })
      .expect(403);

    // User A edits own PRIVATE entry & sense -> succeeds, increments contentVersion, replaces examples
    const patchEntryRes = await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/entries/${privateEntryId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ ipa: '/new-ipa/' })
      .expect(200);
    expect(patchEntryRes.body.ipa).toBe('/new-ipa/');

    const patchSenseRes = await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/senses/${privateSenseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        meaningVi: 'nghĩa đã cập nhật',
        examples: [
          { sentenceEn: 'Updated example 1.', translationVi: 'Ví dụ cập nhật 1.' },
          { sentenceEn: 'Updated example 2.' },
        ],
      })
      .expect(200);
    expect(patchSenseRes.body.meaningVi).toBe('nghĩa đã cập nhật');
    expect(patchSenseRes.body.contentVersion).toBe(2);
    expect(patchSenseRes.body.examples).toHaveLength(2);

    // PUBLIC snapshot remains 100% untouched!
    const snapshotAfter = await prisma.vocabularySense.findUniqueOrThrow({
      where: { id: publicSenseId },
      select: { meaningVi: true, contentVersion: true },
    });
    expect(snapshotAfter.meaningVi).toBe('nghĩa ban đầu');
    expect(snapshotAfter.contentVersion).toBe(1);

    // Soft-archive PRIVATE sense -> 204, row preserved with archivedAt != null, detached from PRIVATE source deck
    await request(app.getHttpServer())
      .delete(`/api/v1/vocabulary/senses/${privateSenseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(204);

    const archivedSense = await prisma.vocabularySense.findUniqueOrThrow({
      where: { id: privateSenseId },
      select: { archivedAt: true },
    });
    expect(archivedSense.archivedAt).not.toBeNull();

    const remainingSourceItems = await prisma.deckItem.count({
      where: { deckId: sourceDeck.id, senseId: privateSenseId },
    });
    expect(remainingSourceItems).toBe(0);
  });

  it('4. GET /vocabulary filtering (scope, srsState, search) & PUT/DELETE /vocabulary/saved preserving SRS progress', async () => {
    const userA = await createVerifiedUser('saved-a');
    const userB = await createVerifiedUser('saved-b');

    const globalEntry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term: `serendipity-${randomUUID().slice(0, 6)}`,
        normalizedTerm: `serendipity-${randomUUID().slice(0, 6)}`,
        visibility: 'GLOBAL',
        senses: {
          create: {
            senseOrder: 1,
            partOfSpeech: 'noun',
            meaningVi: 'sự tình cờ may mắn',
          },
        },
      },
      include: { senses: true },
    });
    createdGlobalEntryIds.push(globalEntry.id);
    const globalSenseId = globalEntry.senses[0].id;

    // User A creates a PRIVATE sense
    const privateRes = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        term: `privsave-${randomUUID().slice(0, 6)}`,
        sense: { partOfSpeech: 'verb', meaningVi: 'lưu riêng tư' },
      })
      .expect(201);
    const privateSenseId = privateRes.body.createdSense.id as string;

    // User B cannot save User A's PRIVATE sense -> 404
    await request(app.getHttpServer())
      .put(`/api/v1/vocabulary/saved/${privateSenseId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ personalNote: 'trying to peek' })
      .expect(404);

    // User A saves GLOBAL sense with personalNote
    const saveRes = await request(app.getHttpServer())
      .put(`/api/v1/vocabulary/saved/${globalSenseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ personalNote: 'Từ rất đẹp trong IELTS' })
      .expect(200);
    expect(saveRes.body.personalNote).toBe('Từ rất đẹp trong IELTS');

    // Add REVIEW SRS progress for globalSenseId; leave privateSenseId as implicit NEW (no progress row)
    await prisma.userWordProgress.create({
      data: {
        userId: userA.id,
        senseId: globalSenseId,
        state: 'REVIEW',
        reviewCount: 3,
      },
    });

    // Filter saved by srsState=REVIEW -> returns globalSenseId only
    const reviewList = await request(app.getHttpServer())
      .get('/api/v1/vocabulary')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ scope: 'saved', srsState: 'REVIEW' })
      .expect(200);
    expect(reviewList.body.items).toHaveLength(1);
    expect(reviewList.body.items[0].senseId).toBe(globalSenseId);
    expect(reviewList.body.items[0].personalNote).toBe('Từ rất đẹp trong IELTS');

    // Filter saved by srsState=NEW -> returns privateSenseId (even with no UserWordProgress row!)
    const newList = await request(app.getHttpServer())
      .get('/api/v1/vocabulary')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ scope: 'saved', srsState: 'NEW' })
      .expect(200);
    expect(newList.body.items).toHaveLength(1);
    expect(newList.body.items[0].senseId).toBe(privateSenseId);

    // Unsave globalSenseId -> 204, removed from saved, BUT UserWordProgress stays 100% intact!
    await request(app.getHttpServer())
      .delete(`/api/v1/vocabulary/saved/${globalSenseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(204);

    const progressStillExists = await prisma.userWordProgress.findUnique({
      where: { userId_senseId: { userId: userA.id, senseId: globalSenseId } },
      select: { state: true, reviewCount: true },
    });
    expect(progressStillExists).toEqual({ state: 'REVIEW', reviewCount: 3 });
  });

  it('5. POST /vocabulary/import-csv & GET /vocabulary/export-csv (BOM, row errors, duplicates, deck attach, formula safety)', async () => {
    const userA = await createVerifiedUser('csv-a');
    const userB = await createVerifiedUser('csv-b');

    const deckA = await prisma.deck.create({
      data: {
        ownerUserId: userA.id,
        kind: 'USER',
        title: 'CSV Target Deck',
        visibility: 'PRIVATE',
      },
      select: { id: true },
    });

    const csvPayload =
      '\uFEFFterm,ipa,partOfSpeech,meaningVi,definitionEn,exampleEn,exampleVi,personalNote\r\n' +
      'ubiquitous,/juːˈbɪk.wɪ.təs/,adjective,phổ biến khắp nơi,present everywhere,"Smartphones are ubiquitous.","Điện thoại thông minh ở khắp nơi.","=1+1"\r\n' +
      'ubiquitous,/juːˈbɪk.wɪ.təs/,adjective,phổ biến khắp nơi,present everywhere,,,\r\n' + // duplicate in file
      'missingmeaning,,noun,,,,,\r\n' + // invalid: no meaningVi or definitionEn
      'pragmatic,/præɡˈmæt.ɪk/,adjective,thực tế,dealing with things sensibly,"A pragmatic approach.","Cách tiếp cận thực tế.","Note 2"\r\n';

    const importRes = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/import-csv')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .field('deckId', deckA.id)
      .attach('file', Buffer.from(csvPayload, 'utf8'), {
        filename: 'vocab.csv',
        contentType: 'text/csv',
      })
      .expect(200);

    expect(importRes.body.importedCount).toBe(2);
    expect(importRes.body.skippedDuplicatesCount).toBe(1);
    expect(importRes.body.failedCount).toBe(1);
    expect(importRes.body.errors).toHaveLength(1);
    expect(importRes.body.errors[0].rowNumber).toBe(4);

    // Repeating exact same CSV skips the 2 already-imported rows as duplicates
    const repeatImport = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/import-csv')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .attach('file', Buffer.from(csvPayload, 'utf8'), {
        filename: 'vocab.csv',
        contentType: 'text/csv',
      })
      .expect(200);
    expect(repeatImport.body.importedCount).toBe(0);
    expect(repeatImport.body.skippedDuplicatesCount).toBe(3);
    expect(repeatImport.body.failedCount).toBe(1);

    // Reject CSV with > 1000 rows (400)
    const oversizeRowsCsv = [
      'term,meaningVi',
      ...Array.from({ length: 1001 }, (_, i) => `term${i},nghia ${i}`),
    ].join('\n');
    await request(app.getHttpServer())
      .post('/api/v1/vocabulary/import-csv')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .attach('file', Buffer.from(oversizeRowsCsv, 'utf8'), 'too-many.csv')
      .expect(400);

    // Export CSV for deckA: UTF-8 BOM, contains both words, neutralizes `=1+1` -> `'=1+1`
    const exportRes = await request(app.getHttpServer())
      .get('/api/v1/vocabulary/export-csv')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ deckId: deckA.id })
      .expect(200);

    expect(exportRes.headers['content-type']).toContain('text/csv');
    expect(exportRes.headers['x-content-type-options']).toBe('nosniff');
    expect(exportRes.text.startsWith('\uFEFFterm,ipa,partOfSpeech')).toBe(true);
    expect(exportRes.text).toContain('ubiquitous');
    expect(exportRes.text).toContain('pragmatic');
    expect(exportRes.text).toContain("'=1+1");

    // User B cannot export User A's PRIVATE deck -> 404
    await request(app.getHttpServer())
      .get('/api/v1/vocabulary/export-csv')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .query({ deckId: deckA.id })
      .expect(404);
  });

  it('6. Republish hides deprecated PUBLIC snapshot senses from detail/saved/save/export while preserving DB history (P1)', async () => {
    const userA = await createVerifiedUser('repub-a');
    const userB = await createVerifiedUser('repub-b');

    const sourceDeck = await prisma.deck.create({
      data: {
        ownerUserId: userA.id,
        kind: 'USER',
        title: 'Republish Visibility Deck',
        visibility: 'PRIVATE',
      },
      select: { id: true },
    });

    const created = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        term: `repubterm-${randomUUID().slice(0, 6)}`,
        sense: {
          partOfSpeech: 'noun',
          meaningVi: 'nghĩa phiên bản 1',
          examples: [{ sentenceEn: 'Version 1 example.' }],
        },
        deckId: sourceDeck.id,
      })
      .expect(201);
    const privateSenseId = created.body.createdSense.id as string;

    // Publish v1 snapshot
    const pubV1 = await prisma.$queryRaw<Array<{ vocabstudy_publish_deck_copy: string }>>`
      SELECT vocabstudy_publish_deck_copy(${sourceDeck.id}::uuid, ${userA.id}::uuid)
    `;
    const publicDeckV1Id = pubV1[0].vocabstudy_publish_deck_copy;

    const v1Item = await prisma.deckItem.findFirstOrThrow({
      where: { deckId: publicDeckV1Id },
      select: { senseId: true, sense: { select: { entryId: true } } },
    });
    const publicEntryId = v1Item.sense.entryId;
    const v1SenseId = v1Item.senseId;

    // User B saves v1 PUBLIC sense while v1 is active
    await request(app.getHttpServer())
      .put(`/api/v1/vocabulary/saved/${v1SenseId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ personalNote: 'Lưu từ bản v1' })
      .expect(200);

    // User A edits PRIVATE sense & republishes v2
    await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/senses/${privateSenseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        meaningVi: 'nghĩa phiên bản 2 mới nhất',
        examples: [{ sentenceEn: 'Version 2 updated example.' }],
      })
      .expect(200);

    const repubV2 = await prisma.$queryRaw<Array<{ vocabstudy_republish_deck_copy: string }>>`
      SELECT vocabstudy_republish_deck_copy(${sourceDeck.id}::uuid, ${userA.id}::uuid, ${`repub-${randomUUID().slice(0, 8)}`})
    `;
    const publicDeckV2Id = repubV2[0].vocabstudy_republish_deck_copy;

    const v2Item = await prisma.deckItem.findFirstOrThrow({
      where: { deckId: publicDeckV2Id },
      select: { senseId: true },
    });
    const v2SenseId = v2Item.senseId;
    expect(v2SenseId).not.toBe(v1SenseId);

    // 1) Guest reads PUBLIC entry detail -> ONLY sees active v2 sense (never deprecated v1 sense!)
    const guestDetail = await request(app.getHttpServer())
      .get(`/api/v1/vocabulary/entries/${publicEntryId}`)
      .expect(200);
    expect(guestDetail.body.senses).toHaveLength(1);
    expect(guestDetail.body.senses[0].id).toBe(v2SenseId);
    expect(guestDetail.body.senses[0].meaningVi).toBe('nghĩa phiên bản 2 mới nhất');
    expect(guestDetail.body.senses[0].examples[0].sentenceEn).toBe('Version 2 updated example.');

    // 2) Old v1 sense STILL exists intact in PostgreSQL for historical references
    const oldSenseRow = await prisma.vocabularySense.findUnique({
      where: { id: v1SenseId },
      select: { id: true, meaningVi: true, archivedAt: true },
    });
    expect(oldSenseRow).toEqual({
      id: v1SenseId,
      meaningVi: 'nghĩa phiên bản 1',
      archivedAt: null,
    });

    // 3) Deprecated v1 sense no longer appears in User B's scope=saved or CSV export, and cannot be saved again
    const userBSaved = await request(app.getHttpServer())
      .get('/api/v1/vocabulary')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .query({ scope: 'saved' })
      .expect(200);
    expect(userBSaved.body.items.map((i: { senseId: string }) => i.senseId)).not.toContain(
      v1SenseId,
    );

    await request(app.getHttpServer())
      .put(`/api/v1/vocabulary/saved/${v1SenseId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ personalNote: 'cố lưu bản cũ' })
      .expect(404);

    const userBExport = await request(app.getHttpServer())
      .get('/api/v1/vocabulary/export-csv')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(200);
    expect(userBExport.text).not.toContain('nghĩa phiên bản 1');

    // 4) If v2 snapshot is also hidden/archived (no active PUBLIC deck left), PUBLIC entry returns 404
    await prisma.deck.update({
      where: { id: publicDeckV2Id },
      data: { moderationStatus: 'HIDDEN' },
    });
    await request(app.getHttpServer())
      .get(`/api/v1/vocabulary/entries/${publicEntryId}`)
      .expect(404);
  });

  it('7. GET /vocabulary/lookup ranks exact match first even when > 30 substring matches precede it alphabetically (P2)', async () => {
    const stem = `zrank${randomUUID().slice(0, 6)}`;

    // Seed 35 GLOBAL entries that sort alphabetically BEFORE `stem` (`aa01<stem>` .. `aa35<stem>`)
    // PLUS 1 exact match `stem` (which starts with `z` so it comes AFTER all 35 alphabetically!)
    const distractorIds: string[] = [];
    for (let i = 1; i <= 35; i += 1) {
      const padded = String(i).padStart(2, '0');
      const term = `aa${padded}${stem}`;
      const entry = await prisma.vocabularyEntry.create({
        data: {
          ownerUserId: null,
          term,
          normalizedTerm: term,
          language: 'en',
          visibility: 'GLOBAL',
          senses: { create: { senseOrder: 1, meaningVi: `distractor ${i}` } },
        },
        select: { id: true },
      });
      distractorIds.push(entry.id);
    }

    const exactEntry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term: stem,
        normalizedTerm: stem,
        language: 'en',
        visibility: 'GLOBAL',
        senses: { create: { senseOrder: 1, meaningVi: 'khớp chính xác' } },
      },
      select: { id: true },
    });
    createdGlobalEntryIds.push(...distractorIds, exactEntry.id);

    const lookupRes = await request(app.getHttpServer())
      .get('/api/v1/vocabulary/lookup')
      .query({ q: stem, limit: 10 })
      .expect(200);

    expect(lookupRes.body.items).toHaveLength(10);
    expect(lookupRes.body.items[0].id).toBe(exactEntry.id);
    expect(lookupRes.body.items[0].term).toBe(stem);
  });
});
