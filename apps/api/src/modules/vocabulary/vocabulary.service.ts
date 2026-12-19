import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { SrsState } from '../../../generated/prisma/enums';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CSV_MAX_DATA_ROWS,
  CSV_MAX_FILE_BYTES,
  CSV_MAX_REPORTED_ERRORS,
  type ExportCsvVocabularyRow,
  type ParsedCsvVocabularyRow,
  parseVocabularyCsvBuffer,
  serializeVocabularyToCsv,
} from './csv.util';
import type { CreateVocabularyEntryDto, SenseExampleInputDto } from './dto/create-vocabulary.dto';
import type {
  SaveVocabularyDto,
  UpdateVocabularyEntryDto,
  UpdateVocabularySenseDto,
} from './dto/update-vocabulary.dto';
import type {
  ExportCsvQueryDto,
  ListVocabularyQueryDto,
  LookupVocabularyQueryDto,
} from './dto/vocabulary-query.dto';
import type {
  CreateVocabularyResponseDto,
  ImportCsvErrorItemDto,
  ImportCsvResponseDto,
  LookupVocabularyResponseDto,
  SavedVocabularyResponseDto,
  VocabularyEntryDetailResponseDto,
  VocabularyListItemDto,
  VocabularyListResponseDto,
  VocabularySenseResponseDto,
} from './dto/vocabulary-response.dto';

const SMALLINT_MAX = 32767;

const ACTIVE_PUBLIC_DECK_WHERE: Prisma.DeckWhereInput = {
  visibility: 'PUBLIC',
  moderationStatus: 'ACTIVE',
  archivedAt: null,
  owner: { status: 'ACTIVE' },
};

@Injectable()
export class VocabularyService {
  constructor(private readonly prisma: PrismaService) {}

  async listVocabulary(
    userId: string,
    query: ListVocabularyQueryDto,
  ): Promise<VocabularyListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const normalizedSearch = query.search?.trim().toLowerCase();

    const srsFilter = this.buildSrsStateFilter(userId, query.srsState);
    const searchFilter: Prisma.VocabularySenseWhereInput | undefined = normalizedSearch
      ? {
          OR: [
            { entry: { normalizedTerm: { contains: normalizedSearch } } },
            { meaningVi: { contains: normalizedSearch, mode: 'insensitive' } },
            { definitionEn: { contains: normalizedSearch, mode: 'insensitive' } },
          ],
        }
      : undefined;

