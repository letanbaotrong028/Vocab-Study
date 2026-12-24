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

describe('Admin Module & Public Settings Integration (Real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sentEmails: SendOtpEmailParams[] = [];

  const createdAdminIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdGlobalEntryIds: string[] = [];
  const createdOfficialDeckIds: string[] = [];
  const createdRoadmapIds: string[] = [];
  let originalFacebookSetting: { value: string; description: string | null } | null = null;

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

    const existingSetting = await prisma.systemSetting.findUnique({
      where: { key: 'community.facebook_url' },
      select: { value: true, description: true },
    });
    if (existingSetting && typeof existingSetting.value === 'string') {
      originalFacebookSetting = {
        value: existingSetting.value,
        description: existingSetting.description,
      };
    }
  });

  afterAll(async () => {
    // Restore original community.facebook_url setting cleanly
    if (originalFacebookSetting) {
      await prisma.systemSetting.upsert({
        where: { key: 'community.facebook_url' },
        update: {
          value: originalFacebookSetting.value,
          description: originalFacebookSetting.description,
          updatedById: null,
        },
        create: {
          key: 'community.facebook_url',
          value: originalFacebookSetting.value,
          description: originalFacebookSetting.description,
        },
      });
    } else {
      await prisma.systemSetting.deleteMany({ where: { key: 'community.facebook_url' } });
    }

    // Remove test roadmaps first (unblocks archiving/deleting linked OFFICIAL decks)
    if (createdRoadmapIds.length > 0) {
      await prisma.learningPath.updateMany({
        where: { id: { in: createdRoadmapIds } },
        data: { isPublished: false },
      });
      await prisma.learningPath.deleteMany({ where: { id: { in: createdRoadmapIds } } });
    }

    // Remove test content reports, official decks, and global entries
    const allTestUserIds = [...createdUserIds, ...createdAdminIds];
    if (allTestUserIds.length > 0) {
      await prisma.contentReport.deleteMany({
        where: {
          OR: [
            { reporterId: { in: allTestUserIds } },
            { deck: { ownerUserId: { in: allTestUserIds } } },
          ],
        },
      });
    }

    if (createdOfficialDeckIds.length > 0) {
      await prisma.deckItem.deleteMany({ where: { deckId: { in: createdOfficialDeckIds } } });
      await prisma.deck.deleteMany({ where: { id: { in: createdOfficialDeckIds } } });
    }

    if (createdGlobalEntryIds.length > 0) {
      await prisma.vocabularySense.deleteMany({
        where: { entryId: { in: createdGlobalEntryIds } },
      });
      await prisma.vocabularyEntry.deleteMany({ where: { id: { in: createdGlobalEntryIds } } });
    }

    if (allTestUserIds.length > 0) {
      await prisma.adminAuditLog.deleteMany({
        where: { actorAdminId: { in: allTestUserIds } },
      });
      await prisma.userVocabulary.deleteMany({
        where: { userId: { in: allTestUserIds } },
      });
      await prisma.deckItem.deleteMany({
        where: { deck: { ownerUserId: { in: allTestUserIds } } },
      });
      await prisma.deck.deleteMany({
        where: { ownerUserId: { in: allTestUserIds }, isPublicationSnapshot: true },
      });
      await prisma.deck.deleteMany({ where: { ownerUserId: { in: allTestUserIds } } });
      await prisma.vocabularySense.updateMany({
        where: { entry: { ownerUserId: { in: allTestUserIds } }, originSenseId: { not: null } },
        data: { originSenseId: null },
      });
      await prisma.vocabularySense.deleteMany({
        where: { entry: { ownerUserId: { in: allTestUserIds } } },
      });
      await prisma.vocabularyEntry.deleteMany({
        where: { ownerUserId: { in: allTestUserIds } },
      });
      await prisma.userStats.deleteMany({ where: { userId: { in: allTestUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: allTestUserIds } } });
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

  async function createVerifiedAccount(prefix: string, role: 'USER' | 'ADMIN' = 'USER') {
    const email = `adm-${prefix}-${randomUUID().slice(0, 8)}@example.com`;
    const password = 'AdminTest123!';
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: `Acc ${prefix}`, email, password })
      .expect(201);

    const verifyRes = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtpFor(email) })
      .expect(200);

    const id = verifyRes.body.user.id as string;

    if (role === 'ADMIN') {
      await prisma.user.update({
        where: { id },
        data: { role: 'ADMIN' },
      });
      // Re-login to get a fresh token after role elevation
      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);
      createdAdminIds.push(id);
      return {
        id,
        email,
        password,
        accessToken: loginRes.body.accessToken as string,
      };
    }

    createdUserIds.push(id);
    return {
      id,
      email,
      password,
      accessToken: verifyRes.body.accessToken as string,
    };
  }

  it('1. RBAC & Public Settings: unauthenticated returns 401, regular USER returns 403, public settings returns https:// or null without fake links, and Admin updates/clears settings with audit logs', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/overview').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/users').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/audit-logs').expect(401);

    const regularUser = await createVerifiedAccount('regular', 'USER');
    const admin = await createVerifiedAccount('primary', 'ADMIN');

    // Regular USER is strictly forbidden on ALL /admin/* routes (403)
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .put('/api/v1/admin/settings/community.facebook_url')
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .send({ value: 'https://www.facebook.com/hacked' })
      .expect(403);

    // Unknown / secret setting keys & non-HTTPS URLs -> 400 Bad Request
    await request(app.getHttpServer())
      .put('/api/v1/admin/settings/jwt.secret')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ value: 'secret' })
      .expect(400);
    await request(app.getHttpServer())
      .put('/api/v1/admin/settings/community.facebook_url')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ value: 'http://facebook.com/insecure' })
      .expect(400);

    // Admin updates community.facebook_url -> reflected publicly on GET /settings/public
    const newUrl = 'https://www.facebook.com/vocabstudy.test.community';
    const putRes = await request(app.getHttpServer())
      .put('/api/v1/admin/settings/community.facebook_url')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ value: newUrl, description: 'Test community link' })
      .expect(200);
    expect(putRes.body.value).toBe(newUrl);

    const pubRes1 = await request(app.getHttpServer()).get('/api/v1/settings/public').expect(200);
    expect(pubRes1.body.communityFacebookUrl).toBe(newUrl);

    // Admin clears setting (value: null) -> deletes row cleanly (no CHECK violation) and public returns null
    const clearRes = await request(app.getHttpServer())
      .put('/api/v1/admin/settings/community.facebook_url')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ value: null })
      .expect(200);
    expect(clearRes.body.value).toBeNull();

    const pubRes2 = await request(app.getHttpServer()).get('/api/v1/settings/public').expect(200);
    expect(pubRes2.body.communityFacebookUrl).toBeNull();

    // Verify GET /admin/settings/:key and audit log entry
    const getSettingRes = await request(app.getHttpServer())
      .get('/api/v1/admin/settings/community.facebook_url')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(getSettingRes.body.value).toBeNull();

    const auditRes = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ actorAdminId: admin.id, action: 'UPSERT_SYSTEM_SETTING' })
      .expect(200);
    expect(auditRes.body.meta.total).toBeGreaterThanOrEqual(2);
  });

  it('2. Admin Users: overview, list, ACTIVE <-> SUSPENDED revokes sessions, self-suspend 422, anonymize + DELETED reactivation blocked (422)', async () => {
    const admin = await createVerifiedAccount('user-mgr', 'ADMIN');
    const target = await createVerifiedAccount('target-usr', 'USER');

    const overviewRes = await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(overviewRes.body.totalUsers).toBeGreaterThanOrEqual(2);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ search: target.email })
      .expect(200);
    expect(listRes.body.items).toHaveLength(1);
    expect(listRes.body.items[0].id).toBe(target.id);
    expect(listRes.body.items[0].passwordHash).toBeUndefined();

    // Admin cannot self-suspend or self-anonymize -> 422
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${admin.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'SUSPENDED' })
      .expect(422);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${admin.id}/anonymize`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({})
      .expect(422);

    // Suspend target user -> revokes live sessions immediately!
    const suspendRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'SUSPENDED', reason: 'Spam test' })
      .expect(200);
    expect(suspendRes.body).toMatchObject({
      id: target.id,
      previousStatus: 'ACTIVE',
      status: 'SUSPENDED',
    });
    expect(suspendRes.body.revokedSessionsCount).toBeGreaterThanOrEqual(1);

    // Target's existing Bearer token is immediately rejected (401/403)
    const blockedMe = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${target.accessToken}`);
    expect([401, 403]).toContain(blockedMe.status);

    // Reactivate SUSPENDED -> ACTIVE succeeds
    const reactivateRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'ACTIVE', reason: 'Appeal approved' })
      .expect(200);
    expect(reactivateRes.body.status).toBe('ACTIVE');

    // Anonymize target user via vocabstudy_anonymize_user
    const anonRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${target.id}/anonymize`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reason: 'GDPR erasure request' })
      .expect(200);
    expect(anonRes.body).toEqual({ id: target.id, status: 'DELETED', anonymized: true });

    // Reactivating a DELETED account MUST be rejected with 422!
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'ACTIVE' })
      .expect(422);
  });

  it('3. Admin GLOBAL Vocabulary CRUD: create, duplicate 409, update entry/sense (+contentVersion), isolate user PRIVATE entries (404), soft-archive', async () => {
    const admin = await createVerifiedAccount('vocab-mgr', 'ADMIN');
    const user = await createVerifiedAccount('vocab-priv', 'USER');

    const term = `globadm${randomUUID().slice(0, 6)}`;
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        term,
        ipa: '/ˈɡləʊ.bəl/',
        sourceNote: 'Curated by admin',
        senses: [
          {
            partOfSpeech: 'adjective',
            meaningVi: 'toàn cầu',
            definitionEn: 'Relating to the whole world.',
            synonyms: ['worldwide', 'WORLDWIDE'],
            examples: [
              {
                sentenceEn: 'Global cooperation is vital.',
                translationVi: 'Hợp tác toàn cầu rất quan trọng.',
              },
            ],
          },
          {
            partOfSpeech: 'noun',
            meaningVi: 'phạm vi toàn cục',
          },
        ],
      })
      .expect(201);

    const entryId = createRes.body.id as string;
    createdGlobalEntryIds.push(entryId);
    const sense1Id = createRes.body.senses[0].id as string;
    const sense2Id = createRes.body.senses[1].id as string;
    expect(createRes.body.senses[0].synonyms).toEqual(['worldwide']);

    // Duplicate active GLOBAL term -> 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        term: term.toUpperCase(),
        senses: [{ meaningVi: 'trùng' }],
      })
      .expect(409);

    // Update entry metadata & reject non-HTTPS audioUrl
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/vocabulary/global/${entryId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ audioUrl: 'http://insecure.example.com/a.mp3' })
      .expect(400);

    const updEntry = await request(app.getHttpServer())
      .patch(`/api/v1/admin/vocabulary/global/${entryId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        ipa: '/ˈɡloʊ.bəl/',
        audioUrl: 'https://cdn.example.com/audio/global.mp3',
      })
      .expect(200);
    expect(updEntry.body.audioUrl).toBe('https://cdn.example.com/audio/global.mp3');

    // Update sense -> increments contentVersion 1 -> 2 and replaces examples
    const updSense = await request(app.getHttpServer())
      .patch(`/api/v1/admin/vocabulary/global/senses/${sense1Id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        meaningVi: 'mang tính toàn cầu',
        examples: [{ sentenceEn: 'Updated global example.', translationVi: 'Ví dụ mới.' }],
      })
      .expect(200);
    expect(updSense.body.contentVersion).toBe(2);
    expect(updSense.body.examples).toHaveLength(1);
    expect(updSense.body.examples[0].sentenceEn).toBe('Updated global example.');

    // User PRIVATE entry cannot be modified via /admin/vocabulary/global/:id -> 404
    const privWord = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ term: `userpriv${randomUUID().slice(0, 6)}`, sense: { meaningVi: 'riêng tư' } })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/vocabulary/global/${privWord.body.entry.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ ipa: '/hack/' })
      .expect(404);

    // Soft-archive sense 2, then entry -> hidden when includeArchived=false, visible when true
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/vocabulary/global/senses/${sense2Id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(204);
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/vocabulary/global/${entryId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(204);

    const activeSearch = await request(app.getHttpServer())
      .get('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ search: term, includeArchived: false })
      .expect(200);
    expect(activeSearch.body.items).toHaveLength(0);

    // Invalid boolean query string must return 400 (never silently coerce to true)
    await request(app.getHttpServer())
      .get('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ includeArchived: 'not-a-bool' })
      .expect(400);

    const allSearch = await request(app.getHttpServer())
      .get('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ search: term, includeArchived: true })
      .expect(200);
    expect(allSearch.body.items).toHaveLength(1);
    expect(allSearch.body.items[0].archivedAt).not.toBeNull();
  });

  it('4. OFFICIAL Deck CRUD, GLOBAL-only invariant, transfer via vocabstudy_transfer_official_deck, and anonymizing old admin safely', async () => {
    const admin1 = await createVerifiedAccount('deck-adm1', 'ADMIN');
    const admin2 = await createVerifiedAccount('deck-adm2', 'ADMIN');
    const regularUser = await createVerifiedAccount('deck-usr', 'USER');

    const g1 = await request(app.getHttpServer())
      .post('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ term: `offw1${randomUUID().slice(0, 5)}`, senses: [{ meaningVi: 'nghĩa 1' }] })
      .expect(201);
    const g2 = await request(app.getHttpServer())
      .post('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ term: `offw2${randomUUID().slice(0, 5)}`, senses: [{ meaningVi: 'nghĩa 2' }] })
      .expect(201);
    const g3 = await request(app.getHttpServer())
      .post('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ term: `offw3${randomUUID().slice(0, 5)}`, senses: [{ meaningVi: 'nghĩa 3' }] })
      .expect(201);
    createdGlobalEntryIds.push(g1.body.id, g2.body.id, g3.body.id);

    const s1 = g1.body.senses[0].id as string;
    const s2 = g2.body.senses[0].id as string;
    const s3 = g3.body.senses[0].id as string;

    const privWord = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${regularUser.accessToken}`)
      .send({
        term: `nonpub${randomUUID().slice(0, 5)}`,
        sense: { meaningVi: 'không phải global' },
      })
      .expect(201);

    // Adding a non-GLOBAL sense to OFFICIAL deck MUST fail (422)
    await request(app.getHttpServer())
      .post('/api/v1/admin/decks/official')
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .send({ title: 'Invalid Official Deck', senseIds: [privWord.body.createdSense.id] })
      .expect(422);

    // Admin 2 creates OFFICIAL deck with 2 GLOBAL senses
    const deckRes = await request(app.getHttpServer())
      .post('/api/v1/admin/decks/official')
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .send({ title: 'Official Transfer Deck', senseIds: [s1, s2] })
      .expect(201);
    const deckId = deckRes.body.id as string;
    createdOfficialDeckIds.push(deckId);
    expect(deckRes.body.itemCount).toBe(2);

    // Update official deck: add s3, reorder [s3, s1, s2], remove s2
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/decks/official/${deckId}`)
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .send({
        title: 'Official Transfer Deck v2',
        addSenseIds: [s3],
        removeSenseIds: [s2],
        orderedSenseIds: [s3, s1],
      })
      .expect(200);
    expect(patchRes.body.itemCount).toBe(2);
    expect(patchRes.body.title).toBe('Official Transfer Deck v2');

    // Admin 1 CANNOT anonymize Admin 2 while Admin 2 still owns an OFFICIAL deck -> 422!
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${admin2.id}/anonymize`)
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({})
      .expect(422);

    // Transfer to self or to non-ADMIN -> 422!
    await request(app.getHttpServer())
      .post(`/api/v1/admin/decks/official/${deckId}/transfer`)
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .send({ newAdminId: admin2.id })
      .expect(422);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/decks/official/${deckId}/transfer`)
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .send({ newAdminId: regularUser.id })
      .expect(422);

    // Valid transfer Admin 2 -> Admin 1 via vocabstudy_transfer_official_deck
    const transferRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/decks/official/${deckId}/transfer`)
      .set('Authorization', `Bearer ${admin2.accessToken}`)
      .send({ newAdminId: admin1.id })
      .expect(200);
    expect(transferRes.body).toMatchObject({
      deckId,
      previousOwnerId: admin2.id,
      newOwnerId: admin1.id,
    });

    // Now Admin 2 CAN be anonymized cleanly while the OFFICIAL deck survives intact!
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${admin2.id}/anonymize`)
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .send({ reason: 'Admin offboarding after transfer' })
      .expect(200);

    const survivingDeck = await prisma.deck.findUniqueOrThrow({ where: { id: deckId } });
    expect(survivingDeck.ownerUserId).toBe(admin1.id);
    expect(survivingDeck.archivedAt).toBeNull();

    // Audit log written by PostgreSQL function `vocabstudy_transfer_official_deck`
    const transferAudit = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${admin1.accessToken}`)
      .query({ action: 'TRANSFER_OFFICIAL_DECK', targetId: deckId })
      .expect(200);
    expect(transferAudit.body.meta.total).toBe(1);
  });

  it('5. Roadmaps CRUD, publish trigger enforcement, linked OFFICIAL deck archive protection, unpublish & draft deletion', async () => {
    const admin = await createVerifiedAccount('roadmap-mgr', 'ADMIN');

    const gWord = await request(app.getHttpServer())
      .post('/api/v1/admin/vocabulary/global')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ term: `rmword${randomUUID().slice(0, 5)}`, senses: [{ meaningVi: 'từ lộ trình' }] })
      .expect(201);
    createdGlobalEntryIds.push(gWord.body.id);

    const offDeck = await request(app.getHttpServer())
      .post('/api/v1/admin/decks/official')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ title: 'Roadmap Official Deck', senseIds: [gWord.body.senses[0].id] })
      .expect(201);
    const deckId = offDeck.body.id as string;
    createdOfficialDeckIds.push(deckId);

    // Temporarily make OFFICIAL deck PRIVATE to test trg_path_publication
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/decks/official/${deckId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ visibility: 'PRIVATE' })
      .expect(200);

    const slug = `admin-roadmap-${randomUUID().slice(0, 6)}`;
    const createRm = await request(app.getHttpServer())
      .post('/api/v1/admin/roadmaps')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ slug, title: 'Admin Draft Roadmap', category: 'IELTS', level: 'B2' })
      .expect(201);
    const pathId = createRm.body.id as string;
    createdRoadmapIds.push(pathId);
    expect(createRm.body.isPublished).toBe(false);

    // Filter draft roadmaps explicitly with isPublished=false
    const draftList = await request(app.getHttpServer())
      .get('/api/v1/admin/roadmaps')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ isPublished: false, search: slug })
      .expect(200);
    expect(draftList.body.items).toHaveLength(1);
    expect(draftList.body.items[0].id).toBe(pathId);

    // Publishing empty roadmap -> 422
    await request(app.getHttpServer())
      .post(`/api/v1/admin/roadmaps/${pathId}/publish`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(422);

    // Attach PRIVATE OFFICIAL deck -> publish MUST be blocked by trg_path_publication (422)!
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/roadmaps/${pathId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ deckIds: [deckId] })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/roadmaps/${pathId}/publish`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(422);

    // Make OFFICIAL deck PUBLIC -> publish succeeds & becomes visible on public GET /roadmaps/:slug!
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/decks/official/${deckId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ visibility: 'PUBLIC' })
      .expect(200);
    const pubRm = await request(app.getHttpServer())
      .post(`/api/v1/admin/roadmaps/${pathId}/publish`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(pubRm.body.isPublished).toBe(true);

    await request(app.getHttpServer()).get(`/api/v1/roadmaps/${slug}`).expect(200);

    // While roadmap is published, archiving or hiding the linked OFFICIAL deck MUST fail (422 via trg_linked_deck_state)!
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/decks/official/${deckId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(422);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/decks/official/${deckId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ visibility: 'PRIVATE' })
      .expect(422);

    // First DELETE unpublishes the published roadmap -> hidden from public (404)
    const unpubRes = await request(app.getHttpServer())
      .delete(`/api/v1/admin/roadmaps/${pathId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(unpubRes.body).toEqual({ id: pathId, action: 'UNPUBLISHED', isPublished: false });
    await request(app.getHttpServer()).get(`/api/v1/roadmaps/${slug}`).expect(404);

    // Now OFFICIAL deck can be archived (204) and second DELETE deletes the draft roadmap!
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/decks/official/${deckId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(204);

    const delDraftRes = await request(app.getHttpServer())
      .delete(`/api/v1/admin/roadmaps/${pathId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .expect(200);
    expect(delDraftRes.body).toEqual({ id: pathId, action: 'DELETED', isPublished: false });
  });

  it('6. Content Reports moderation: list, REVIEWING -> RESOLVED + HIDDEN deck immediately hides community deck, blocks reopening to REVIEWING (409), writes audit log', async () => {
    const admin = await createVerifiedAccount('mod-adm', 'ADMIN');
    const author = await createVerifiedAccount('mod-auth', 'USER');
    const reporter = await createVerifiedAccount('mod-rep', 'USER');

    const w = await request(app.getHttpServer())
      .post('/api/v1/vocabulary/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        term: `repterm${randomUUID().slice(0, 5)}`,
        sense: { meaningVi: 'nghĩa bị báo cáo' },
      })
      .expect(201);

    const srcDeck = await request(app.getHttpServer())
      .post('/api/v1/decks')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ title: 'Reported Community Deck' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/decks/${srcDeck.body.id}/items`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ senseIds: [w.body.createdSense.id] })
      .expect(200);
    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${srcDeck.body.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({})
      .expect(201);
    const pubDeckId = pubRes.body.publicDeckId as string;

    // Reporter files report
    const reportRes = await request(app.getHttpServer())
      .post(`/api/v1/decks/${pubDeckId}/reports`)
      .set('Authorization', `Bearer ${reporter.accessToken}`)
      .send({ reason: 'SPAM', details: 'Nội dung quảng cáo không phù hợp' })
      .expect(201);
    const reportId = reportRes.body.id as string;

    // Admin sees report in OPEN queue
    const openReports = await request(app.getHttpServer())
      .get('/api/v1/admin/reports')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ status: 'OPEN', deckId: pubDeckId })
      .expect(200);
    expect(openReports.body.items).toHaveLength(1);
    expect(openReports.body.items[0].id).toBe(reportId);

    // Move OPEN -> REVIEWING
    const revRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/reports/${reportId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'REVIEWING', resolutionNote: 'Đang kiểm tra nội dung' })
      .expect(200);
    expect(revRes.body.status).toBe('REVIEWING');
    expect(revRes.body.resolvedAt).toBeNull();

    // Move REVIEWING -> RESOLVED and set deckModerationStatus = HIDDEN
    const resolvedRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/reports/${reportId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        status: 'RESOLVED',
        resolutionNote: 'Đã xác nhận vi phạm và ẩn bộ từ',
        deckModerationStatus: 'HIDDEN',
      })
      .expect(200);
    expect(resolvedRes.body.status).toBe('RESOLVED');
    expect(resolvedRes.body.deck.moderationStatus).toBe('HIDDEN');
    expect(resolvedRes.body.resolvedBy.id).toBe(admin.id);
    expect(resolvedRes.body.resolvedAt).not.toBeNull();

    // Moderated deck is immediately hidden from public access (404)
    await request(app.getHttpServer()).get(`/api/v1/decks/${pubDeckId}`).expect(404);

    // Cannot revert closed report back to REVIEWING -> 409 Conflict
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/reports/${reportId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'REVIEWING' })
      .expect(409);

    // Verify audit log recorded moderation details
    const auditLogs = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ action: 'RESOLVE_CONTENT_REPORT', targetId: reportId })
      .expect(200);
    expect(auditLogs.body.meta.total).toBe(2);
    expect(auditLogs.body.items[0].metadata).toMatchObject({
      deckId: pubDeckId,
      previousDeckModerationStatus: 'ACTIVE',
      newDeckModerationStatus: 'HIDDEN',
    });
  });
});
