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
import { AuthMailService, type SendOtpEmailParams } from '../src/modules/auth/auth-mail.service';
import { PrismaService } from '../src/prisma/prisma.service';

// Minimal valid 1x1 PNG binary (starts with 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

describe('Decks & Folders Module Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];
  const createdUserIds: string[] = [];
  const createdGlobalEntryIds: string[] = [];
  let testMediaDir: string;
  let previousMediaLocalDir: string | undefined;

  beforeAll(async () => {
    testMediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vocabstudy-decks-media-'));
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
      await prisma.contentReport.deleteMany({
        where: {
          OR: [
            { reporterId: { in: createdUserIds } },
            { deck: { ownerUserId: { in: createdUserIds } } },
          ],
        },
      });
      await prisma.deckBookmark.deleteMany({
        where: {
          OR: [
            { userId: { in: createdUserIds } },
            { deck: { ownerUserId: { in: createdUserIds } } },
          ],
        },
      });
      await prisma.idempotencyRecord.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.userWordProgress.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.userVocabulary.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.deckItem.deleteMany({
        where: { deck: { ownerUserId: { in: createdUserIds } } },
      });
      // Delete publication snapshots first so deleting source decks never triggers ON DELETE SET NULL on snapshot original_deck_id
      await prisma.deck.deleteMany({
        where: { ownerUserId: { in: createdUserIds }, isPublicationSnapshot: true },
      });
      await prisma.deck.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });

      // Delete folders deepest-first to respect ON DELETE RESTRICT parent FK
      for (let i = 0; i < 6; i += 1) {
        const leafFolders = await prisma.deckFolder.findMany({
          where: {
            ownerUserId: { in: createdUserIds },
            children: { none: {} },
          },
          select: { id: true },
        });
        if (leafFolders.length === 0) {
          break;
        }
        await prisma.deckFolder.deleteMany({
          where: { id: { in: leafFolders.map((f) => f.id) } },
        });
      }

      // Clear self-referential origin_sense_id before deleting senses (ON DELETE NO ACTION)
      await prisma.vocabularySense.updateMany({
        where: {
          entry: { ownerUserId: { in: createdUserIds } },
          originSenseId: { not: null },
        },
        data: { originSenseId: null },
      });
      await prisma.vocabularySense.deleteMany({
        where: { entry: { ownerUserId: { in: createdUserIds } } },
      });
      await prisma.vocabularyEntry.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });
      await prisma.mediaAsset.deleteMany({ where: { ownerUserId: { in: createdUserIds } } });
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

    if (previousMediaLocalDir === undefined) {
      delete process.env.MEDIA_LOCAL_DIR;
    } else {
      process.env.MEDIA_LOCAL_DIR = previousMediaLocalDir;
    }
    await fs.rm(testMediaDir, { recursive: true, force: true });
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
    const email = `decks-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const password = 'DeckUser123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `Deck ${prefix}`, email, password })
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

  async function createGlobalSense(termPrefix: string, meaningVi: string) {
    const term = `${termPrefix}-${randomUUID().slice(0, 6)}`;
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
            examples: {
              create: {
                position: 1,
                sentenceEn: `Example using ${term}.`,
                translationVi: `Ví dụ với ${term}.`,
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
      term,
    };
  }

  async function createPrivateSense(
    accessToken: string,
    term: string,
    meaningVi: string,
    exampleEn: string,
  ) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        term,
        ipa: '/test/',
        sense: {
          partOfSpeech: 'adjective',
          meaningVi,
          examples: [{ sentenceEn: exampleEn }],
        },
      })
      .expect(201);

    return {
      entryId: res.body.entry.id as string,
      senseId: res.body.createdSense.id as string,
    };
  }

  async function uploadConfirmedDeckCover(accessToken: string): Promise<string> {
    const presign = await request(app.getHttpServer())
      .post('/api/v1/media/presign')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        purpose: 'DECK_COVER',
        contentType: 'image/png',
        sizeBytes: VALID_PNG_BYTES.length,
      })
      .expect(201);

    const uploadUrl = new URL(presign.body.uploadUrl as string);
    await request(app.getHttpServer())
      .put(`${uploadUrl.pathname}${uploadUrl.search}`)
      .set('Content-Type', 'image/png')
      .send(VALID_PNG_BYTES)
      .expect(200);

    const confirm = await request(app.getHttpServer())
      .post('/api/v1/media/confirm')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ mediaId: presign.body.mediaId })
      .expect(200);

    return confirm.body.url as string;
  }

  it('1. DeckFolders CRUD, 5-level limit (422), cycle rejection (422), and safe deletion preserving decks', async () => {
    const userA = await createVerifiedUser('folders-a');
    const userB = await createVerifiedUser('folders-b');

    // Create 5 nested levels: L1 -> L2 -> L3 -> L4 -> L5
    const levelIds: string[] = [];
    for (let depth = 1; depth <= 5; depth += 1) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/deck-folders')
        .set('Authorization', `Bearer ${userA.accessToken}`)
        .send({
          name: `Level ${depth}`,
          parentId: depth === 1 ? null : levelIds[depth - 2],
        })
        .expect(201);

      expect(res.body.depth).toBe(depth);
      levelIds.push(res.body.id as string);
    }

    // Level 6 exceeds 5-level max -> 422
    await request(app.getHttpServer())
      .post('/api/v1/deck-folders')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Level 6 Illegal', parentId: levelIds[4] })
      .expect(422);

    // Cycle detection: move L1 under L3 -> 422
    await request(app.getHttpServer())
      .patch(`/api/v1/deck-folders/${levelIds[0]}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ parentId: levelIds[2] })
      .expect(422);

    // Subtree height overflow: create A -> B (height 2), try moving A under L4 (4 + 2 = 6 > 5) -> 422
    const subA = await request(app.getHttpServer())
      .post('/api/v1/deck-folders')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Subtree Root' })
      .expect(201);
    const subB = await request(app.getHttpServer())
      .post('/api/v1/deck-folders')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Subtree Child', parentId: subA.body.id })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/deck-folders/${subA.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ parentId: levelIds[3] })
      .expect(422);

    // Create a deck inside subB, then verify GET /deck-folders tree includes deckCount
    const deckRes = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Deck Inside Leaf Folder', folderId: subB.body.id })
      .expect(201);

    const treeRes = await request(app.getHttpServer())
      .get('/api/v1/deck-folders')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    const subANode = treeRes.body.items.find((node: { id: string }) => node.id === subA.body.id);
    expect(subANode).toBeDefined();
    expect(subANode.depth).toBe(1);
    expect(subANode.children).toHaveLength(1);
    expect(subANode.children[0].id).toBe(subB.body.id);
    expect(subANode.children[0].depth).toBe(2);
    expect(subANode.children[0].deckCount).toBe(1);

    // Deleting subA while it still has child subB -> 422
    await request(app.getHttpServer())
      .delete(`/api/v1/deck-folders/${subA.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(422);

    // User B cannot update or delete User A's folder -> 404
    await request(app.getHttpServer())
      .patch(`/api/v1/deck-folders/${subB.body.id}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ name: 'Hijacked' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/deck-folders/${subB.body.id}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(404);

    // Deleting leaf folder subB -> 204, and deck survives with folderId = null
    await request(app.getHttpServer())
      .delete(`/api/v1/deck-folders/${subB.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(204);

    const deckAfterFolderDelete = await prisma.deck.findUnique({
      where: { id: deckRes.body.id },
      select: { id: true, folderId: true, archivedAt: true },
    });
    expect(deckAfterFolderDelete?.folderId).toBeNull();
    expect(deckAfterFolderDelete?.archivedAt).toBeNull();
  });

  it('2. Personal Deck CRUD, DECK_COVER ownership enforcement, GET /decks/mine progress & filters', async () => {
    const userA = await createVerifiedUser('crud-a');
    const userB = await createVerifiedUser('crud-b');

    const coverUrlA = await uploadConfirmedDeckCover(userA.accessToken);
    const folderA = await request(app.getHttpServer())
      .post('/api/v1/deck-folders')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'TOEIC Folder' })
      .expect(201);

    // User B cannot use User A's confirmed DECK_COVER -> 422
    await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ title: 'Stole Cover', coverUrl: coverUrlA })
      .expect(422);

    // SVG URL rejected -> 422
    await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Bad SVG', coverUrl: 'https://cdn.example.com/evil.svg' })
      .expect(422);

    // Create deck with valid cover and folder
    const deckInFolder = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        title: 'TOEIC Part 5',
        description: 'Grammar and vocabulary',
        coverUrl: coverUrlA,
        folderId: folderA.body.id,
      })
      .expect(201);
    expect(deckInFolder.body.coverUrl).toBe(coverUrlA);
    expect(deckInFolder.body.folder.id).toBe(folderA.body.id);

    const rootDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Root Unfoldered Deck' })
      .expect(201);

    // Add 2 senses to deckInFolder and seed SRS progress for 1 MASTERED word
    const g1 = await createGlobalSense('deck-prog-1', 'nghĩa một');
    const g2 = await createGlobalSense('deck-prog-2', 'nghĩa hai');
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckInFolder.body.id}/items`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ senseIds: [g1.senseId, g2.senseId] })
      .expect(200);

    await prisma.userWordProgress.create({
      data: {
        userId: userA.id,
        senseId: g1.senseId,
        state: 'MASTERED',
        repetitionCount: 5,
        intervalDays: 30,
        reviewCount: 5,
      },
    });

    // GET /decks/mine?folderId=<id> returns deckInFolder with 50% progress
    const folderList = await request(app.getHttpServer())
      .get('/api/v1/decks/mine')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ folderId: folderA.body.id })
      .expect(200);
    expect(folderList.body.items).toHaveLength(1);
    expect(folderList.body.items[0].id).toBe(deckInFolder.body.id);
    expect(folderList.body.items[0].itemCount).toBe(2);
    expect(folderList.body.items[0].learnedCount).toBe(1);
    expect(folderList.body.items[0].masteredCount).toBe(1);
    expect(folderList.body.items[0].progressPercent).toBe(50);

    // GET /decks/mine?folderId=root returns only rootDeck
    const rootList = await request(app.getHttpServer())
      .get('/api/v1/decks/mine')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .query({ folderId: 'root' })
      .expect(200);
    expect(rootList.body.items.map((d: { id: string }) => d.id)).toEqual([rootDeck.body.id]);

    // PATCH deck clears coverUrl and updates title; empty PATCH rejected 400
    await request(app.getHttpServer())
      .patch(`/api/v1/decks/${deckInFolder.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({})
      .expect(400);

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/decks/${deckInFolder.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'TOEIC Part 5 Updated', coverUrl: null })
      .expect(200);
    expect(updated.body.title).toBe('TOEIC Part 5 Updated');
    expect(updated.body.coverUrl).toBeNull();

    // DELETE deck soft-archives it (204)
    await request(app.getHttpServer())
      .delete(`/api/v1/decks/${rootDeck.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(204);

    await request(app.getHttpServer())
      .get(`/api/v1/decks/${rootDeck.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(404);

    const archivedRow = await prisma.deck.findUnique({
      where: { id: rootDeck.body.id },
      select: { archivedAt: true },
    });
    expect(archivedRow?.archivedAt).not.toBeNull();
  });

  it('3. Deck items (GLOBAL shared, foreign PUBLIC deep-copied), reorder, remove, and snapshot immutability (403)', async () => {
    const userA = await createVerifiedUser('items-a');
    const userB = await createVerifiedUser('items-b');

    const globalWord = await createGlobalSense('shared-global', 'từ dùng chung toàn cục');
    const privWord1 = await createPrivateSense(
      userA.accessToken,
      `customalpha-${randomUUID().slice(0, 6)}`,
      'nghĩa cá nhân 1',
      'Alpha example sentence.',
    );
    const privWord2 = await createPrivateSense(
      userA.accessToken,
      `custombeta-${randomUUID().slice(0, 6)}`,
      'nghĩa cá nhân 2',
      'Beta example sentence.',
    );

    const deckA = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'User A Source Deck' })
      .expect(201);

    // Add GLOBAL + 2 PRIVATE + 1 duplicate in same call
    const addRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/items`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        senseIds: [globalWord.senseId, privWord1.senseId, privWord2.senseId, privWord1.senseId],
      })
      .expect(200);
    expect(addRes.body.addedCount).toBe(3);
    expect(addRes.body.skippedDuplicatesCount).toBe(1);
    expect(addRes.body.items).toHaveLength(3);

    const [item1, item2, item3] = addRes.body.items as Array<{
      itemId: string;
      senseId: string;
      position: number;
    }>;
    expect(item1.senseId).toBe(globalWord.senseId);

    // Reorder items in reverse order: [item3, item1, item2]
    await request(app.getHttpServer())
      .patch(`/api/v1/decks/${deckA.body.id}/items/reorder`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ orderedItemIds: [item3.itemId, item1.itemId, item2.itemId] })
      .expect(200);

    // Incomplete reorder list -> 400
    await request(app.getHttpServer())
      .patch(`/api/v1/decks/${deckA.body.id}/items/reorder`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ orderedItemIds: [item3.itemId, item1.itemId] })
      .expect(400);

    const detailAfterReorder = await request(app.getHttpServer())
      .get(`/api/v1/decks/${deckA.body.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(detailAfterReorder.body.items.map((i: { itemId: string }) => i.itemId)).toEqual([
      item3.itemId,
      item1.itemId,
      item2.itemId,
    ]);
    expect(detailAfterReorder.body.items.map((i: { position: number }) => i.position)).toEqual([
      1, 2, 3,
    ]);

    // Remove item2 from deckA -> 204
    await request(app.getHttpServer())
      .delete(`/api/v1/decks/${deckA.body.id}/items/${item2.itemId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(204);

    // Publish deckA to get a PUBLIC snapshot
    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/publish`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(201);
    const publicDeckId = pubRes.body.publicDeckId as string;

    const publicDetail = await request(app.getHttpServer())
      .get(`/api/v1/decks/${publicDeckId}`)
      .expect(200);
    expect(publicDetail.body.canEdit).toBe(false);
    expect(publicDetail.body.items).toHaveLength(2);

    const publicItemForPrivWord = publicDetail.body.items.find(
      (i: { senseId: string }) => i.senseId !== globalWord.senseId,
    );
    expect(publicItemForPrivWord).toBeDefined();
    expect(publicItemForPrivWord.senseId).not.toBe(privWord2.senseId);

    // Direct mutations on PUBLIC snapshot MUST return 403 Forbidden (even for owner!)
    await request(app.getHttpServer())
      .patch(`/api/v1/decks/${publicDeckId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Mutate Public' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${publicDeckId}/items`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ senseIds: [globalWord.senseId] })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/decks/${publicDeckId}/items/reorder`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        orderedItemIds: publicDetail.body.items.map((i: { itemId: string }) => i.itemId),
      })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/decks/${publicDeckId}/items/${publicDetail.body.items[0].itemId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(403);

    // User B adds GLOBAL sense + User A's PUBLIC sense into User B's PRIVATE deck
    const deckB = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ title: 'User B Deck' })
      .expect(201);

    const importRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckB.body.id}/items`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ senseIds: [globalWord.senseId, publicItemForPrivWord.senseId] })
      .expect(200);
    expect(importRes.body.addedCount).toBe(2);

    const copiedRef = importRes.body.items.find(
      (i: { senseId: string }) => i.senseId !== globalWord.senseId,
    );
    expect(copiedRef).toBeDefined();
    // Foreign PUBLIC sense was deep-copied into User B's own independent PRIVATE sense
    expect(copiedRef.senseId).not.toBe(publicItemForPrivWord.senseId);
    const copiedSenseRow = await prisma.vocabularySense.findUnique({
      where: { id: copiedRef.senseId },
      include: { entry: true },
    });
    expect(copiedSenseRow?.originSenseId).toBe(publicItemForPrivWord.senseId);
    expect(copiedSenseRow?.entry.ownerUserId).toBe(userB.id);
    expect(copiedSenseRow?.entry.visibility).toBe('PRIVATE');

    // Re-adding the same foreign PUBLIC sense is idempotent (skippedDuplicatesCount = 1)
    const repeatImport = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckB.body.id}/items`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ senseIds: [publicItemForPrivWord.senseId] })
      .expect(200);
    expect(repeatImport.body.addedCount).toBe(0);
    expect(repeatImport.body.skippedDuplicatesCount).toBe(1);
  });

  it('4. Publish concurrency safety, PRIVATE edit -> Republish Idempotency-Key + 409 conflict, and DEPRECATED v1 banner', async () => {
    const userA = await createVerifiedUser('repub-a');
    const userB = await createVerifiedUser('repub-b');

    const emptyDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Empty Deck' })
      .expect(201);

    // Publishing empty deck -> 422
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${emptyDeck.body.id}/publish`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(422);

    const word = await createPrivateSense(
      userA.accessToken,
      `repubterm-${randomUUID().slice(0, 6)}`,
      'nghĩa phiên bản 1',
      'Original example v1.',
    );

    const deck1 = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Republish Source Deck 1' })
      .expect(201);
    const deck2 = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ title: 'Republish Source Deck 2' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deck1.body.id}/items`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ senseIds: [word.senseId] })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deck2.body.id}/items`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ senseIds: [word.senseId] })
      .expect(200);

    // Concurrent double-click publish -> one 201, one 200, exact same publicDeckId (v1)
    const [pub1, pub2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/decks/${deck1.body.id}/publish`)
        .set('Authorization', `Bearer ${userA.accessToken}`),
      request(app.getHttpServer())
        .post(`/api/v1/decks/${deck1.body.id}/publish`)
        .set('Authorization', `Bearer ${userA.accessToken}`),
    ]);
    expect([pub1.status, pub2.status].sort()).toEqual([200, 201]);
    expect(pub1.body.publicDeckId).toBe(pub2.body.publicDeckId);
    const v1PublicDeckId = pub1.body.publicDeckId as string;

    const v1DetailBefore = await request(app.getHttpServer())
      .get(`/api/v1/decks/${v1PublicDeckId}`)
      .expect(200);
    const v1PublicSenseId = v1DetailBefore.body.items[0].senseId as string;
    expect(v1DetailBefore.body.items[0].meaningVi).toBe('nghĩa phiên bản 1');

    // Edit source PRIVATE sense meaning & example
    await request(app.getHttpServer())
      .patch(`/api/v1/vocabulary/senses/${word.senseId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        meaningVi: 'nghĩa phiên bản 2 đã sửa',
        examples: [{ sentenceEn: 'Updated example v2.' }],
      })
      .expect(200);

    // Missing Idempotency-Key on republish -> 400
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deck1.body.id}/republish`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(400);

    // Republish with Idempotency-Key -> 201, creates v2 with updated content
    const repubKey = `repub-${randomUUID().slice(0, 8)}`;
    const repubRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deck1.body.id}/republish`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', repubKey)
      .expect(201);

    const v2PublicDeckId = repubRes.body.publicDeckId as string;
    expect(v2PublicDeckId).not.toBe(v1PublicDeckId);
    expect(repubRes.body.requestKey).toBe(repubKey);

    // Retry same key on same deck -> 200 with identical v2PublicDeckId
    const repubReplay = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deck1.body.id}/republish`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', repubKey)
      .expect(200);
    expect(repubReplay.body.publicDeckId).toBe(v2PublicDeckId);

    // Reusing SAME key on DIFFERENT deck -> 409 Conflict (requestHash mismatch!)
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deck2.body.id}/republish`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('Idempotency-Key', repubKey)
      .expect(409);

    // Opening archived v1 returns DEPRECATED + latestPublicDeckId = v2 (NO items leaked!)
    const v1Deprecated = await request(app.getHttpServer())
      .get(`/api/v1/decks/${v1PublicDeckId}`)
      .expect(200);
    expect(v1Deprecated.body).toEqual({
      status: 'DEPRECATED',
      deckId: v1PublicDeckId,
      message: 'Bản đã ngừng xuất bản',
      latestPublicDeckId: v2PublicDeckId,
    });

    // Opening v2 shows updated meaning & example
    const v2Detail = await request(app.getHttpServer())
      .get(`/api/v1/decks/${v2PublicDeckId}`)
      .expect(200);
    expect(v2Detail.body.status).toBe('ACTIVE');
    expect(v2Detail.body.items[0].meaningVi).toBe('nghĩa phiên bản 2 đã sửa');
    expect(v2Detail.body.items[0].examples[0].sentenceEn).toBe('Updated example v2.');

    // Historical v1 sense remains preserved intact in DB (not overwritten)
    const v1SenseRow = await prisma.vocabularySense.findUnique({
      where: { id: v1PublicSenseId },
      select: { meaningVi: true },
    });
    expect(v1SenseRow?.meaningVi).toBe('nghĩa phiên bản 1');

    // User B cannot import archived v1 sense into personal deck -> 404
    const deckB = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ title: 'User B Guard Deck' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckB.body.id}/items`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ senseIds: [v1PublicSenseId] })
      .expect(404);
  });

  it('5. Clone deck in 1 transaction: deep-copy, cover isolation, Idempotency-Key replay (200), and payload change -> 409 Conflict', async () => {
    const author = await createVerifiedUser('clone-author');
    const cloner = await createVerifiedUser('clone-user');

    const authorCover = await uploadConfirmedDeckCover(author.accessToken);
    const globalWord = await createGlobalSense('clone-global', 'từ toàn cục clone');
    const privWord = await createPrivateSense(
      author.accessToken,
      `clonepriv-${randomUUID().slice(0, 6)}`,
      'từ tác giả clone',
      'Author example sentence.',
    );

    const sourceDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ title: 'Original Author Deck', coverUrl: authorCover })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${sourceDeck.body.id}/items`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ senseIds: [globalWord.senseId, privWord.senseId] })
      .expect(200);

    const pub = await request(app.getHttpServer())
      .post(`/api/v1/decks/${sourceDeck.body.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .expect(201);
    const publicDeckId = pub.body.publicDeckId as string;

    // Missing Idempotency-Key -> 400
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${publicDeckId}/clone`)
      .set('Authorization', `Bearer ${cloner.accessToken}`)
      .send({ title: 'IELTS' })
      .expect(400);

    // First clone -> 201
    const cloneKey = `clone-${randomUUID().slice(0, 8)}`;
    const firstClone = await request(app.getHttpServer())
      .post(`/api/v1/decks/${publicDeckId}/clone`)
      .set('Authorization', `Bearer ${cloner.accessToken}`)
      .set('Idempotency-Key', cloneKey)
      .send({ title: 'IELTS' })
      .expect(201);
    expect(firstClone.body.title).toBe('IELTS');
    expect(firstClone.body.itemCount).toBe(2);

    const clonedDeckId = firstClone.body.clonedDeckId as string;

    // Replay with exact same key & same payload -> 200 and same clonedDeckId
    const replayClone = await request(app.getHttpServer())
      .post(`/api/v1/decks/${publicDeckId}/clone`)
      .set('Authorization', `Bearer ${cloner.accessToken}`)
      .set('Idempotency-Key', cloneKey)
      .send({ title: 'IELTS' })
      .expect(200);
    expect(replayClone.body.clonedDeckId).toBe(clonedDeckId);

    // Reuse SAME key with DIFFERENT title ('TOEIC') -> 409 Conflict!
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${publicDeckId}/clone`)
      .set('Authorization', `Bearer ${cloner.accessToken}`)
      .set('Idempotency-Key', cloneKey)
      .send({ title: 'TOEIC' })
      .expect(409);

    // Verify cloned deck does NOT inherit author's coverUrl and deep-copied foreign PUBLIC sense
    const clonedDetail = await request(app.getHttpServer())
      .get(`/api/v1/decks/${clonedDeckId}`)
      .set('Authorization', `Bearer ${cloner.accessToken}`)
      .expect(200);
    expect(clonedDetail.body.visibility).toBe('PRIVATE');
    expect(clonedDetail.body.coverUrl).toBeNull();
    expect(clonedDetail.body.items).toHaveLength(2);
    expect(
      clonedDetail.body.items.some((i: { senseId: string }) => i.senseId === globalWord.senseId),
    ).toBe(true);

    // Concurrent double-click clone with new key -> one 201, one 200, same clonedDeckId
    const concurrentKey = `clone-conc-${randomUUID().slice(0, 8)}`;
    const [c1, c2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/decks/${publicDeckId}/clone`)
        .set('Authorization', `Bearer ${cloner.accessToken}`)
        .set('Idempotency-Key', concurrentKey)
        .send({}),
      request(app.getHttpServer())
        .post(`/api/v1/decks/${publicDeckId}/clone`)
        .set('Authorization', `Bearer ${cloner.accessToken}`)
        .set('Idempotency-Key', concurrentKey)
        .send({}),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([200, 201]);
    expect(c1.body.clonedDeckId).toBe(c2.body.clonedDeckId);
  });

  it('6. Community browse (GET /decks/public), Bookmarks (isDeprecated + latestPublicDeckId), and Reports', async () => {
    const author = await createVerifiedUser('comm-author');
    const reader1 = await createVerifiedUser('comm-reader1');
    const reader2 = await createVerifiedUser('comm-reader2');
    const uniqueTag = `CommDeck${randomUUID().slice(0, 6)}`;

    const g1 = await createGlobalSense('comm-word', 'từ cộng đồng');

    // Create 2 decks and publish both
    const deckPopular = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ title: `${uniqueTag} Popular` })
      .expect(201);
    const deckNewest = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ title: `${uniqueTag} Newest` })
      .expect(201);
    const deckPrivateOnly = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ title: `${uniqueTag} Secret Private` })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckPopular.body.id}/items`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ senseIds: [g1.senseId] })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckNewest.body.id}/items`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ senseIds: [g1.senseId] })
      .expect(200);

    const pubPopular = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckPopular.body.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .expect(201);
    const pubPopularId = pubPopular.body.publicDeckId as string;

    // Slight pause so publishedAt ordering is deterministic
    await new Promise((resolve) => setTimeout(resolve, 25));

    const pubNewest = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckNewest.body.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .expect(201);
    const pubNewestId = pubNewest.body.publicDeckId as string;

    // Both reader1 and reader2 bookmark pubPopular -> bookmarkCount = 2
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${pubPopularId}/bookmark`)
      .set('Authorization', `Bearer ${reader1.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${pubPopularId}/bookmark`)
      .set('Authorization', `Bearer ${reader2.accessToken}`)
      .expect(200);

    // Bookmarking a PRIVATE deck -> 404
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckPrivateOnly.body.id}/bookmark`)
      .set('Authorization', `Bearer ${reader1.accessToken}`)
      .expect(404);

    // GET /decks/public sortBy=popular -> pubPopular first, private excluded, no author email leaked
    const browsePopular = await request(app.getHttpServer())
      .get('/api/v1/decks/public')
      .query({ search: uniqueTag, sortBy: 'popular' })
      .expect(200);
    expect(browsePopular.body.items.map((d: { id: string }) => d.id)).toEqual([
      pubPopularId,
      pubNewestId,
    ]);
    expect(browsePopular.body.items[0].bookmarkCount).toBe(2);
    expect(browsePopular.body.items[0].author.email).toBeUndefined();

    // GET /decks/public sortBy=newest -> pubNewest first
    const browseNewest = await request(app.getHttpServer())
      .get('/api/v1/decks/public')
      .query({ search: uniqueTag, sortBy: 'newest' })
      .expect(200);
    expect(browseNewest.body.items.map((d: { id: string }) => d.id)).toEqual([
      pubNewestId,
      pubPopularId,
    ]);

    // Author republishes deckPopular -> v2; reader1's GET /decks/bookmarks shows isDeprecated=true + latestPublicDeckId=v2
    const repubV2 = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckPopular.body.id}/republish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('Idempotency-Key', `comm-repub-${randomUUID().slice(0, 8)}`)
      .expect(201);
    const pubPopularV2Id = repubV2.body.publicDeckId as string;

    const bookmarksRes = await request(app.getHttpServer())
      .get('/api/v1/decks/bookmarks')
      .set('Authorization', `Bearer ${reader1.accessToken}`)
      .expect(200);
    const bookmarkedV1 = bookmarksRes.body.items.find(
      (b: { deckId: string }) => b.deckId === pubPopularId,
    );
    expect(bookmarkedV1).toBeDefined();
    expect(bookmarkedV1.isDeprecated).toBe(true);
    expect(bookmarkedV1.latestPublicDeckId).toBe(pubPopularV2Id);

    // Reader1 unbookmarks deprecated v1 -> 204 cleanly
    await request(app.getHttpServer())
      .delete(`/api/v1/decks/${pubPopularId}/bookmark`)
      .set('Authorization', `Bearer ${reader1.accessToken}`)
      .expect(204);

    // Reports: self-report -> 400, valid report -> 201, duplicate open report -> 409, private deck -> 404
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${pubNewestId}/reports`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ reason: 'SPAM' })
      .expect(400);

    const reportRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${pubNewestId}/reports`)
      .set('Authorization', `Bearer ${reader1.accessToken}`)
      .send({ reason: 'INCORRECT_TRANSLATION', details: 'Dịch sai 2 từ đầu.' })
      .expect(201);
    expect(reportRes.body.status).toBe('OPEN');
    expect(reportRes.body.reason).toBe('INCORRECT_TRANSLATION');

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${pubNewestId}/reports`)
      .set('Authorization', `Bearer ${reader1.accessToken}`)
      .send({ reason: 'SPAM' })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckPrivateOnly.body.id}/reports`)
      .set('Authorization', `Bearer ${reader1.accessToken}`)
      .send({ reason: 'SPAM' })
      .expect(404);

    // Moderated (HIDDEN) public deck is excluded from GET /decks/public and GET /decks/:deckId (404)
    await prisma.deck.update({
      where: { id: pubNewestId },
      data: { moderationStatus: 'HIDDEN' },
    });

    const browseAfterHidden = await request(app.getHttpServer())
      .get('/api/v1/decks/public')
      .query({ search: uniqueTag, sortBy: 'newest' })
      .expect(200);
    expect(browseAfterHidden.body.items.map((d: { id: string }) => d.id)).toEqual([pubPopularV2Id]);

    await request(app.getHttpServer()).get(`/api/v1/decks/${pubNewestId}`).expect(404);
  });

  it('7. Moderation cannot be bypassed via Republish (HIDDEN) or DELETE + Publish (REMOVED), and moderated bookmark titles are masked', async () => {
    const owner = await createVerifiedUser('mod-owner');
    const reader = await createVerifiedUser('mod-reader');
    const word = await createGlobalSense('mod-guard', 'từ kiểm thử kiểm duyệt');

    // Case A: Admin sets snapshot to HIDDEN -> Republish MUST fail (403) and NOT create an ACTIVE snapshot
    const hiddenSource = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Violating Hidden Title' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${hiddenSource.body.id}/items`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ senseIds: [word.senseId] })
      .expect(200);
    const hiddenPub = await request(app.getHttpServer())
      .post(`/api/v1/decks/${hiddenSource.body.id}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    const hiddenSnapshotId = hiddenPub.body.publicDeckId as string;

    // Reader bookmarks before moderation so we can verify bookmark title masking afterwards
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${hiddenSnapshotId}/bookmark`)
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .expect(200);

    await prisma.deck.update({
      where: { id: hiddenSnapshotId },
      data: { moderationStatus: 'HIDDEN' },
    });

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${hiddenSource.body.id}/republish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', `mod-repub-${randomUUID().slice(0, 8)}`)
      .expect(403);

    const activeAfterHiddenRepub = await prisma.deck.count({
      where: {
        originalDeckId: hiddenSource.body.id,
        isPublicationSnapshot: true,
        visibility: 'PUBLIC',
        moderationStatus: 'ACTIVE',
        archivedAt: null,
      },
    });
    expect(activeAfterHiddenRepub).toBe(0);

    // Direct SQL workflow call is also blocked by PostgreSQL defense-in-depth
    await expect(
      prisma.$queryRaw`
        SELECT vocabstudy_republish_deck_copy(
          ${hiddenSource.body.id}::uuid,
          ${owner.id}::uuid,
          ${`sql-repub-${randomUUID().slice(0, 8)}`}::text
        )
      `,
    ).rejects.toThrow();

    // Case B: Admin sets snapshot to REMOVED -> owner archives via DELETE -> Publish MUST still fail (403)
    const removedSource = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Violating Removed Title' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${removedSource.body.id}/items`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ senseIds: [word.senseId] })
      .expect(200);
    const removedPub = await request(app.getHttpServer())
      .post(`/api/v1/decks/${removedSource.body.id}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    const removedSnapshotId = removedPub.body.publicDeckId as string;

    await prisma.deck.update({
      where: { id: removedSnapshotId },
      data: { moderationStatus: 'REMOVED' },
    });

    // Owner archives the REMOVED snapshot
    await request(app.getHttpServer())
      .delete(`/api/v1/decks/${removedSnapshotId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(204);

    // Trying to publish again from PRIVATE source MUST still be blocked (403)
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${removedSource.body.id}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);

    const activeAfterRemovedRepublish = await prisma.deck.count({
      where: {
        originalDeckId: removedSource.body.id,
        isPublicationSnapshot: true,
        visibility: 'PUBLIC',
        moderationStatus: 'ACTIVE',
        archivedAt: null,
      },
    });
    expect(activeAfterRemovedRepublish).toBe(0);

    // Direct SQL workflow call is also blocked even though REMOVED snapshot is archived
    await expect(
      prisma.$queryRaw`
        SELECT vocabstudy_publish_deck_copy(
          ${removedSource.body.id}::uuid,
          ${owner.id}::uuid
        )
      `,
    ).rejects.toThrow();

    // Case C (P2): Bookmark list masks title of moderated snapshot while keeping title of normal DEPRECATED snapshot
    const normalSource = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Normal Deprecated Deck Title' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${normalSource.body.id}/items`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ senseIds: [word.senseId] })
      .expect(200);
    const normalPubV1 = await request(app.getHttpServer())
      .post(`/api/v1/decks/${normalSource.body.id}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${normalPubV1.body.publicDeckId}/bookmark`)
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .expect(200);
    const normalPubV2 = await request(app.getHttpServer())
      .post(`/api/v1/decks/${normalSource.body.id}/republish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', `normal-repub-${randomUUID().slice(0, 8)}`)
      .expect(201);

    const bookmarks = await request(app.getHttpServer())
      .get('/api/v1/decks/bookmarks')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .expect(200);

    const moderatedBookmark = bookmarks.body.items.find(
      (b: { deckId: string }) => b.deckId === hiddenSnapshotId,
    );
    expect(moderatedBookmark).toBeDefined();
    expect(moderatedBookmark.isDeprecated).toBe(true);
    expect(moderatedBookmark.latestPublicDeckId).toBeNull();
    expect(moderatedBookmark.title).toBe('Bộ từ không còn khả dụng');
    expect(moderatedBookmark.description).toBeNull();
    expect(moderatedBookmark.coverUrl).toBeNull();

    const normalDeprecatedBookmark = bookmarks.body.items.find(
      (b: { deckId: string }) => b.deckId === normalPubV1.body.publicDeckId,
    );
    expect(normalDeprecatedBookmark).toBeDefined();
    expect(normalDeprecatedBookmark.isDeprecated).toBe(true);
    expect(normalDeprecatedBookmark.latestPublicDeckId).toBe(normalPubV2.body.publicDeckId);
    expect(normalDeprecatedBookmark.title).toBe('Normal Deprecated Deck Title');
  });

  it('8. Clone-lineage moderation bypass blocked (HTTP + SQL) and vocabstudy_add_sense_to_user_deck rejects PUBLIC snapshots', async () => {
    const owner = await createVerifiedUser('lineage-owner');
    const innocentUser = await createVerifiedUser('lineage-innocent');
    const g1 = await createGlobalSense('lineage-word-1', 'từ nguồn gốc 1');
    const g2 = await createGlobalSense('lineage-word-2', 'từ nguồn gốc 2');

    // Scenario A: Owner creates PRIVATE A -> publishes PUBLIC B -> Admin hides B -> POST /decks/A/clone MUST fail (403)
    const deckA = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Source A' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/items`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ senseIds: [g1.senseId] })
      .expect(200);
    const pubB = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    // P2 regression: direct SQL vocabstudy_add_sense_to_user_deck() MUST reject adding GLOBAL sense to an active PUBLIC snapshot
    await expect(
      prisma.$queryRaw`
        SELECT vocabstudy_add_sense_to_user_deck(
          ${pubB.body.publicDeckId}::uuid,
          ${g2.senseId}::uuid,
          ${owner.id}::uuid,
          99::integer
        )
      `,
    ).rejects.toThrow();
    const publicSnapshotItemCount = await prisma.deckItem.count({
      where: { deckId: pubB.body.publicDeckId },
    });
    expect(publicSnapshotItemCount).toBe(1);

    // Scenario B: Owner pre-clones PRIVATE A -> PRIVATE C BEFORE Admin hides B
    const preCloneC = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/clone`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', `pre-clone-c-${randomUUID().slice(0, 8)}`)
      .send({ title: 'Pre-cloned C' })
      .expect(201);
    const deckCId = preCloneC.body.clonedDeckId as string;

    // Also test innocent user cloning clean v1 BEFORE owner republishes v2 and v2 gets moderated
    const innocentDeckRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${pubB.body.publicDeckId}/clone`)
      .set('Authorization', `Bearer ${innocentUser.accessToken}`)
      .set('Idempotency-Key', `innocent-clone-${randomUUID().slice(0, 8)}`)
      .send({ title: 'Innocent Copy From Clean v1' })
      .expect(201);
    const innocentDeckId = innocentDeckRes.body.clonedDeckId as string;

    // Owner republishes v2 (archiving clean v1 B), then Admin hides v2 (NOT v1)
    const pubV2 = await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/republish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', `lineage-repub-v2-${randomUUID().slice(0, 8)}`)
      .expect(201);

    await prisma.deck.update({
      where: { id: pubV2.body.publicDeckId },
      data: { moderationStatus: 'HIDDEN' },
    });

    // 1) Cloning moderated source A directly -> 403
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckA.body.id}/clone`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', `blocked-clone-a-${randomUUID().slice(0, 8)}`)
      .send({ title: 'Laundered Clone' })
      .expect(403);

    // 2) Cloning pre-cloned C (descendant of A) -> 403
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckCId}/clone`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', `blocked-clone-c-${randomUUID().slice(0, 8)}`)
      .send({ title: 'Second Hop Clone' })
      .expect(403);

    // 3) Publishing or Republishing pre-cloned C -> 403 (HTTP) AND rejected in direct SQL
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckCId}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/decks/${deckCId}/republish`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .set('Idempotency-Key', `blocked-repub-c-${randomUUID().slice(0, 8)}`)
      .expect(403);

    await expect(
      prisma.$queryRaw`
        SELECT vocabstudy_publish_deck_copy(${deckCId}::uuid, ${owner.id}::uuid)
      `,
    ).rejects.toThrow();

    await expect(
      prisma.$queryRaw`
        SELECT vocabstudy_republish_deck_copy(
          ${deckCId}::uuid,
          ${owner.id}::uuid,
          ${`sql-blocked-c-${randomUUID().slice(0, 8)}`}::text
        )
      `,
    ).rejects.toThrow();

    const activeFromC = await prisma.deck.count({
      where: {
        originalDeckId: deckCId,
        isPublicationSnapshot: true,
        visibility: 'PUBLIC',
        moderationStatus: 'ACTIVE',
        archivedAt: null,
      },
    });
    expect(activeFromC).toBe(0);

    // 4) Innocent different user who cloned clean v1 BEFORE v2 existed is NOT falsely blocked from publishing
    const innocentPublish = await request(app.getHttpServer())
      .post(`/api/v1/decks/${innocentDeckId}/publish`)
      .set('Authorization', `Bearer ${innocentUser.accessToken}`)
      .expect(201);
    expect(innocentPublish.body.publicDeckId).toBeDefined();
  });
});