    if (query.scope === 'saved') {
      const savedAndClauses: Prisma.VocabularySenseWhereInput[] = [];
      if (srsFilter) {
        savedAndClauses.push(srsFilter);
      }
      if (searchFilter) {
        savedAndClauses.push(searchFilter);
      }

      const senseWhere: Prisma.VocabularySenseWhereInput = {
        archivedAt: null,
        entry: { archivedAt: null },
        OR: [
          { entry: { visibility: 'GLOBAL', ownerUserId: null } },
          { entry: { visibility: 'PRIVATE', ownerUserId: userId } },
          {
            entry: { visibility: 'PUBLIC', owner: { status: 'ACTIVE' } },
            deckItems: { some: { deck: ACTIVE_PUBLIC_DECK_WHERE } },
          },
        ],
        ...(query.partOfSpeech ? { partOfSpeech: query.partOfSpeech } : {}),
        ...(savedAndClauses.length > 0 ? { AND: savedAndClauses } : {}),
      };

      const where: Prisma.UserVocabularyWhereInput = {
        userId,
        sense: senseWhere,
      };

      const sortBy = query.sortBy ?? 'savedAt';
      const sortOrder = query.sortOrder ?? (sortBy === 'term' ? 'asc' : 'desc');
      let orderBy: Prisma.UserVocabularyOrderByWithRelationInput[];
      if (sortBy === 'term') {
        orderBy = [{ sense: { entry: { normalizedTerm: sortOrder } } }, { id: 'asc' }];
      } else if (sortBy === 'createdAt') {
        orderBy = [{ sense: { createdAt: sortOrder } }, { id: 'asc' }];
      } else {
        orderBy = [{ savedAt: sortOrder }, { id: 'asc' }];
      }

      const [rows, total] = await Promise.all([
        this.prisma.userVocabulary.findMany({
          where,
          orderBy,
          skip,
          take: limit,
          select: {
            personalNote: true,
            savedAt: true,
            sense: {
              select: this.buildSenseListSelect(userId),
            },
          },
        }),
        this.prisma.userVocabulary.count({ where }),
      ]);

      const items: VocabularyListItemDto[] = rows.map((row) =>
        this.mapSenseToListItem(userId, row.sense, {
          isSaved: true,
          personalNote: row.personalNote,
          savedAt: row.savedAt,
        }),
      );

      return {
        items,
        meta: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    }

    const entryScopeFilter: Prisma.VocabularyEntryWhereInput =
      query.scope === 'mine'
        ? { ownerUserId: userId, visibility: 'PRIVATE', archivedAt: null }
        : { visibility: 'GLOBAL', ownerUserId: null, archivedAt: null };

    const andClauses: Prisma.VocabularySenseWhereInput[] = [];
    if (srsFilter) {
      andClauses.push(srsFilter);
    }
    if (searchFilter) {
      andClauses.push(searchFilter);
    }

    const where: Prisma.VocabularySenseWhereInput = {
      archivedAt: null,
      entry: entryScopeFilter,
      ...(query.partOfSpeech ? { partOfSpeech: query.partOfSpeech } : {}),
      ...(andClauses.length > 0 ? { AND: andClauses } : {}),
    };

    const sortBy = query.sortBy === 'term' ? 'term' : 'createdAt';
    const sortOrder = query.sortOrder ?? (sortBy === 'term' ? 'asc' : 'desc');
    const orderBy: Prisma.VocabularySenseOrderByWithRelationInput[] =
      sortBy === 'term'
        ? [{ entry: { normalizedTerm: sortOrder } }, { senseOrder: 'asc' }, { id: 'asc' }]
        : [{ createdAt: sortOrder }, { id: 'asc' }];

    const [senses, total] = await Promise.all([
      this.prisma.vocabularySense.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: {
          ...this.buildSenseListSelect(userId),
          savedBy: {
            where: { userId },
            select: { personalNote: true, savedAt: true },
            take: 1,
          },
        },
      }),
      this.prisma.vocabularySense.count({ where }),
    ]);

    const items: VocabularyListItemDto[] = senses.map((sense) => {
      const saved = sense.savedBy[0];
      return this.mapSenseToListItem(userId, sense, {
        isSaved: Boolean(saved),
        personalNote: saved?.personalNote ?? null,
        savedAt: saved?.savedAt ?? null,
      });
    });

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async lookup(
    user: AuthUser | undefined,
    query: LookupVocabularyQueryDto,
  ): Promise<LookupVocabularyResponseDto> {
    const normalizedQuery = query.q.trim().toLowerCase();
    const limit = query.limit ?? 10;
    const escaped = this.escapeSqlLikePattern(normalizedQuery);
    const containsPattern = `%${escaped}%`;
    const prefixPattern = `${escaped}%`;

    // Rank exact -> prefix -> substring + pg_trgm similarity inside PostgreSQL BEFORE LIMIT
    // so an exact match is never truncated out when many substring matches precede it alphabetically.
    const matchedRows = user
      ? await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT ve.id
          FROM vocabulary_entries ve
          WHERE ve.archived_at IS NULL
            AND ve.language = ${query.language}
            AND ve.normalized_term LIKE ${containsPattern} ESCAPE '!'
            AND (
              (ve.visibility = 'GLOBAL' AND ve.owner_user_id IS NULL)
              OR (ve.visibility = 'PRIVATE' AND ve.owner_user_id = ${user.id}::uuid)
            )
            AND EXISTS (
              SELECT 1 FROM vocabulary_senses vs
              WHERE vs.entry_id = ve.id AND vs.archived_at IS NULL
            )
          ORDER BY
            CASE
              WHEN ve.normalized_term = ${normalizedQuery} THEN 0
              WHEN ve.normalized_term LIKE ${prefixPattern} ESCAPE '!' THEN 1
              ELSE 2
            END ASC,
            similarity(ve.normalized_term, ${normalizedQuery}) DESC,
            CASE WHEN ve.visibility = 'GLOBAL' THEN 0 ELSE 1 END ASC,
            ve.normalized_term ASC,
            ve.id ASC
          LIMIT ${limit}
        `
      : await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT ve.id
          FROM vocabulary_entries ve
          WHERE ve.archived_at IS NULL
            AND ve.language = ${query.language}
            AND ve.normalized_term LIKE ${containsPattern} ESCAPE '!'
            AND ve.visibility = 'GLOBAL'
            AND ve.owner_user_id IS NULL
            AND EXISTS (
              SELECT 1 FROM vocabulary_senses vs
              WHERE vs.entry_id = ve.id AND vs.archived_at IS NULL
            )
          ORDER BY
            CASE
              WHEN ve.normalized_term = ${normalizedQuery} THEN 0
              WHEN ve.normalized_term LIKE ${prefixPattern} ESCAPE '!' THEN 1
              ELSE 2
            END ASC,
            similarity(ve.normalized_term, ${normalizedQuery}) DESC,
            ve.normalized_term ASC,
            ve.id ASC
          LIMIT ${limit}
        `;

    if (matchedRows.length === 0) {
      return {
        query: query.q.trim(),
        items: [],
      };
    }

    const orderedIds = matchedRows.map((row) => row.id);
    const entries = await this.prisma.vocabularyEntry.findMany({
      where: { id: { in: orderedIds } },
      select: this.buildEntryDetailSelect(user?.id, false),
    });
    const entryById = new Map(entries.map((entry) => [entry.id, entry]));

    const orderedItems: VocabularyEntryDetailResponseDto[] = [];
    for (const id of orderedIds) {
      const entry = entryById.get(id);
      if (entry) {
        orderedItems.push(this.mapEntryDetail(user?.id, entry));
      }
    }

    return {
      query: query.q.trim(),
      items: orderedItems,
    };
  }

  async getEntryDetail(
    user: AuthUser | undefined,
    entryId: string,
  ): Promise<VocabularyEntryDetailResponseDto> {
    const header = await this.prisma.vocabularyEntry.findUnique({
      where: { id: entryId },
      select: {
        id: true,
        visibility: true,
        ownerUserId: true,
        archivedAt: true,
        owner: { select: { status: true } },
      },
    });

    if (!header || header.archivedAt !== null) {
      throw new NotFoundException('Không tìm thấy mục từ vựng');
    }

    const canRead =
      header.visibility === 'GLOBAL' ||
      (header.visibility === 'PRIVATE' && Boolean(user && header.ownerUserId === user.id)) ||
      (header.visibility === 'PUBLIC' && header.owner?.status === 'ACTIVE');

    if (!canRead) {
      throw new NotFoundException('Không tìm thấy mục từ vựng');
    }

    const activePublicOnly = header.visibility === 'PUBLIC';
    const entry = await this.prisma.vocabularyEntry.findUnique({
      where: { id: entryId },
      select: this.buildEntryDetailSelect(user?.id, activePublicOnly),
    });

    if (!entry || (activePublicOnly && entry.senses.length === 0)) {
      throw new NotFoundException('Không tìm thấy mục từ vựng');
    }

    return this.mapEntryDetail(user?.id, entry);
  }

  async createEntry(
    userId: string,
    dto: CreateVocabularyEntryDto,
  ): Promise<CreateVocabularyResponseDto> {
    const term = dto.term.trim();
    const normalizedTerm = term.toLowerCase();
    const language = (dto.language ?? 'en').trim().toLowerCase();
    const audioUrl = this.validateOptionalHttpsUrl(dto.audioUrl, 'audioUrl');

    const meaningVi = dto.sense.meaningVi ?? null;
    const definitionEn = dto.sense.definitionEn ?? null;
    if (!meaningVi && !definitionEn) {
      throw new BadRequestException('Cần cung cấp ít nhất meaningVi hoặc definitionEn');
    }

    const synonyms = this.sanitizeStringList(dto.sense.synonyms);
    const antonyms = this.sanitizeStringList(dto.sense.antonyms);
    const examples = this.normalizeExampleInputs(dto.sense.examples);

    const txResult = await this.prisma.$transaction(async (tx) => {
      // Lock destination deck row FIRST if deckId is provided (same lock order as publish/republish).
      if (dto.deckId) {
        await this.lockAndValidateOwnedPrivateSourceDeck(tx, dto.deckId, userId);
      }

      // Serialize creation/reuse of the same (user, language, normalizedTerm) PRIVATE entry.
      const lockKey = `vocab-entry|${userId}|${language}|${normalizedTerm}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      let entry = await tx.vocabularyEntry.findFirst({
        where: {
          ownerUserId: userId,
          language,
          normalizedTerm,
          visibility: 'PRIVATE',
          archivedAt: null,
        },
        select: { id: true, ipa: true, audioUrl: true, sourceNote: true },
      });

      if (!entry) {
        entry = await tx.vocabularyEntry.create({
          data: {
            ownerUserId: userId,
            term,
            normalizedTerm,
            language,
            ipa: dto.ipa ?? null,
            audioUrl: audioUrl ?? null,
            visibility: 'PRIVATE',
            sourceNote: dto.sourceNote ?? null,
          },
          select: { id: true, ipa: true, audioUrl: true, sourceNote: true },
        });
      } else {
        // Fill missing metadata on an existing entry without clobbering existing values.
        const fillData: Prisma.VocabularyEntryUpdateInput = {};
        if (!entry.ipa && dto.ipa) fillData.ipa = dto.ipa;
        if (!entry.audioUrl && audioUrl) fillData.audioUrl = audioUrl;
        if (!entry.sourceNote && dto.sourceNote) fillData.sourceNote = dto.sourceNote;
        if (Object.keys(fillData).length > 0) {
          await tx.vocabularyEntry.update({ where: { id: entry.id }, data: fillData });
        }
      }

      const maxSenseOrder = await tx.vocabularySense.aggregate({
        where: { entryId: entry.id },
        _max: { senseOrder: true },
      });
      const nextSenseOrder = (maxSenseOrder._max.senseOrder ?? 0) + 1;
      if (nextSenseOrder > SMALLINT_MAX) {
        throw new ConflictException('Mục từ đã đạt số lượng nghĩa tối đa');
      }

      const sense = await tx.vocabularySense.create({
        data: {
          entryId: entry.id,
          senseOrder: nextSenseOrder,
          partOfSpeech: dto.sense.partOfSpeech ?? null,
          meaningVi,
          definitionEn,
          synonyms,
          antonyms,
          examples:
            examples.length > 0
              ? {
                  create: examples.map((ex, idx) => ({
                    position: ex.position ?? idx + 1,
                    sentenceEn: ex.sentenceEn,
                    translationVi: ex.translationVi,
                  })),
                }
              : undefined,
        },
        select: { id: true },
      });

      await tx.userVocabulary.upsert({
        where: { userId_senseId: { userId, senseId: sense.id } },
        create: {
          userId,
          senseId: sense.id,
          personalNote: dto.personalNote ?? null,
        },
        update: {
          personalNote: dto.personalNote ?? null,
        },
      });

      let deckItemId: string | null = null;
      if (dto.deckId) {
        const maxPos = await tx.deckItem.aggregate({
          where: { deckId: dto.deckId },
          _max: { position: true },
        });
        const deckItem = await tx.deckItem.create({
          data: {
            deckId: dto.deckId,
            senseId: sense.id,
            position: (maxPos._max.position ?? 0) + 1,
          },
          select: { id: true },
        });
        deckItemId = deckItem.id;
      }

      return { entryId: entry.id, senseId: sense.id, deckItemId };
    });

    const fullEntry = await this.getEntryDetail({ id: userId } as AuthUser, txResult.entryId);
    const createdSense = fullEntry.senses.find((s) => s.id === txResult.senseId)!;

    return {
      entry: fullEntry,
      createdSense,
      deckItemId: txResult.deckItemId,
    };
  }

  async updateEntry(
    userId: string,
    entryId: string,
    dto: UpdateVocabularyEntryDto,
  ): Promise<VocabularyEntryDetailResponseDto> {
    if (
      dto.term === undefined &&
      dto.ipa === undefined &&
      dto.audioUrl === undefined &&
      dto.sourceNote === undefined
    ) {
      throw new BadRequestException('Cần cung cấp ít nhất một trường để cập nhật mục từ');
    }

    const validatedAudioUrl =
      dto.audioUrl !== undefined
        ? this.validateOptionalHttpsUrl(dto.audioUrl, 'audioUrl')
        : undefined;

    await this.prisma.$transaction(async (tx) => {
      // Lock any owned decks referencing this entry FIRST (consistent deadlock-free order).
      await tx.$executeRaw`
        SELECT d.id
        FROM decks d
        WHERE d.owner_user_id = ${userId}::uuid
          AND EXISTS (
            SELECT 1
            FROM deck_items di
            JOIN vocabulary_senses vs ON vs.id = di.sense_id
            WHERE di.deck_id = d.id AND vs.entry_id = ${entryId}::uuid
          )
        ORDER BY d.id ASC
        FOR UPDATE
      `;

      await tx.$executeRaw`
        SELECT id FROM vocabulary_entries WHERE id = ${entryId}::uuid FOR UPDATE
      `;

      const entry = await tx.vocabularyEntry.findUnique({
        where: { id: entryId },
        select: {
          id: true,
          ownerUserId: true,
          visibility: true,
          language: true,
          normalizedTerm: true,
          archivedAt: true,
        },
      });

      if (!entry || entry.archivedAt !== null) {
        throw new NotFoundException('Không tìm thấy mục từ vựng');
      }

      if (entry.visibility !== 'PRIVATE') {
        throw new ForbiddenException(
          'Chỉ được chỉnh sửa từ vựng cá nhân (PRIVATE); từ GLOBAL và snapshot PUBLIC là bất biến',
        );
      }

      if (entry.ownerUserId !== userId) {
        throw new ForbiddenException('Bạn không có quyền chỉnh sửa từ vựng của người khác');
      }

      const updateData: Prisma.VocabularyEntryUpdateInput = {};
      if (dto.term !== undefined) {
        const trimmedTerm = dto.term.trim();
        const nextNormalized = trimmedTerm.toLowerCase();
        if (nextNormalized !== entry.normalizedTerm) {
          const lockKey = `vocab-entry|${userId}|${entry.language}|${nextNormalized}`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
        }
        updateData.term = trimmedTerm;
        updateData.normalizedTerm = nextNormalized;
      }
      if (dto.ipa !== undefined) {
        updateData.ipa = dto.ipa;
      }
      if (validatedAudioUrl !== undefined) {
        updateData.audioUrl = validatedAudioUrl;
      }
      if (dto.sourceNote !== undefined) {
        updateData.sourceNote = dto.sourceNote;
      }

      try {
        await tx.vocabularyEntry.update({
          where: { id: entryId },
          data: updateData,
          select: { id: true },
        });
      } catch (error) {
        if (this.isPrismaUniqueViolation(error)) {
          throw new ConflictException('Bạn đã có một mục từ PRIVATE khác với từ khóa này');
        }
        throw error;
      }
    });

    return this.getEntryDetail({ id: userId } as AuthUser, entryId);
  }

  async updateSense(
    userId: string,
    senseId: string,
    dto: UpdateVocabularySenseDto,
  ): Promise<VocabularySenseResponseDto> {
    if (
      dto.partOfSpeech === undefined &&
      dto.meaningVi === undefined &&
      dto.definitionEn === undefined &&
      dto.synonyms === undefined &&
      dto.antonyms === undefined &&
      dto.examples === undefined
    ) {
      throw new BadRequestException('Cần cung cấp ít nhất một trường để cập nhật nghĩa từ');
    }

    const sanitizedSynonyms =
      dto.synonyms !== undefined ? this.sanitizeStringList(dto.synonyms) : undefined;
    const sanitizedAntonyms =
      dto.antonyms !== undefined ? this.sanitizeStringList(dto.antonyms) : undefined;
    const normalizedExamples =
      dto.examples !== undefined ? this.normalizeExampleInputs(dto.examples) : undefined;

    const updatedSense = await this.prisma.$transaction(async (tx) => {
      // SERVICE_RULES.md Section A: lock referencing PRIVATE decks FIRST (ORDER BY id FOR UPDATE)
      // so sense/example edits serialize cleanly with publish/republish without deadlocks.
      await tx.$executeRaw`
        SELECT d.id
        FROM decks d
        WHERE d.owner_user_id = ${userId}::uuid
          AND EXISTS (
            SELECT 1 FROM deck_items di
            WHERE di.deck_id = d.id AND di.sense_id = ${senseId}::uuid
          )
        ORDER BY d.id ASC
        FOR UPDATE
      `;

      await tx.$executeRaw`
        SELECT id FROM vocabulary_senses WHERE id = ${senseId}::uuid FOR UPDATE
      `;

      const sense = await tx.vocabularySense.findUnique({
        where: { id: senseId },
        select: {
          id: true,
          archivedAt: true,
          meaningVi: true,
          definitionEn: true,
          entry: {
            select: {
              id: true,
              ownerUserId: true,
              visibility: true,
              archivedAt: true,
            },
          },
        },
      });

      if (!sense || sense.archivedAt !== null || sense.entry.archivedAt !== null) {
        throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
      }

      if (sense.entry.visibility !== 'PRIVATE') {
        throw new ForbiddenException(
          'Chỉ được chỉnh sửa nghĩa từ cá nhân (PRIVATE); từ GLOBAL và snapshot PUBLIC là bất biến',
        );
      }

      if (sense.entry.ownerUserId !== userId) {
        throw new ForbiddenException('Bạn không có quyền chỉnh sửa nghĩa từ của người khác');
      }

      const nextMeaningVi = dto.meaningVi !== undefined ? dto.meaningVi : sense.meaningVi;
      const nextDefinitionEn =
        dto.definitionEn !== undefined ? dto.definitionEn : sense.definitionEn;

      if (!nextMeaningVi?.trim() && !nextDefinitionEn?.trim()) {
        throw new BadRequestException('Nghĩa từ phải giữ lại ít nhất meaningVi hoặc definitionEn');
      }

      const updateData: Prisma.VocabularySenseUpdateInput = {
        contentVersion: { increment: 1 },
      };
      if (dto.partOfSpeech !== undefined) updateData.partOfSpeech = dto.partOfSpeech;
      if (dto.meaningVi !== undefined) updateData.meaningVi = dto.meaningVi;
      if (dto.definitionEn !== undefined) updateData.definitionEn = dto.definitionEn;
      if (sanitizedSynonyms !== undefined) updateData.synonyms = sanitizedSynonyms;
      if (sanitizedAntonyms !== undefined) updateData.antonyms = sanitizedAntonyms;

      await tx.vocabularySense.update({
        where: { id: senseId },
        data: updateData,
        select: { id: true },
      });

      if (normalizedExamples !== undefined) {
        await tx.senseExample.deleteMany({ where: { senseId } });
        if (normalizedExamples.length > 0) {
          await tx.senseExample.createMany({
            data: normalizedExamples.map((ex, idx) => ({
              id: randomUUID(),
              senseId,
              position: ex.position ?? idx + 1,
              sentenceEn: ex.sentenceEn,
              translationVi: ex.translationVi,
            })),
          });
        }
      }

      return tx.vocabularySense.findUniqueOrThrow({
        where: { id: senseId },
        select: {
          id: true,
          senseOrder: true,
          partOfSpeech: true,
          meaningVi: true,
          definitionEn: true,
          synonyms: true,
          antonyms: true,
          contentVersion: true,
          examples: {
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { id: true, position: true, sentenceEn: true, translationVi: true },
          },
          savedBy: {
            where: { userId },
            select: { personalNote: true },
            take: 1,
          },
          wordProgress: {
            where: { userId },
            select: { state: true },
            take: 1,
          },
        },
      });
    });

    return {
      id: updatedSense.id,
      senseOrder: updatedSense.senseOrder,
      partOfSpeech: updatedSense.partOfSpeech,
      meaningVi: updatedSense.meaningVi,
      definitionEn: updatedSense.definitionEn,
      synonyms: updatedSense.synonyms,
      antonyms: updatedSense.antonyms,
      contentVersion: updatedSense.contentVersion,
      examples: updatedSense.examples,
      isSaved: updatedSense.savedBy.length > 0,
      personalNote: updatedSense.savedBy[0]?.personalNote ?? null,
      srsState: updatedSense.wordProgress[0]?.state ?? 'NEW',
    };
  }

  async archiveSense(userId: string, senseId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        SELECT d.id
        FROM decks d
        WHERE d.owner_user_id = ${userId}::uuid
          AND EXISTS (
            SELECT 1 FROM deck_items di
            WHERE di.deck_id = d.id AND di.sense_id = ${senseId}::uuid
          )
        ORDER BY d.id ASC
        FOR UPDATE
      `;

      await tx.$executeRaw`
        SELECT id FROM vocabulary_senses WHERE id = ${senseId}::uuid FOR UPDATE
      `;

      const sense = await tx.vocabularySense.findUnique({
        where: { id: senseId },
        select: {
          id: true,
          entryId: true,
          archivedAt: true,
          entry: {
            select: {
              id: true,
              ownerUserId: true,
              visibility: true,
            },
          },
        },
      });

      if (!sense) {
        throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
      }

      if (sense.entry.visibility !== 'PRIVATE') {
        throw new ForbiddenException(
          'Chỉ được lưu trữ (archive) từ vựng cá nhân (PRIVATE); từ GLOBAL và snapshot PUBLIC là bất biến',
        );
      }

      if (sense.entry.ownerUserId !== userId) {
        throw new ForbiddenException('Bạn không có quyền xóa/lưu trữ từ vựng của người khác');
      }

      if (sense.archivedAt !== null) {
        return;
      }

      const now = new Date();
      await tx.vocabularySense.update({
        where: { id: senseId },
        data: { archivedAt: now },
      });

      // Detach the archived sense from the owner's active PRIVATE source decks so publishing
      // those source decks does not fail on archived senses (never touches PUBLIC snapshots or history).
      await tx.deckItem.deleteMany({
        where: {
          senseId,
          deck: {
            ownerUserId: userId,
            visibility: 'PRIVATE',
            isPublicationSnapshot: false,
            archivedAt: null,
          },
        },
      });

      const remainingActiveSenses = await tx.vocabularySense.count({
        where: { entryId: sense.entryId, archivedAt: null },
      });
      if (remainingActiveSenses === 0) {
        await tx.vocabularyEntry.updateMany({
          where: { id: sense.entryId, archivedAt: null },
          data: { archivedAt: now },
        });
      }
    });
  }

  async saveVocabulary(
    userId: string,
    senseId: string,
    dto: SaveVocabularyDto,
  ): Promise<SavedVocabularyResponseDto> {
    const sense = await this.prisma.vocabularySense.findUnique({
      where: { id: senseId },
      select: {
        id: true,
        entryId: true,
        archivedAt: true,
        entry: {
          select: {
            visibility: true,
            ownerUserId: true,
            archivedAt: true,
            owner: { select: { status: true } },
          },
        },
        deckItems: {
          where: { deck: ACTIVE_PUBLIC_DECK_WHERE },
          select: { id: true },
          take: 1,
        },
      },
    });

    if (!sense || sense.archivedAt !== null || sense.entry.archivedAt !== null) {
      throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
    }

    const canAccess =
      sense.entry.visibility === 'GLOBAL' ||
      (sense.entry.visibility === 'PRIVATE' && sense.entry.ownerUserId === userId) ||
      (sense.entry.visibility === 'PUBLIC' &&
        sense.entry.owner?.status === 'ACTIVE' &&
        sense.deckItems.length > 0);

    if (!canAccess) {
      throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
    }

    const saved = await this.prisma.userVocabulary.upsert({
      where: { userId_senseId: { userId, senseId } },
      create: {
        userId,
        senseId,
        personalNote: dto.personalNote ?? null,
      },
      update: {
        ...(dto.personalNote !== undefined ? { personalNote: dto.personalNote } : {}),
      },
      select: {
        id: true,
        senseId: true,
        personalNote: true,
        savedAt: true,
        updatedAt: true,
      },
    });

    return {
      id: saved.id,
      senseId: saved.senseId,
      entryId: sense.entryId,
      personalNote: saved.personalNote,
      savedAt: saved.savedAt,
      updatedAt: saved.updatedAt,
    };
  }

  async unsaveVocabulary(userId: string, senseId: string): Promise<void> {
    // Only deletes the saved bookmark row; SRS progress (user_word_progress) and review_logs stay intact.
    await this.prisma.userVocabulary.deleteMany({
      where: { userId, senseId },
    });
  }

  async importCsv(
    userId: string,
    fileBuffer: Buffer,
    deckId?: string,
  ): Promise<ImportCsvResponseDto> {
    if (fileBuffer.length === 0) {
      throw new BadRequestException('Tệp CSV không được để trống');
    }
    if (fileBuffer.length > CSV_MAX_FILE_BYTES) {
      throw new BadRequestException('Tệp CSV vượt quá dung lượng tối đa 2 MB');
    }

    // Pre-validate deckId access before parsing rows so invalid deck fails fast.
    if (deckId) {
      await this.assertOwnedPrivateSourceDeckExists(deckId, userId);
    }

    let parsedRows: ParsedCsvVocabularyRow[];
    try {
      const parsed = parseVocabularyCsvBuffer(fileBuffer);
      parsedRows = parsed.rows;
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      switch (code) {
        case 'EMPTY_FILE':
          throw new BadRequestException('Tệp CSV không có dữ liệu');
        case 'INVALID_UTF8_BINARY':
        case 'INVALID_UTF8_ENCODING':
          throw new BadRequestException('Tệp CSV bắt buộc sử dụng bảng mã UTF-8 hợp lệ');
        case 'MISSING_TERM_HEADER':
          throw new BadRequestException(
            'Tệp CSV thiếu cột tiêu đề bắt buộc "term" (chuẩn: term,ipa,partOfSpeech,meaningVi,definitionEn,exampleEn,exampleVi,personalNote)',
          );
        case 'TOO_MANY_ROWS':
          throw new BadRequestException(
            `Tệp CSV vượt quá giới hạn tối đa ${CSV_MAX_DATA_ROWS} dòng dữ liệu`,
          );
        case 'UNTERMINATED_QUOTE':
          throw new BadRequestException('Cú pháp CSV không hợp lệ (thiếu dấu ngoặc kép đóng)');
        default:
          throw new BadRequestException('Không thể đọc tệp CSV');
      }
    }

    const errors: ImportCsvErrorItemDto[] = [];
    let failedCount = 0;
    let skippedDuplicatesCount = 0;

    const recordError = (rowNumber: number, reason: string, term?: string) => {
      failedCount += 1;
      if (errors.length < CSV_MAX_REPORTED_ERRORS) {
        errors.push({ rowNumber, ...(term ? { term } : {}), reason });
      }
    };

    interface ValidatedImportRow {
      rowNumber: number;
      term: string;
      normalizedTerm: string;
      ipa: string | null;
      partOfSpeech: string | null;
      meaningVi: string | null;
      definitionEn: string | null;
      exampleEn: string | null;
      exampleVi: string | null;
      personalNote: string | null;
      dedupeKey: string;
    }

    const validRows: ValidatedImportRow[] = [];
    const seenInFile = new Set<string>();

    for (const row of parsedRows) {
      const validationError = this.validateCsvRow(row);
      if (validationError) {
        recordError(row.rowNumber, validationError, row.term || undefined);
        continue;
      }

      const normalizedTerm = row.term.toLowerCase();
      const dedupeKey = this.buildSenseDedupeKey(
        normalizedTerm,
        row.partOfSpeech,
        row.meaningVi,
        row.definitionEn,
      );

      if (seenInFile.has(dedupeKey)) {
        skippedDuplicatesCount += 1;
        continue;
      }
      seenInFile.add(dedupeKey);

      validRows.push({
        rowNumber: row.rowNumber,
        term: row.term,
        normalizedTerm,
        ipa: row.ipa,
        partOfSpeech: row.partOfSpeech,
        meaningVi: row.meaningVi,
        definitionEn: row.definitionEn,
        exampleEn: row.exampleEn,
        exampleVi: row.exampleVi,
        personalNote: row.personalNote,
        dedupeKey,
      });
    }

    if (validRows.length === 0) {
      return {
        importedCount: 0,
        skippedDuplicatesCount,
        failedCount,
        errors,
      };
    }

    const uniqueNormalizedTerms = Array.from(
      new Set(validRows.map((r) => r.normalizedTerm)),
    ).sort();

    const importStats = await this.prisma.$transaction(
      async (tx) => {
        if (deckId) {
          await this.lockAndValidateOwnedPrivateSourceDeck(tx, deckId, userId);
        }

        // Acquire the same per-(user, language, normalizedTerm) advisory locks used by createEntry
        // in deterministic ascending order to serialize cleanly with concurrent creates/imports.
        for (const normalizedTerm of uniqueNormalizedTerms) {
          const lockKey = `vocab-entry|${userId}|en|${normalizedTerm}`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
        }

        // Fetch existing active PRIVATE entries & senses for this user matching imported terms.
        const existingEntries = await tx.vocabularyEntry.findMany({
          where: {
            ownerUserId: userId,
            language: 'en',
            visibility: 'PRIVATE',
            archivedAt: null,
            normalizedTerm: { in: uniqueNormalizedTerms },
          },
          select: {
            id: true,
            normalizedTerm: true,
            senses: {
              where: { archivedAt: null },
              select: {
                partOfSpeech: true,
                meaningVi: true,
                definitionEn: true,
              },
            },
          },
        });

        const entryIdByTerm = new Map<string, string>();
        const existingDedupeKeys = new Set<string>();
        for (const entry of existingEntries) {
          entryIdByTerm.set(entry.normalizedTerm, entry.id);
          for (const sense of entry.senses) {
            existingDedupeKeys.add(
              this.buildSenseDedupeKey(
                entry.normalizedTerm,
                sense.partOfSpeech,
                sense.meaningVi,
                sense.definitionEn,
              ),
            );
          }
        }

        // Compute current max senseOrder per existing entry (including archived senses to avoid collisions).
        const existingEntryIds = Array.from(entryIdByTerm.values());
        const nextSenseOrderByEntryId = new Map<string, number>();
        if (existingEntryIds.length > 0) {
          const grouped = await tx.vocabularySense.groupBy({
            by: ['entryId'],
            where: { entryId: { in: existingEntryIds } },
            _max: { senseOrder: true },
          });
          for (const g of grouped) {
            nextSenseOrderByEntryId.set(g.entryId, (g._max.senseOrder ?? 0) + 1);
          }
        }

        let nextDeckPosition = 1;
        if (deckId) {
          const agg = await tx.deckItem.aggregate({
            where: { deckId },
            _max: { position: true },
          });
          nextDeckPosition = (agg._max.position ?? 0) + 1;
        }

        const newEntries: Prisma.VocabularyEntryCreateManyInput[] = [];
        const newSenses: Prisma.VocabularySenseCreateManyInput[] = [];
        const newExamples: Prisma.SenseExampleCreateManyInput[] = [];
        const newSavedRows: Prisma.UserVocabularyCreateManyInput[] = [];
        const newDeckItems: Prisma.DeckItemCreateManyInput[] = [];
        let skippedExisting = 0;

        for (const row of validRows) {
          if (existingDedupeKeys.has(row.dedupeKey)) {
            skippedExisting += 1;
            continue;
          }
          existingDedupeKeys.add(row.dedupeKey);

          let entryId = entryIdByTerm.get(row.normalizedTerm);
          if (!entryId) {
            entryId = randomUUID();
            entryIdByTerm.set(row.normalizedTerm, entryId);
            nextSenseOrderByEntryId.set(entryId, 1);
            newEntries.push({
              id: entryId,
              ownerUserId: userId,
              term: row.term,
              normalizedTerm: row.normalizedTerm,
              language: 'en',
              ipa: row.ipa,
              visibility: 'PRIVATE',
            });
          }

          const senseOrder = nextSenseOrderByEntryId.get(entryId) ?? 1;
          if (senseOrder > SMALLINT_MAX) {
            recordError(row.rowNumber, 'Mục từ đã đạt số lượng nghĩa tối đa', row.term);
            continue;
          }
          nextSenseOrderByEntryId.set(entryId, senseOrder + 1);

          const senseId = randomUUID();
          newSenses.push({
            id: senseId,
            entryId,
            senseOrder,
            partOfSpeech: row.partOfSpeech,
            meaningVi: row.meaningVi,
            definitionEn: row.definitionEn,
            synonyms: [],
            antonyms: [],
          });

          if (row.exampleEn) {
            newExamples.push({
              id: randomUUID(),
              senseId,
              position: 1,
              sentenceEn: row.exampleEn,
              translationVi: row.exampleVi,
            });
          }

          newSavedRows.push({
            id: randomUUID(),
            userId,
            senseId,
            personalNote: row.personalNote,
          });

          if (deckId) {
            newDeckItems.push({
              id: randomUUID(),
              deckId,
              senseId,
              position: nextDeckPosition,
            });
            nextDeckPosition += 1;
          }
        }

        if (newEntries.length > 0) {
          await tx.vocabularyEntry.createMany({ data: newEntries });
        }
        if (newSenses.length > 0) {
          await tx.vocabularySense.createMany({ data: newSenses });
        }
        if (newExamples.length > 0) {
          await tx.senseExample.createMany({ data: newExamples });
        }
        if (newSavedRows.length > 0) {
          await tx.userVocabulary.createMany({ data: newSavedRows, skipDuplicates: true });
        }
        if (newDeckItems.length > 0) {
          await tx.deckItem.createMany({ data: newDeckItems, skipDuplicates: true });
        }

        return {
          importedCount: newSenses.length,
          skippedExisting,
        };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );

    return {
      importedCount: importStats.importedCount,
      skippedDuplicatesCount: skippedDuplicatesCount + importStats.skippedExisting,
      failedCount,
      errors,
    };
  }

  async exportCsv(userId: string, query: ExportCsvQueryDto): Promise<string> {
    const rows: ExportCsvVocabularyRow[] = [];

    if (query.deckId) {
      const deck = await this.prisma.deck.findUnique({
        where: { id: query.deckId },
        select: {
          id: true,
          ownerUserId: true,
          visibility: true,
          moderationStatus: true,
          archivedAt: true,
          owner: { select: { status: true } },
        },
      });

      const canReadDeck =
        deck &&
        deck.archivedAt === null &&
        deck.moderationStatus === 'ACTIVE' &&
        (deck.ownerUserId === userId ||
          (deck.visibility === 'PUBLIC' && deck.owner.status === 'ACTIVE'));

      if (!canReadDeck) {
        throw new NotFoundException('Không tìm thấy bộ từ vựng');
      }

      const items = await this.prisma.deckItem.findMany({
        where: {
          deckId: query.deckId,
          sense: {
            archivedAt: null,
            entry: { archivedAt: null },
          },
        },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          sense: {
            select: {
              partOfSpeech: true,
              meaningVi: true,
              definitionEn: true,
              entry: { select: { term: true, ipa: true } },
              examples: {
                orderBy: [{ position: 'asc' }, { id: 'asc' }],
                take: 1,
                select: { sentenceEn: true, translationVi: true },
              },
              savedBy: {
                where: { userId },
                take: 1,
                select: { personalNote: true },
              },
            },
          },
        },
      });

      for (const item of items) {
        rows.push({
          term: item.sense.entry.term,
          ipa: item.sense.entry.ipa,
          partOfSpeech: item.sense.partOfSpeech,
          meaningVi: item.sense.meaningVi,
          definitionEn: item.sense.definitionEn,
          exampleEn: item.sense.examples[0]?.sentenceEn ?? null,
          exampleVi: item.sense.examples[0]?.translationVi ?? null,
          personalNote: item.sense.savedBy[0]?.personalNote ?? null,
        });
      }

      return serializeVocabularyToCsv(rows);
    }

    const senses = await this.prisma.vocabularySense.findMany({
      where: {
        archivedAt: null,
        entry: { archivedAt: null },
        OR: [
          {
            savedBy: { some: { userId } },
            OR: [
              { entry: { visibility: 'GLOBAL', ownerUserId: null } },
              { entry: { visibility: 'PRIVATE', ownerUserId: userId } },
              {
                entry: { visibility: 'PUBLIC', owner: { status: 'ACTIVE' } },
                deckItems: { some: { deck: ACTIVE_PUBLIC_DECK_WHERE } },
              },
            ],
          },
          {
            entry: { ownerUserId: userId, visibility: 'PRIVATE', archivedAt: null },
          },
        ],
      },
      orderBy: [{ entry: { normalizedTerm: 'asc' } }, { senseOrder: 'asc' }, { id: 'asc' }],
      select: {
        partOfSpeech: true,
        meaningVi: true,
        definitionEn: true,
        entry: { select: { term: true, ipa: true } },
        examples: {
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          take: 1,
          select: { sentenceEn: true, translationVi: true },
        },
        savedBy: {
          where: { userId },
          take: 1,
          select: { personalNote: true },
        },
      },
    });

    for (const sense of senses) {
      rows.push({
        term: sense.entry.term,
        ipa: sense.entry.ipa,
        partOfSpeech: sense.partOfSpeech,
        meaningVi: sense.meaningVi,
        definitionEn: sense.definitionEn,
        exampleEn: sense.examples[0]?.sentenceEn ?? null,
        exampleVi: sense.examples[0]?.translationVi ?? null,
        personalNote: sense.savedBy[0]?.personalNote ?? null,
      });
    }

    return serializeVocabularyToCsv(rows);
  }

  private async assertOwnedPrivateSourceDeckExists(deckId: string, userId: string): Promise<void> {
    const deck = await this.prisma.deck.findUnique({
      where: { id: deckId },
      select: {
        id: true,
        ownerUserId: true,
        kind: true,
        visibility: true,
        isPublicationSnapshot: true,
        archivedAt: true,
        moderationStatus: true,
      },
    });
    this.validatePrivateSourceDeck(deck, userId);
  }

  private async lockAndValidateOwnedPrivateSourceDeck(
    tx: Prisma.TransactionClient,
    deckId: string,
    userId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT id FROM decks WHERE id = ${deckId}::uuid FOR UPDATE`;
    const deck = await tx.deck.findUnique({
      where: { id: deckId },
      select: {
        id: true,
        ownerUserId: true,
        kind: true,
        visibility: true,
        isPublicationSnapshot: true,
        archivedAt: true,
        moderationStatus: true,
      },
    });
    this.validatePrivateSourceDeck(deck, userId);
  }

  private validatePrivateSourceDeck(
    deck: {
      id: string;
      ownerUserId: string;
      kind: string;
      visibility: string;
      isPublicationSnapshot: boolean;
      archivedAt: Date | null;
      moderationStatus: string;
    } | null,
    userId: string,
  ): void {
    if (!deck || deck.archivedAt !== null) {
      throw new NotFoundException('Không tìm thấy bộ từ đích');
    }
    if (deck.ownerUserId !== userId) {
      throw new ForbiddenException('Bạn không có quyền thêm từ vào bộ từ của người khác');
    }
    if (
      deck.kind !== 'USER' ||
      deck.visibility !== 'PRIVATE' ||
      deck.isPublicationSnapshot ||
      deck.moderationStatus !== 'ACTIVE'
    ) {
      throw new ForbiddenException(
        'Chỉ được thêm từ trực tiếp vào bộ từ nguồn cá nhân (PRIVATE) đang hoạt động',
      );
    }
  }

  private validateCsvRow(row: ParsedCsvVocabularyRow): string | null {
    if (!row.term || row.term.trim().length === 0) {
      return 'Thiếu từ vựng (term)';
    }
    if (row.term.length > 256) {
      return 'Từ vựng (term) tối đa 256 ký tự';
    }
    if (!row.meaningVi && !row.definitionEn) {
      return 'Cần có ít nhất meaningVi hoặc definitionEn';
    }
    if (row.ipa && row.ipa.length > 256) {
      return 'IPA tối đa 256 ký tự';
    }
    if (row.partOfSpeech && row.partOfSpeech.length > 32) {
      return 'partOfSpeech tối đa 32 ký tự';
    }
    if (row.meaningVi && row.meaningVi.length > 2000) {
      return 'meaningVi tối đa 2000 ký tự';
    }
    if (row.definitionEn && row.definitionEn.length > 2000) {
      return 'definitionEn tối đa 2000 ký tự';
    }
    if (row.exampleEn && row.exampleEn.length > 500) {
      return 'exampleEn tối đa 500 ký tự';
    }
    if (row.exampleVi && row.exampleVi.length > 500) {
      return 'exampleVi tối đa 500 ký tự';
    }
    if (row.personalNote && row.personalNote.length > 1000) {
      return 'personalNote tối đa 1000 ký tự';
    }
    return null;
  }

  private buildSenseDedupeKey(
    normalizedTerm: string,
    partOfSpeech: string | null,
    meaningVi: string | null,
    definitionEn: string | null,
  ): string {
    return [
      normalizedTerm,
      (partOfSpeech ?? '').trim().toLowerCase(),
      (meaningVi ?? '').trim().toLowerCase(),
      (definitionEn ?? '').trim().toLowerCase(),
    ].join('|');
  }

  private buildSrsStateFilter(
    userId: string,
    srsState: SrsState | undefined,
  ): Prisma.VocabularySenseWhereInput | undefined {
    if (!srsState) {
      return undefined;
    }
    if (srsState === 'NEW') {
      return {
        OR: [
          { wordProgress: { none: { userId } } },
          { wordProgress: { some: { userId, state: 'NEW' } } },
        ],
      };
    }
    return {
      wordProgress: {
        some: { userId, state: srsState },
      },
    };
  }

  private buildSenseListSelect(userId: string) {
    return {
      id: true,
      senseOrder: true,
      partOfSpeech: true,
      meaningVi: true,
      definitionEn: true,
      synonyms: true,
      antonyms: true,
      contentVersion: true,
      entry: {
        select: {
          id: true,
          ownerUserId: true,
          term: true,
          language: true,
          ipa: true,
          audioUrl: true,
          visibility: true,
        },
      },
      examples: {
        orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
        select: { id: true, position: true, sentenceEn: true, translationVi: true },
      },
      wordProgress: {
        where: { userId },
        select: { state: true, dueAt: true },
        take: 1,
      },
      deckItems: {
        where: {
          deck: {
            ownerUserId: userId,
            visibility: 'PRIVATE' as const,
            isPublicationSnapshot: false,
            archivedAt: null,
          },
        },
        select: {
          deck: {
            select: { id: true, title: true },
          },
        },
      },
    };
  }

  private buildEntryDetailSelect(userId: string | undefined, activePublicOnly: boolean) {
    return {
      id: true,
      ownerUserId: true,
      term: true,
      normalizedTerm: true,
      language: true,
      ipa: true,
      audioUrl: true,
      visibility: true,
      sourceNote: true,
      createdAt: true,
      updatedAt: true,
      senses: {
        where: activePublicOnly
          ? {
              archivedAt: null,
              deckItems: { some: { deck: ACTIVE_PUBLIC_DECK_WHERE } },
            }
          : { archivedAt: null },
        orderBy: [{ senseOrder: 'asc' as const }, { id: 'asc' as const }],
        select: {
          id: true,
          senseOrder: true,
          partOfSpeech: true,
          meaningVi: true,
          definitionEn: true,
          synonyms: true,
          antonyms: true,
          contentVersion: true,
          examples: {
            orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
            select: { id: true, position: true, sentenceEn: true, translationVi: true },
          },
          ...(userId
            ? {
                savedBy: {
                  where: { userId },
                  select: { personalNote: true },
                  take: 1,
                },
                wordProgress: {
                  where: { userId },
                  select: { state: true },
                  take: 1,
                },
              }
            : {}),
        },
      },
    };
  }

  private mapSenseToListItem(
    userId: string,
    sense: {
      id: string;
      senseOrder: number;
      partOfSpeech: string | null;
      meaningVi: string | null;
      definitionEn: string | null;
      synonyms: string[];
      antonyms: string[];
      contentVersion: number;
      entry: {
        id: string;
        ownerUserId: string | null;
        term: string;
        language: string;
        ipa: string | null;
        audioUrl: string | null;
        visibility: VocabularyListItemDto['visibility'];
      };
      examples: {
        id: string;
        position: number;
        sentenceEn: string;
        translationVi: string | null;
      }[];
      wordProgress: { state: SrsState; dueAt: Date | null }[];
      deckItems: { deck: { id: string; title: string } }[];
    },
    savedInfo: { isSaved: boolean; personalNote: string | null; savedAt: Date | null },
  ): VocabularyListItemDto {
    const isOwnedByMe = sense.entry.ownerUserId === userId;
    return {
      entryId: sense.entry.id,
      senseId: sense.id,
      term: sense.entry.term,
      language: sense.entry.language,
      ipa: sense.entry.ipa,
      audioUrl: sense.entry.audioUrl,
      visibility: sense.entry.visibility,
      isOwnedByMe,
      canEdit: isOwnedByMe && sense.entry.visibility === 'PRIVATE',
      senseOrder: sense.senseOrder,
      partOfSpeech: sense.partOfSpeech,
      meaningVi: sense.meaningVi,
      definitionEn: sense.definitionEn,
      synonyms: sense.synonyms,
      antonyms: sense.antonyms,
      contentVersion: sense.contentVersion,
      examples: sense.examples,
      isSaved: savedInfo.isSaved,
      personalNote: savedInfo.personalNote,
      savedAt: savedInfo.savedAt,
      srsState: sense.wordProgress[0]?.state ?? 'NEW',
      dueAt: sense.wordProgress[0]?.dueAt ?? null,
      personalDecks: sense.deckItems.map((di) => di.deck),
    };
  }

  private mapEntryDetail(
    userId: string | undefined,
    entry: {
      id: string;
      ownerUserId: string | null;
      term: string;
      language: string;
      ipa: string | null;
      audioUrl: string | null;
      visibility: VocabularyEntryDetailResponseDto['visibility'];
      sourceNote: string | null;
      createdAt: Date;
      updatedAt: Date;
      senses: Array<{
        id: string;
        senseOrder: number;
        partOfSpeech: string | null;
        meaningVi: string | null;
        definitionEn: string | null;
        synonyms: string[];
        antonyms: string[];
        contentVersion: number;
        examples: {
          id: string;
          position: number;
          sentenceEn: string;
          translationVi: string | null;
        }[];
        savedBy?: { personalNote: string | null }[];
        wordProgress?: { state: SrsState }[];
      }>;
    },
  ): VocabularyEntryDetailResponseDto {
    const isOwnedByMe = Boolean(userId && entry.ownerUserId === userId);
    return {
      id: entry.id,
      term: entry.term,
      language: entry.language,
      ipa: entry.ipa,
      audioUrl: entry.audioUrl,
      visibility: entry.visibility,
      sourceNote: isOwnedByMe ? entry.sourceNote : null,
      isOwnedByMe,
      canEdit: isOwnedByMe && entry.visibility === 'PRIVATE',
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      senses: entry.senses.map((sense) => ({
        id: sense.id,
        senseOrder: sense.senseOrder,
        partOfSpeech: sense.partOfSpeech,
        meaningVi: sense.meaningVi,
        definitionEn: sense.definitionEn,
        synonyms: sense.synonyms,
        antonyms: sense.antonyms,
        contentVersion: sense.contentVersion,
        examples: sense.examples,
        ...(userId
          ? {
              isSaved: (sense.savedBy?.length ?? 0) > 0,
              personalNote: sense.savedBy?.[0]?.personalNote ?? null,
              srsState: sense.wordProgress?.[0]?.state ?? 'NEW',
            }
          : {}),
      })),
    };
  }

  private escapeSqlLikePattern(value: string): string {
    return value.replace(/[!%_]/g, (ch) => `!${ch}`);
  }

  private sanitizeStringList(items: string[] | undefined): string[] {
    if (!items) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of items) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(trimmed);
      if (result.length >= 20) break;
    }
    return result;
  }

  private normalizeExampleInputs(
    examples: SenseExampleInputDto[] | undefined,
  ): Array<{ sentenceEn: string; translationVi: string | null; position?: number }> {
    if (!examples) return [];
    return examples
      .map((ex) => ({
        sentenceEn: ex.sentenceEn.trim(),
        translationVi: ex.translationVi?.trim() ? ex.translationVi.trim() : null,
        position: ex.position,
      }))
      .filter((ex) => ex.sentenceEn.length > 0);
  }

  private validateOptionalHttpsUrl(
    rawUrl: string | null | undefined,
    fieldName: string,
  ): string | null | undefined {
    if (rawUrl === undefined || rawUrl === null) {
      return rawUrl;
    }
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      return null;
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException(`${fieldName} không đúng định dạng URL`);
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      throw new BadRequestException(`${fieldName} bắt buộc sử dụng giao thức HTTPS an toàn`);
    }
    return trimmed;
  }

  private isPrismaUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
    );
  }
}
