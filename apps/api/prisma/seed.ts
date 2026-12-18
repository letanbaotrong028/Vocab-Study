import 'dotenv/config';
import { randomBytes, scryptSync } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client';

function hashPassword(plainPassword: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

interface SeedVocabItem {
  term: string;
  ipa: string;
  partOfSpeech: string;
  meaningVi: string;
  definitionEn: string;
  synonyms: string[];
  antonyms: string[];
  examples: { sentenceEn: string; translationVi: string }[];
}

const EDUCATION_WORDS: SeedVocabItem[] = [
  {
    term: 'curriculum',
    ipa: '/kəˈrɪk.jə.ləm/',
    partOfSpeech: 'noun',
    meaningVi: 'chương trình giảng dạy',
    definitionEn: 'The subjects comprising a course of study in a school or college.',
    synonyms: ['syllabus', 'course of study'],
    antonyms: [],
    examples: [
      {
        sentenceEn: 'Schools should include digital literacy in the national curriculum.',
        translationVi: 'Các trường học nên đưa kỹ năng số vào chương trình giảng dạy quốc gia.',
      },
    ],
  },
  {
    term: 'empirical',
    ipa: '/ɪmˈpɪr.ɪ.kəl/',
    partOfSpeech: 'adjective',
    meaningVi: 'dựa trên thực nghiệm, kinh nghiệm thực tế',
    definitionEn: 'Based on, concerned with, or verifiable by observation or experience.',
    synonyms: ['experimental', 'observed'],
    antonyms: ['theoretical'],
    examples: [
      {
        sentenceEn: 'The study provides strong empirical evidence for spaced repetition.',
        translationVi:
          'Nghiên cứu cung cấp bằng chứng thực nghiệm mạnh mẽ cho phương pháp lặp lại ngắt quãng.',
      },
    ],
  },
  {
    term: 'hypothesis',
    ipa: '/haɪˈpɒθ.ə.sɪs/',
    partOfSpeech: 'noun',
    meaningVi: 'giả thuyết nghiên cứu',
    definitionEn: 'A proposed explanation made on the basis of limited evidence for further testing.',
    synonyms: ['theory', 'assumption'],
    antonyms: ['fact', 'proof'],
    examples: [
      {
        sentenceEn: 'Scientists designed an experiment to test their initial hypothesis.',
        translationVi: 'Các nhà khoa học thiết kế thí nghiệm để kiểm chứng giả thuyết ban đầu.',
      },
    ],
  },
  {
    term: 'comprehension',
    ipa: '/ˌkɒm.prɪˈhen.ʃən/',
    partOfSpeech: 'noun',
    meaningVi: 'khả năng đọc hiểu, sự lĩnh hội',
    definitionEn: 'The ability to understand something thoroughly.',
    synonyms: ['understanding', 'grasp'],
    antonyms: ['misunderstanding'],
    examples: [
      {
        sentenceEn: 'Daily reading practice steadily improves reading comprehension.',
        translationVi: 'Luyện đọc hằng ngày cải thiện đều đặn khả năng đọc hiểu.',
      },
    ],
  },
  {
    term: 'proficiency',
    ipa: '/prəˈfɪʃ.ən.si/',
    partOfSpeech: 'noun',
    meaningVi: 'sự thành thạo, trình độ thông thạo',
    definitionEn: 'A high degree of competence or skill in a specific area.',
    synonyms: ['fluency', 'mastery', 'expertise'],
    antonyms: ['incompetence'],
    examples: [
      {
        sentenceEn: 'Consistent vocabulary review builds long-term language proficiency.',
        translationVi: 'Ôn tập từ vựng đều đặn giúp xây dựng năng lực ngôn ngữ bền vững.',
      },
    ],
  },
];

const ENVIRONMENT_WORDS: SeedVocabItem[] = [
  {
    term: 'sustainable',
    ipa: '/səˈsteɪ.nə.bəl/',
    partOfSpeech: 'adjective',
    meaningVi: 'bền vững',
    definitionEn: 'Able to be maintained at a certain rate or level without depleting resources.',
    synonyms: ['eco-friendly', 'viable'],
    antonyms: ['unsustainable'],
    examples: [
      {
        sentenceEn: 'Cities are investing in sustainable public transportation.',
        translationVi: 'Các thành phố đang đầu tư vào giao thông công cộng bền vững.',
      },
    ],
  },
  {
    term: 'conservation',
    ipa: '/ˌkɒn.səˈveɪ.ʃən/',
    partOfSpeech: 'noun',
    meaningVi: 'sự bảo tồn',
    definitionEn: 'The protection and careful management of natural environments and wildlife.',
    synonyms: ['preservation', 'protection'],
    antonyms: ['destruction', 'exploitation'],
    examples: [
      {
        sentenceEn: 'Wildlife conservation requires cooperation between local communities.',
        translationVi: 'Bảo tồn động vật hoang dã đòi hỏi sự hợp tác của cộng đồng địa phương.',
      },
    ],
  },
  {
    term: 'emission',
    ipa: '/iˈmɪʃ.ən/',
    partOfSpeech: 'noun',
    meaningVi: 'khí thải, sự phát thải',
    definitionEn: 'The production and discharge of something, especially gas or radiation.',
    synonyms: ['discharge', 'release'],
    antonyms: ['absorption'],
    examples: [
      {
        sentenceEn: 'Renewable energy helps reduce carbon emissions worldwide.',
        translationVi: 'Năng lượng tái tạo giúp giảm lượng khí thải carbon trên toàn cầu.',
      },
    ],
  },
  {
    term: 'biodiversity',
    ipa: '/ˌbaɪ.əʊ.daɪˈvɜː.sə.ti/',
    partOfSpeech: 'noun',
    meaningVi: 'đa dạng sinh học',
    definitionEn: 'The variety of plant and animal life in the world or in a particular habitat.',
    synonyms: ['ecological variety'],
    antonyms: [],
    examples: [
      {
        sentenceEn: 'Protecting rainforests is crucial for maintaining global biodiversity.',
        translationVi: 'Bảo vệ rừng mưa nhiệt đới rất quan trọng để duy trì đa dạng sinh học toàn cầu.',
      },
    ],
  },
  {
    term: 'mitigate',
    ipa: '/ˈmɪt.ɪ.ɡeɪt/',
    partOfSpeech: 'verb',
    meaningVi: 'giảm nhẹ, làm dịu bớt',
    definitionEn: 'To make something less severe, serious, or painful.',
    synonyms: ['alleviate', 'reduce', 'ease'],
    antonyms: ['aggravate', 'worsen'],
    examples: [
      {
        sentenceEn: 'Coastal wetlands help mitigate the impact of seasonal floods.',
        translationVi: 'Các vùng đất ngập nước ven biển giúp giảm nhẹ tác động của lũ lụt theo mùa.',
      },
    ],
  },
];

const ACHIEVEMENTS = [
  {
    code: 'FIRST_STUDY_DAY',
    title: 'Ngày học đầu tiên',
    description: 'Hoàn thành phiên học hợp lệ đầu tiên trên VocabStudy.',
    ruleKind: 'COMPLETED_SESSIONS',
    ruleConfig: { minSessions: 1 },
    xpReward: 20,
  },
  {
    code: 'STREAK_7_DAYS',
    title: 'Chuỗi 7 ngày liên tiếp',
    description: 'Duy trì thói quen học tập liên tục trong 7 ngày.',
    ruleKind: 'STREAK_DAYS',
    ruleConfig: { minStreak: 7 },
    xpReward: 50,
  },
  {
    code: 'FIRST_DECK_COMPLETED',
    title: 'Chinh phục bộ từ đầu tiên',
    description: 'Hoàn thành mục tiêu học của một bộ từ vựng.',
    ruleKind: 'DECKS_COMPLETED',
    ruleConfig: { minDecks: 1 },
    xpReward: 30,
  },
  {
    code: 'REVIEWS_100',
    title: '100 lượt ôn tập SRS',
    description: 'Đạt mốc 100 lượt ôn tập có ghi nhận SRS.',
    ruleKind: 'REVIEW_COUNT',
    ruleConfig: { minReviews: 100 },
    xpReward: 100,
  },
  {
    code: 'MASTERED_50_WORDS',
    title: 'Làm chủ 50 từ vựng',
    description: 'Đưa 50 mục từ đạt trạng thái MASTERED.',
    ruleKind: 'MASTERED_WORDS',
    ruleConfig: { minMastered: 50 },
    xpReward: 150,
  },
];

async function ensureGlobalSense(prisma: PrismaClient, item: SeedVocabItem): Promise<string> {
  const normalizedTerm = item.term.trim().toLowerCase();

  let entry = await prisma.vocabularyEntry.findFirst({
    where: {
      ownerUserId: null,
      language: 'en',
      normalizedTerm,
      archivedAt: null,
    },
    include: {
      senses: {
        where: { archivedAt: null },
        orderBy: [{ senseOrder: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (!entry) {
    entry = await prisma.vocabularyEntry.create({
      data: {
        ownerUserId: null,
        term: item.term,
        normalizedTerm,
        language: 'en',
        ipa: item.ipa,
        visibility: 'GLOBAL',
        sourceNote: 'VocabStudy curated starter dataset',
        senses: {
          create: {
            senseOrder: 1,
            partOfSpeech: item.partOfSpeech,
            meaningVi: item.meaningVi,
            definitionEn: item.definitionEn,
            synonyms: item.synonyms,
            antonyms: item.antonyms,
            contentVersion: 1,
            examples: {
              create: item.examples.map((ex, idx) => ({
                position: idx + 1,
                sentenceEn: ex.sentenceEn,
                translationVi: ex.translationVi,
              })),
            },
          },
        },
      },
      include: {
        senses: {
          where: { archivedAt: null },
          orderBy: [{ senseOrder: 'asc' }, { id: 'asc' }],
        },
      },
    });
  }

  const firstSense = entry.senses[0];
  if (!firstSense) {
    const createdSense = await prisma.vocabularySense.create({
      data: {
        entryId: entry.id,
        senseOrder: 1,
        partOfSpeech: item.partOfSpeech,
        meaningVi: item.meaningVi,
        definitionEn: item.definitionEn,
        synonyms: item.synonyms,
        antonyms: item.antonyms,
        contentVersion: 1,
        examples: {
          create: item.examples.map((ex, idx) => ({
            position: idx + 1,
            sentenceEn: ex.sentenceEn,
            translationVi: ex.translationVi,
          })),
        },
      },
    });
    return createdSense.id;
  }

  return firstSense.id;
}

async function ensureOfficialDeck(
  prisma: PrismaClient,
  adminId: string,
  title: string,
  description: string,
  senseIds: string[],
): Promise<string> {
  let deck = await prisma.deck.findFirst({
    where: {
      kind: 'OFFICIAL',
      title,
      archivedAt: null,
    },
  });

  if (!deck) {
    deck = await prisma.deck.create({
      data: {
        ownerUserId: adminId,
        kind: 'OFFICIAL',
        title,
        description,
        visibility: 'PUBLIC',
        moderationStatus: 'ACTIVE',
        publishedAt: new Date(),
      },
    });
  }

  for (let i = 0; i < senseIds.length; i += 1) {
    const senseId = senseIds[i];
    await prisma.deckItem.upsert({
      where: {
        deckId_senseId: {
          deckId: deck.id,
          senseId,
        },
      },
      update: { position: i + 1 },
      create: {
        deckId: deck.id,
        senseId,
        position: i + 1,
      },
    });
  }

  return deck.id;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Refusing to run development seed in production (NODE_ENV=production). ' +
        'Admin/Demo accounts with dev credentials must never be seeded in production.',
    );
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to run prisma/seed.ts');
  }

  const adminDevPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@VocabStudy123!';
  const demoDevPassword = process.env.SEED_DEMO_PASSWORD ?? 'Demo@VocabStudy123!';

  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const now = new Date();

    // 1. Admin & Demo User
    const admin = await prisma.user.upsert({
      where: { email: 'admin@vocabstudy.local' },
      update: {},
      create: {
        email: 'admin@vocabstudy.local',
        displayName: 'VocabStudy Admin',
        passwordHash: hashPassword(adminDevPassword),
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerifiedAt: now,
        preferences: {
          create: {
            theme: 'NAVY',
            timezone: 'Asia/Ho_Chi_Minh',
            leaderboardVisible: false,
          },
        },
        stats: { create: {} },
      },
    });

    await prisma.user.upsert({
      where: { email: 'demo@vocabstudy.local' },
      update: {},
      create: {
        email: 'demo@vocabstudy.local',
        displayName: 'Demo Learner',
        passwordHash: hashPassword(demoDevPassword),
        role: 'USER',
        status: 'ACTIVE',
        emailVerifiedAt: now,
        preferences: {
          create: {
            theme: 'LIGHT',
            timezone: 'Asia/Ho_Chi_Minh',
            leaderboardVisible: true,
          },
        },
        stats: { create: {} },
      },
    });

    // 2. System Settings
    await prisma.systemSetting.upsert({
      where: { key: 'community.facebook_url' },
      update: { updatedById: admin.id },
      create: {
        key: 'community.facebook_url',
        value: 'https://www.facebook.com/vocabstudy.official',
        description: 'Liên kết trang Facebook cộng đồng chính thức của VocabStudy',
        updatedById: admin.id,
      },
    });

    // 3. Achievements
    for (const achievement of ACHIEVEMENTS) {
      await prisma.achievement.upsert({
        where: { code: achievement.code },
        update: {
          title: achievement.title,
          description: achievement.description,
          ruleKind: achievement.ruleKind,
          ruleConfig: achievement.ruleConfig,
          xpReward: achievement.xpReward,
          isActive: true,
        },
        create: achievement,
      });
    }

    // 4. GLOBAL Vocabulary Entries, Senses & Examples
    const educationSenseIds: string[] = [];
    for (const item of EDUCATION_WORDS) {
      educationSenseIds.push(await ensureGlobalSense(prisma, item));
    }

    const environmentSenseIds: string[] = [];
    for (const item of ENVIRONMENT_WORDS) {
      environmentSenseIds.push(await ensureGlobalSense(prisma, item));
    }

    // 5. OFFICIAL Decks (GLOBAL content only — complies with v1.6 Fix E)
    const educationDeckId = await ensureOfficialDeck(
      prisma,
      admin.id,
      'IELTS Academic — Education & Research',
      'Bộ từ vựng học thuật cốt lõi chủ đề giáo dục và nghiên cứu cho người ôn IELTS.',
      educationSenseIds,
    );

    const environmentDeckId = await ensureOfficialDeck(
      prisma,
      admin.id,
      'IELTS Academic — Environment & Sustainability',
      'Bộ từ vựng học thuật cốt lõi chủ đề môi trường và phát triển bền vững.',
      environmentSenseIds,
    );

    // 6. Published Learning Path linking the OFFICIAL decks
    const path = await prisma.learningPath.upsert({
      where: { slug: 'ielts-academic-foundation' },
      update: {
        title: 'Lộ trình IELTS Academic Foundation',
        description: 'Lộ trình nền tảng gồm các chủ đề học thuật xuất hiện thường xuyên trong IELTS.',
        category: 'IELTS',
        level: 'B1-B2',
        isPublished: true,
        publishedAt: now,
      },
      create: {
        slug: 'ielts-academic-foundation',
        title: 'Lộ trình IELTS Academic Foundation',
        description: 'Lộ trình nền tảng gồm các chủ đề học thuật xuất hiện thường xuyên trong IELTS.',
        category: 'IELTS',
        level: 'B1-B2',
        isPublished: true,
        publishedAt: now,
      },
    });

    await prisma.learningPathDeck.upsert({
      where: {
        pathId_deckId: { pathId: path.id, deckId: educationDeckId },
      },
      update: { position: 1 },
      create: { pathId: path.id, deckId: educationDeckId, position: 1 },
    });

    await prisma.learningPathDeck.upsert({
      where: {
        pathId_deckId: { pathId: path.id, deckId: environmentDeckId },
      },
      update: { position: 2 },
      create: { pathId: path.id, deckId: environmentDeckId, position: 2 },
    });

    console.log(
      'Seed completed: 2 users, 1 system setting, 5 achievements, 10 GLOBAL vocab words, 2 OFFICIAL decks, 1 published learning path.',
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exit(1);
});

