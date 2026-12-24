import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { rethrowMappedAdminPgError, validateOptionalAudioUrl } from './admin-settings.util';
import type {
  AdminCreateGlobalVocabDto,
  AdminCreateOfficialDeckDto,
  AdminCreateRoadmapDto,
  AdminGlobalSenseInputDto,
  AdminTransferOfficialDeckDto,
  AdminUpdateGlobalVocabEntryDto,
  AdminUpdateGlobalVocabSenseDto,
  AdminUpdateOfficialDeckDto,
  AdminUpdateRoadmapDto,
} from './dto/admin-mutation.dto';
import type {
  AdminListGlobalVocabQueryDto,
  AdminListOfficialDecksQueryDto,
  AdminListRoadmapsQueryDto,
} from './dto/admin-query.dto';
import type {
  AdminDeleteRoadmapResponseDto,
  AdminGlobalSenseDto,
  AdminGlobalVocabEntryDto,
  AdminGlobalVocabListResponseDto,
  AdminOfficialDeckDto,
  AdminOfficialDeckListResponseDto,
  AdminRoadmapDto,
  AdminRoadmapListResponseDto,
  AdminTransferOfficialDeckResponseDto,
} from './dto/admin-response.dto';

const OFFICIAL_DECK_MAX_ITEMS = 2000;

@Injectable()
export class AdminContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaService: MediaService,
  ) {}

  // =========================================================================
  // GLOBAL VOCABULARY CRUD
  // =========================================================================

  async listGlobalVocabulary(
    query: AdminListGlobalVocabQueryDto,
  ): Promise<AdminGlobalVocabListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.VocabularyEntryWhereInput = {
      visibility: 'GLOBAL',
      ownerUserId: null,
      ...(query.includeArchived ? {} : { archivedAt: null }),
      ...(query.language ? { language: query.language.trim().toLowerCase() } : {}),
      ...(search
        ? {
            OR: [
              { normalizedTerm: { contains: search.toLowerCase() } },
              {
                senses: {
                  some: {
                    ...(query.includeArchived ? {} : { archivedAt: null }),
                    OR: [
                      { meaningVi: { contains: search, mode: 'insensitive' } },
                      { definitionEn: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.vocabularyEntry.findMany({
        where,
        orderBy: [{ normalizedTerm: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
        select: this.globalEntrySelect(query.includeArchived),
      }),
      this.prisma.vocabularyEntry.count({ where }),
    ]);

    return {
      items: rows,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async createGlobalVocabulary(
    actorAdminId: string,
    dto: AdminCreateGlobalVocabDto,
  ): Promise<AdminGlobalVocabEntryDto> {
    const term = dto.term.trim();
    const normalizedTerm = term.toLowerCase();
    const language = (dto.language ?? 'en').trim().toLowerCase() || 'en';
    const audioUrl = validateOptionalAudioUrl(dto.audioUrl) ?? null;

    for (const sense of dto.senses) {
      this.assertSenseHasDefinition(sense);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const duplicate = await tx.vocabularyEntry.findFirst({
          where: {
            visibility: 'GLOBAL',
            ownerUserId: null,
            language,
            normalizedTerm,
            archivedAt: null,
          },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException(
            `Từ vựng GLOBAL '${term}' (${language}) đã tồn tại và đang hoạt động`,
          );
        }

        const created = await tx.vocabularyEntry.create({
          data: {
            ownerUserId: null,
            visibility: 'GLOBAL',
            term,
            normalizedTerm,
            language,
            ipa: dto.ipa ?? null,
            audioUrl,
            sourceNote: dto.sourceNote ?? null,
            senses: {
              create: dto.senses.map((sense, sIdx) => ({
                senseOrder: sIdx + 1,
                partOfSpeech: sense.partOfSpeech ?? null,
                meaningVi: sense.meaningVi ?? null,
                definitionEn: sense.definitionEn ?? null,
                synonyms: this.dedupeStrings(sense.synonyms ?? []),
                antonyms: this.dedupeStrings(sense.antonyms ?? []),
                contentVersion: 1,
                examples: sense.examples?.length
                  ? {
                      create: sense.examples.map((ex, eIdx) => ({
                        position: eIdx + 1,
                        sentenceEn: ex.sentenceEn.trim(),
                        translationVi: ex.translationVi ?? null,
                      })),
                    }
                  : undefined,
              })),
            },
          },
          select: this.globalEntrySelect(true),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'CREATE_GLOBAL_VOCABULARY',
            targetType: 'VOCABULARY_ENTRY',
            targetId: created.id,
            metadata: {
              term: created.term,
              language: created.language,
              senseCount: created.senses.length,
            } as Prisma.InputJsonValue,
          },
        });

        return created;
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async updateGlobalVocabularyEntry(
    actorAdminId: string,
    entryId: string,
    dto: AdminUpdateGlobalVocabEntryDto,
  ): Promise<AdminGlobalVocabEntryDto> {
    const validatedAudioUrl = validateOptionalAudioUrl(dto.audioUrl);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.vocabularyEntry.findUnique({
          where: { id: entryId },
          select: {
            id: true,
            visibility: true,
            ownerUserId: true,
            term: true,
            language: true,
            archivedAt: true,
          },
        });

        if (!existing || existing.visibility !== 'GLOBAL' || existing.ownerUserId !== null) {
          throw new NotFoundException('Không tìm thấy mục từ GLOBAL');
        }
        if (existing.archivedAt !== null) {
          throw new UnprocessableEntityException('Không thể chỉnh sửa mục từ GLOBAL đã lưu trữ');
        }

        const data: Prisma.VocabularyEntryUpdateInput = {};
        if (dto.term !== undefined) {
          const trimmed = dto.term.trim();
          data.term = trimmed;
          data.normalizedTerm = trimmed.toLowerCase();
        }
        if (dto.ipa !== undefined) {
          data.ipa = dto.ipa;
        }
        if (validatedAudioUrl !== undefined) {
          data.audioUrl = validatedAudioUrl;
        }
        if (dto.sourceNote !== undefined) {
          data.sourceNote = dto.sourceNote;
        }

        if (Object.keys(data).length === 0) {
          throw new BadRequestException('Vui lòng cung cấp ít nhất một trường cần cập nhật');
        }

        const updated = await tx.vocabularyEntry.update({
          where: { id: entryId },
          data,
          select: this.globalEntrySelect(true),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'UPDATE_GLOBAL_VOCABULARY_ENTRY',
            targetType: 'VOCABULARY_ENTRY',
            targetId: entryId,
            metadata: {
              previousTerm: existing.term,
              newTerm: updated.term,
              updatedFields: Object.keys(data),
            } as Prisma.InputJsonValue,
          },
        });

        return updated;
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async updateGlobalVocabularySense(
    actorAdminId: string,
    senseId: string,
    dto: AdminUpdateGlobalVocabSenseDto,
  ): Promise<AdminGlobalSenseDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.vocabularySense.findUnique({
          where: { id: senseId },
          select: {
            id: true,
            meaningVi: true,
            definitionEn: true,
            contentVersion: true,
            archivedAt: true,
            entry: {
              select: {
                id: true,
                visibility: true,
                ownerUserId: true,
                archivedAt: true,
              },
            },
          },
        });

        if (
          !existing ||
          existing.entry.visibility !== 'GLOBAL' ||
          existing.entry.ownerUserId !== null
        ) {
          throw new NotFoundException('Không tìm thấy nghĩa từ GLOBAL');
        }
        if (existing.archivedAt !== null || existing.entry.archivedAt !== null) {
          throw new UnprocessableEntityException('Không thể chỉnh sửa nghĩa từ GLOBAL đã lưu trữ');
        }

        const hasSenseUpdates =
          dto.partOfSpeech !== undefined ||
          dto.meaningVi !== undefined ||
          dto.definitionEn !== undefined ||
          dto.synonyms !== undefined ||
          dto.antonyms !== undefined ||
          dto.examples !== undefined;
        if (!hasSenseUpdates) {
          throw new BadRequestException('Vui lòng cung cấp ít nhất một trường cần cập nhật');
        }

        const nextMeaningVi = dto.meaningVi !== undefined ? dto.meaningVi : existing.meaningVi;
        const nextDefinitionEn =
          dto.definitionEn !== undefined ? dto.definitionEn : existing.definitionEn;
        this.assertSenseHasDefinition({
          meaningVi: nextMeaningVi,
          definitionEn: nextDefinitionEn,
        });

        if (dto.examples !== undefined) {
          await tx.senseExample.deleteMany({ where: { senseId } });
          if (dto.examples.length > 0) {
            await tx.senseExample.createMany({
              data: dto.examples.map((ex, idx) => ({
                senseId,
                position: idx + 1,
                sentenceEn: ex.sentenceEn.trim(),
                translationVi: ex.translationVi ?? null,
              })),
            });
          }
        }

        const updated = await tx.vocabularySense.update({
          where: { id: senseId },
          data: {
            ...(dto.partOfSpeech !== undefined ? { partOfSpeech: dto.partOfSpeech } : {}),
            ...(dto.meaningVi !== undefined ? { meaningVi: dto.meaningVi } : {}),
            ...(dto.definitionEn !== undefined ? { definitionEn: dto.definitionEn } : {}),
            ...(dto.synonyms !== undefined ? { synonyms: this.dedupeStrings(dto.synonyms) } : {}),
            ...(dto.antonyms !== undefined ? { antonyms: this.dedupeStrings(dto.antonyms) } : {}),
            contentVersion: { increment: 1 },
          },
          select: {
            id: true,
            senseOrder: true,
            partOfSpeech: true,
            meaningVi: true,
            definitionEn: true,
            synonyms: true,
            antonyms: true,
            contentVersion: true,
            archivedAt: true,
            examples: {
              orderBy: [{ position: 'asc' }, { id: 'asc' }],
              select: {
                id: true,
                position: true,
                sentenceEn: true,
                translationVi: true,
              },
            },
          },
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'UPDATE_GLOBAL_VOCABULARY_SENSE',
            targetType: 'VOCABULARY_SENSE',
            targetId: senseId,
            metadata: {
              entryId: existing.entry.id,
              previousContentVersion: existing.contentVersion,
              newContentVersion: updated.contentVersion,
              replacedExamples: dto.examples !== undefined,
            } as Prisma.InputJsonValue,
          },
        });

        return updated;
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async archiveGlobalVocabularyEntry(actorAdminId: string, entryId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.vocabularyEntry.findUnique({
        where: { id: entryId },
        select: { id: true, term: true, visibility: true, ownerUserId: true, archivedAt: true },
      });

      if (!existing || existing.visibility !== 'GLOBAL' || existing.ownerUserId !== null) {
        throw new NotFoundException('Không tìm thấy mục từ GLOBAL');
      }

      if (existing.archivedAt !== null) {
        return;
      }

      const now = new Date();
      await tx.vocabularySense.updateMany({
        where: { entryId, archivedAt: null },
        data: { archivedAt: now },
      });
      await tx.vocabularyEntry.update({
        where: { id: entryId },
        data: { archivedAt: now },
      });

      await tx.adminAuditLog.create({
        data: {
          actorAdminId,
          action: 'ARCHIVE_GLOBAL_VOCABULARY_ENTRY',
          targetType: 'VOCABULARY_ENTRY',
          targetId: entryId,
          metadata: { term: existing.term } as Prisma.InputJsonValue,
        },
      });
    });
  }

  async archiveGlobalVocabularySense(actorAdminId: string, senseId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.vocabularySense.findUnique({
        where: { id: senseId },
        select: {
          id: true,
          archivedAt: true,
          entry: { select: { id: true, term: true, visibility: true, ownerUserId: true } },
        },
      });

      if (
        !existing ||
        existing.entry.visibility !== 'GLOBAL' ||
        existing.entry.ownerUserId !== null
      ) {
        throw new NotFoundException('Không tìm thấy nghĩa từ GLOBAL');
      }

      if (existing.archivedAt !== null) {
        return;
      }

      await tx.vocabularySense.update({
        where: { id: senseId },
        data: { archivedAt: new Date() },
      });

      await tx.adminAuditLog.create({
        data: {
          actorAdminId,
          action: 'ARCHIVE_GLOBAL_VOCABULARY_SENSE',
          targetType: 'VOCABULARY_SENSE',
          targetId: senseId,
          metadata: {
            entryId: existing.entry.id,
            term: existing.entry.term,
          } as Prisma.InputJsonValue,
        },
      });
    });
  }

  // =========================================================================
  // OFFICIAL DECKS CRUD + TRANSFER
  // =========================================================================

  async listOfficialDecks(
    query: AdminListOfficialDecksQueryDto,
  ): Promise<AdminOfficialDeckListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.DeckWhereInput = {
      kind: 'OFFICIAL',
      ...(query.includeArchived ? {} : { archivedAt: null }),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.deck.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take: limit,
        select: this.officialDeckSelect(),
      }),
      this.prisma.deck.count({ where }),
    ]);

    return {
      items: rows.map((row) => this.mapOfficialDeck(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async createOfficialDeck(
    actorAdminId: string,
    dto: AdminCreateOfficialDeckDto,
  ): Promise<AdminOfficialDeckDto> {
    const coverUrl = dto.coverUrl
      ? await this.mediaService.validateMediaUrlForPurpose(actorAdminId, 'DECK_COVER', dto.coverUrl)
      : null;

    const uniqueSenseIds = [...new Set(dto.senseIds ?? [])];
    if (uniqueSenseIds.length > OFFICIAL_DECK_MAX_ITEMS) {
      throw new UnprocessableEntityException(
        `Bộ từ OFFICIAL không được vượt quá ${OFFICIAL_DECK_MAX_ITEMS} mục từ`,
      );
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (uniqueSenseIds.length > 0) {
          await this.assertAllActiveGlobalSenses(tx, uniqueSenseIds);
        }

        const now = new Date();
        const created = await tx.deck.create({
          data: {
            ownerUserId: actorAdminId,
            kind: 'OFFICIAL',
            title: dto.title.trim(),
            description: dto.description ?? null,
            coverUrl,
            visibility: 'PUBLIC',
            moderationStatus: 'ACTIVE',
            publishedAt: now,
            items: uniqueSenseIds.length
              ? {
                  create: uniqueSenseIds.map((senseId, idx) => ({
                    senseId,
                    position: idx + 1,
                  })),
                }
              : undefined,
          },
          select: this.officialDeckSelect(),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'CREATE_OFFICIAL_DECK',
            targetType: 'DECK',
            targetId: created.id,
            metadata: {
              title: created.title,
              itemCount: uniqueSenseIds.length,
            } as Prisma.InputJsonValue,
          },
        });

        return this.mapOfficialDeck(created);
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async updateOfficialDeck(
    actorAdminId: string,
    deckId: string,
    dto: AdminUpdateOfficialDeckDto,
  ): Promise<AdminOfficialDeckDto> {
    const validatedCoverUrl =
      dto.coverUrl === undefined
        ? undefined
        : dto.coverUrl === null
          ? null
          : await this.mediaService.validateMediaUrlForPurpose(
              actorAdminId,
              'DECK_COVER',
              dto.coverUrl,
            );

    const uniqueAddIds = dto.addSenseIds ? [...new Set(dto.addSenseIds)] : [];
    const uniqueRemoveIds = dto.removeSenseIds ? [...new Set(dto.removeSenseIds)] : [];
    const removeSet = new Set(uniqueRemoveIds);
    if (uniqueAddIds.some((id) => removeSet.has(id))) {
      throw new BadRequestException('addSenseIds và removeSenseIds không được chứa cùng senseId');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Acquire exclusive deck row lock FIRST so concurrent PATCH item additions
        // cannot race past OFFICIAL_DECK_MAX_ITEMS (2000) or assign duplicate positions.
        await tx.$executeRaw`SELECT id FROM decks WHERE id = ${deckId}::uuid FOR UPDATE`;

        const existing = await tx.deck.findUnique({
          where: { id: deckId },
          select: {
            id: true,
            kind: true,
            title: true,
            visibility: true,
            publishedAt: true,
            archivedAt: true,
          },
        });

        if (!existing || existing.kind !== 'OFFICIAL') {
          throw new NotFoundException('Không tìm thấy bộ từ OFFICIAL');
        }
        if (existing.archivedAt !== null) {
          throw new UnprocessableEntityException('Không thể chỉnh sửa bộ từ OFFICIAL đã lưu trữ');
        }

        if (uniqueAddIds.length > 0) {
          await this.assertAllActiveGlobalSenses(tx, uniqueAddIds);
        }

        const updateData: Prisma.DeckUpdateInput = {};
        if (dto.title !== undefined) {
          updateData.title = dto.title.trim();
        }
        if (dto.description !== undefined) {
          updateData.description = dto.description;
        }
        if (validatedCoverUrl !== undefined) {
          updateData.coverUrl = validatedCoverUrl;
        }
        if (dto.visibility !== undefined) {
          updateData.visibility = dto.visibility;
          if (dto.visibility === 'PUBLIC' && !existing.publishedAt) {
            updateData.publishedAt = new Date();
          }
        }

        if (Object.keys(updateData).length > 0) {
          await tx.deck.update({
            where: { id: deckId },
            data: updateData,
          });
        }

        let removedCount = 0;
        if (uniqueRemoveIds.length > 0) {
          const deleted = await tx.deckItem.deleteMany({
            where: { deckId, senseId: { in: uniqueRemoveIds } },
          });
          removedCount = deleted.count;
        }

        let addedCount = 0;
        if (uniqueAddIds.length > 0) {
          const currentItems = await tx.deckItem.findMany({
            where: { deckId },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { senseId: true, position: true },
          });
          const existingSet = new Set(currentItems.map((i) => i.senseId));
          const toInsert = uniqueAddIds.filter((id) => !existingSet.has(id));
          if (currentItems.length + toInsert.length > OFFICIAL_DECK_MAX_ITEMS) {
            throw new UnprocessableEntityException(
              `Bộ từ OFFICIAL không được vượt quá ${OFFICIAL_DECK_MAX_ITEMS} mục từ`,
            );
          }

          let nextPos =
            currentItems.length > 0 ? currentItems[currentItems.length - 1].position + 1 : 1;
          for (const senseId of toInsert) {
            await tx.deckItem.create({
              data: { deckId, senseId, position: nextPos },
            });
            nextPos += 1;
            addedCount += 1;
          }
        }

        if (dto.orderedSenseIds !== undefined) {
          const currentItems = await tx.deckItem.findMany({
            where: { deckId },
            select: { id: true, senseId: true },
          });
          const seen = new Set(dto.orderedSenseIds);
          if (seen.size !== dto.orderedSenseIds.length) {
            throw new BadRequestException('orderedSenseIds không được chứa phần tử trùng lặp');
          }
          if (dto.orderedSenseIds.length !== currentItems.length) {
            throw new BadRequestException(
              'orderedSenseIds phải khớp đầy đủ tất cả mục từ hiện có trong bộ từ',
            );
          }
          const itemBySenseId = new Map(currentItems.map((i) => [i.senseId, i.id]));
          const orderedItemIds: string[] = [];
          for (const senseId of dto.orderedSenseIds) {
            const itemId = itemBySenseId.get(senseId);
            if (!itemId) {
              throw new BadRequestException(
                'orderedSenseIds chứa mục từ không thuộc bộ từ OFFICIAL này',
              );
            }
            orderedItemIds.push(itemId);
          }

          if (orderedItemIds.length > 0) {
            await this.reorderDeckItemsInTx(tx, deckId, orderedItemIds);
          }
        } else if (removedCount > 0) {
          const remaining = await tx.deckItem.findMany({
            where: { deckId },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { id: true },
          });
          if (remaining.length > 0) {
            await this.reorderDeckItemsInTx(
              tx,
              deckId,
              remaining.map((r) => r.id),
            );
          }
        }

        const refreshed = await tx.deck.findUniqueOrThrow({
          where: { id: deckId },
          select: this.officialDeckSelect(),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'UPDATE_OFFICIAL_DECK',
            targetType: 'DECK',
            targetId: deckId,
            metadata: {
              updatedFields: Object.keys(updateData),
              addedCount,
              removedCount,
              reordered: dto.orderedSenseIds !== undefined,
            } as Prisma.InputJsonValue,
          },
        });

        return this.mapOfficialDeck(refreshed);
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async archiveOfficialDeck(actorAdminId: string, deckId: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const existing = await tx.deck.findUnique({
          where: { id: deckId },
          select: { id: true, kind: true, title: true, archivedAt: true },
        });
        if (!existing || existing.kind !== 'OFFICIAL') {
          throw new NotFoundException('Không tìm thấy bộ từ OFFICIAL');
        }
        if (existing.archivedAt !== null) {
          return;
        }

        // PostgreSQL trigger `trg_linked_deck_state` blocks archiving while linked to a published LearningPath.
        await tx.deck.update({
          where: { id: deckId },
          data: { archivedAt: new Date() },
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'ARCHIVE_OFFICIAL_DECK',
            targetType: 'DECK',
            targetId: deckId,
            metadata: { title: existing.title } as Prisma.InputJsonValue,
          },
        });
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async transferOfficialDeck(
    actorAdminId: string,
    deckId: string,
    dto: AdminTransferOfficialDeckDto,
  ): Promise<AdminTransferOfficialDeckResponseDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Lock the deck row FIRST so concurrent transfers strictly serialize and read fresh ownerUserId.
        await tx.$executeRaw`SELECT id FROM decks WHERE id = ${deckId}::uuid FOR UPDATE`;

        const existing = await tx.deck.findUnique({
          where: { id: deckId },
          select: {
            id: true,
            kind: true,
            title: true,
            coverUrl: true,
            ownerUserId: true,
            archivedAt: true,
          },
        });

        if (!existing || existing.kind !== 'OFFICIAL' || existing.archivedAt !== null) {
          throw new NotFoundException('Không tìm thấy bộ từ OFFICIAL đang hoạt động');
        }

        // `vocabstudy_transfer_official_deck` enforces ACTIVE ADMINs, GLOBAL-only content,
        // updates ownership via transaction-local gate, AND inserts `TRANSFER_OFFICIAL_DECK` audit log.
        await tx.$executeRaw`
          SELECT vocabstudy_transfer_official_deck(
            ${deckId}::uuid,
            ${actorAdminId}::uuid,
            ${dto.newAdminId}::uuid
          )
        `;

        // Transfer ownership of the cover MediaAsset only when it is NOT shared by another active
        // deck still owned by the previous owner (shared covers remain protected from anonymize
        // deletion by `MediaService.markUnreferencedUserMediaDeletedInTx`).
        if (existing.coverUrl && existing.ownerUserId !== dto.newAdminId) {
          const otherOwnedDeckUsingCover = await tx.deck.count({
            where: {
              ownerUserId: existing.ownerUserId,
              id: { not: deckId },
              coverUrl: existing.coverUrl,
              archivedAt: null,
            },
          });
          if (otherOwnedDeckUsingCover === 0) {
            await tx.mediaAsset.updateMany({
              where: {
                ownerUserId: existing.ownerUserId,
                purpose: 'DECK_COVER',
                status: 'CONFIRMED',
                publicUrl: existing.coverUrl,
              },
              data: { ownerUserId: dto.newAdminId },
            });
          }
        }

        return {
          deckId: existing.id,
          previousOwnerId: existing.ownerUserId,
          newOwnerId: dto.newAdminId,
          title: existing.title,
        };
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  // =========================================================================
  // ROADMAPS CRUD + PUBLISH / UNPUBLISH
  // =========================================================================

  async listRoadmaps(query: AdminListRoadmapsQueryDto): Promise<AdminRoadmapListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.LearningPathWhereInput = {
      ...(query.isPublished !== undefined ? { isPublished: query.isPublished } : {}),
      ...(query.category
        ? { category: { equals: query.category.trim(), mode: 'insensitive' } }
        : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search.toLowerCase() } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.learningPath.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take: limit,
        select: this.roadmapSelect(),
      }),
      this.prisma.learningPath.count({ where }),
    ]);

    return {
      items: rows.map((row) => this.mapRoadmap(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async createRoadmap(actorAdminId: string, dto: AdminCreateRoadmapDto): Promise<AdminRoadmapDto> {
    const coverUrl = dto.coverUrl
      ? await this.mediaService.validateMediaUrlForPurpose(
          actorAdminId,
          'ROADMAP_COVER',
          dto.coverUrl,
        )
      : null;

    const deckIds = dto.deckIds ?? [];
    this.assertNoDuplicateIds(deckIds, 'deckIds');

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (deckIds.length > 0) {
          await this.assertOfficialDecksExist(tx, deckIds, false);
        }

        const created = await tx.learningPath.create({
          data: {
            slug: dto.slug.trim().toLowerCase(),
            title: dto.title.trim(),
            description: dto.description ?? null,
            coverUrl,
            category: dto.category ?? null,
            level: dto.level ?? null,
            isPublished: false,
            publishedAt: null,
            deckLinks: deckIds.length
              ? {
                  create: deckIds.map((deckId, idx) => ({
                    deckId,
                    position: idx + 1,
                  })),
                }
              : undefined,
          },
          select: this.roadmapSelect(),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'CREATE_ROADMAP',
            targetType: 'LEARNING_PATH',
            targetId: created.id,
            metadata: {
              slug: created.slug,
              title: created.title,
              deckCount: deckIds.length,
            } as Prisma.InputJsonValue,
          },
        });

        return this.mapRoadmap(created);
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async updateRoadmap(
    actorAdminId: string,
    pathId: string,
    dto: AdminUpdateRoadmapDto,
  ): Promise<AdminRoadmapDto> {
    const validatedCoverUrl =
      dto.coverUrl === undefined
        ? undefined
        : dto.coverUrl === null
          ? null
          : await this.mediaService.validateMediaUrlForPurpose(
              actorAdminId,
              'ROADMAP_COVER',
              dto.coverUrl,
            );

    if (dto.deckIds !== undefined) {
      this.assertNoDuplicateIds(dto.deckIds, 'deckIds');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.learningPath.findUnique({
          where: { id: pathId },
          select: { id: true, slug: true, isPublished: true },
        });
        if (!existing) {
          throw new NotFoundException('Không tìm thấy lộ trình học');
        }

        if (dto.deckIds !== undefined) {
          if (existing.isPublished && dto.deckIds.length === 0) {
            throw new UnprocessableEntityException(
              'Lộ trình đã xuất bản phải chứa ít nhất 1 bộ từ OFFICIAL đang công khai',
            );
          }
          if (dto.deckIds.length > 0) {
            await this.assertOfficialDecksExist(tx, dto.deckIds, existing.isPublished);
          }
        }

        const updateData: Prisma.LearningPathUpdateInput = {};
        if (dto.slug !== undefined) {
          updateData.slug = dto.slug.trim().toLowerCase();
        }
        if (dto.title !== undefined) {
          updateData.title = dto.title.trim();
        }
        if (dto.description !== undefined) {
          updateData.description = dto.description;
        }
        if (validatedCoverUrl !== undefined) {
          updateData.coverUrl = validatedCoverUrl;
        }
        if (dto.category !== undefined) {
          updateData.category = dto.category;
        }
        if (dto.level !== undefined) {
          updateData.level = dto.level;
        }

        if (Object.keys(updateData).length > 0) {
          await tx.learningPath.update({
            where: { id: pathId },
            data: updateData,
          });
        }

        if (dto.deckIds !== undefined) {
          await tx.learningPathDeck.deleteMany({ where: { pathId } });
          if (dto.deckIds.length > 0) {
            await tx.learningPathDeck.createMany({
              data: dto.deckIds.map((deckId, idx) => ({
                pathId,
                deckId,
                position: idx + 1,
              })),
            });
          }
        }

        const refreshed = await tx.learningPath.findUniqueOrThrow({
          where: { id: pathId },
          select: this.roadmapSelect(),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'UPDATE_ROADMAP',
            targetType: 'LEARNING_PATH',
            targetId: pathId,
            metadata: {
              updatedFields: Object.keys(updateData),
              replacedDecks: dto.deckIds !== undefined,
              deckCount: refreshed.deckLinks.length,
            } as Prisma.InputJsonValue,
          },
        });

        return this.mapRoadmap(refreshed);
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async publishRoadmap(actorAdminId: string, pathId: string): Promise<AdminRoadmapDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.learningPath.findUnique({
          where: { id: pathId },
          select: {
            id: true,
            slug: true,
            isPublished: true,
            publishedAt: true,
            _count: { select: { deckLinks: true } },
          },
        });
        if (!existing) {
          throw new NotFoundException('Không tìm thấy lộ trình học');
        }
        if (existing._count.deckLinks === 0) {
          throw new UnprocessableEntityException(
            'Không thể xuất bản lộ trình chưa có bộ từ OFFICIAL nào',
          );
        }

        // PostgreSQL `trg_path_publication` verifies ALL linked decks are OFFICIAL + PUBLIC + ACTIVE + unarchived.
        const updated = await tx.learningPath.update({
          where: { id: pathId },
          data: {
            isPublished: true,
            publishedAt: existing.publishedAt ?? new Date(),
          },
          select: this.roadmapSelect(),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'PUBLISH_ROADMAP',
            targetType: 'LEARNING_PATH',
            targetId: pathId,
            metadata: {
              slug: updated.slug,
              wasAlreadyPublished: existing.isPublished,
              deckCount: updated.deckLinks.length,
            } as Prisma.InputJsonValue,
          },
        });

        return this.mapRoadmap(updated);
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async deleteOrUnpublishRoadmap(
    actorAdminId: string,
    pathId: string,
  ): Promise<AdminDeleteRoadmapResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.learningPath.findUnique({
        where: { id: pathId },
        select: { id: true, slug: true, title: true, isPublished: true },
      });
      if (!existing) {
        throw new NotFoundException('Không tìm thấy lộ trình học');
      }

      if (existing.isPublished) {
        await tx.learningPath.update({
          where: { id: pathId },
          data: { isPublished: false },
        });
        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'UNPUBLISH_ROADMAP',
            targetType: 'LEARNING_PATH',
            targetId: pathId,
            metadata: { slug: existing.slug, title: existing.title } as Prisma.InputJsonValue,
          },
        });
        return {
          id: pathId,
          action: 'UNPUBLISHED',
          isPublished: false,
        };
      }

      await tx.learningPath.delete({ where: { id: pathId } });
      await tx.adminAuditLog.create({
        data: {
          actorAdminId,
          action: 'DELETE_DRAFT_ROADMAP',
          targetType: 'LEARNING_PATH',
          targetId: pathId,
          metadata: { slug: existing.slug, title: existing.title } as Prisma.InputJsonValue,
        },
      });
      return {
        id: pathId,
        action: 'DELETED',
        isPublished: false,
      };
    });
  }

  // =========================================================================
  // PRIVATE HELPERS
  // =========================================================================

  private assertSenseHasDefinition(
    sense: Pick<AdminGlobalSenseInputDto, 'meaningVi' | 'definitionEn'>,
  ): void {
    const hasVi = Boolean(sense.meaningVi && sense.meaningVi.trim().length > 0);
    const hasEn = Boolean(sense.definitionEn && sense.definitionEn.trim().length > 0);
    if (!hasVi && !hasEn) {
      throw new BadRequestException(
        'Mỗi nghĩa từ vựng phải có ít nhất một trong hai trường meaningVi hoặc definitionEn',
      );
    }
  }

  private assertNoDuplicateIds(ids: readonly string[], fieldName: string): void {
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(`${fieldName} không được chứa UUID trùng lặp`);
    }
  }

  private dedupeStrings(values: readonly string[]): string[] {
    const result: string[] = [];
    const seen = new Set<string>();
    for (const v of values) {
      const trimmed = v.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        result.push(trimmed);
      }
    }
    return result;
  }

  private async assertAllActiveGlobalSenses(
    tx: Prisma.TransactionClient,
    senseIds: readonly string[],
  ): Promise<void> {
    const validCount = await tx.vocabularySense.count({
      where: {
        id: { in: [...senseIds] },
        archivedAt: null,
        entry: {
          visibility: 'GLOBAL',
          ownerUserId: null,
          archivedAt: null,
        },
      },
    });
    if (validCount !== senseIds.length) {
      throw new UnprocessableEntityException(
        'Bộ từ OFFICIAL chỉ được phép thêm các nghĩa từ GLOBAL đang hoạt động (chưa lưu trữ)',
      );
    }
  }

  private async assertOfficialDecksExist(
    tx: Prisma.TransactionClient,
    deckIds: readonly string[],
    requirePublicActive: boolean,
  ): Promise<void> {
    const validCount = await tx.deck.count({
      where: {
        id: { in: [...deckIds] },
        kind: 'OFFICIAL',
        archivedAt: null,
        ...(requirePublicActive ? { visibility: 'PUBLIC', moderationStatus: 'ACTIVE' } : {}),
      },
    });
    if (validCount !== deckIds.length) {
      throw new UnprocessableEntityException(
        requirePublicActive
          ? 'Lộ trình đã xuất bản chỉ được gắn các bộ từ OFFICIAL đang PUBLIC và ACTIVE'
          : 'Tất cả bộ từ gắn vào lộ trình phải là bộ từ OFFICIAL chưa lưu trữ',
      );
    }
  }

  private async reorderDeckItemsInTx(
    tx: Prisma.TransactionClient,
    deckId: string,
    orderedItemIds: readonly string[],
  ): Promise<void> {
    // Two-phase reorder avoids transient unique constraint collision on (deck_id, position).
    await tx.$executeRaw`
      UPDATE deck_items
      SET position = position + 1000000
      WHERE deck_id = ${deckId}::uuid
    `;
    await tx.$executeRaw`
      WITH ord AS (
        SELECT value::uuid AS item_id, ordinality::int AS new_pos
        FROM jsonb_array_elements_text(${JSON.stringify(orderedItemIds)}::jsonb)
          WITH ORDINALITY AS t(value, ordinality)
      )
      UPDATE deck_items di
      SET position = ord.new_pos
      FROM ord
      WHERE di.id = ord.item_id
        AND di.deck_id = ${deckId}::uuid
    `;
  }

  private globalEntrySelect(includeArchivedSenses: boolean) {
    return {
      id: true,
      term: true,
      normalizedTerm: true,
      language: true,
      ipa: true,
      audioUrl: true,
      sourceNote: true,
      archivedAt: true,
      createdAt: true,
      updatedAt: true,
      senses: {
        ...(includeArchivedSenses ? {} : { where: { archivedAt: null } }),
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
          archivedAt: true,
          examples: {
            orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
            select: {
              id: true,
              position: true,
              sentenceEn: true,
              translationVi: true,
            },
          },
        },
      },
    };
  }

  private officialDeckSelect() {
    return {
      id: true,
      title: true,
      description: true,
      coverUrl: true,
      kind: true,
      visibility: true,
      moderationStatus: true,
      publishedAt: true,
      archivedAt: true,
      createdAt: true,
      updatedAt: true,
      owner: {
        select: {
          id: true,
          email: true,
          displayName: true,
        },
      },
      _count: {
        select: {
          items: {
            where: {
              sense: { archivedAt: null, entry: { archivedAt: null } },
            },
          },
          pathLinks: true,
        },
      },
    };
  }

  private mapOfficialDeck(row: {
    id: string;
    title: string;
    description: string | null;
    coverUrl: string | null;
    kind: AdminOfficialDeckDto['kind'];
    visibility: AdminOfficialDeckDto['visibility'];
    moderationStatus: AdminOfficialDeckDto['moderationStatus'];
    publishedAt: Date | null;
    archivedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    owner: { id: string; email: string; displayName: string };
    _count: { items: number; pathLinks: number };
  }): AdminOfficialDeckDto {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      coverUrl: row.coverUrl,
      kind: row.kind,
      visibility: row.visibility,
      moderationStatus: row.moderationStatus,
      owner: row.owner,
      itemCount: row._count.items,
      linkedRoadmapsCount: row._count.pathLinks,
      publishedAt: row.publishedAt,
      archivedAt: row.archivedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private roadmapSelect() {
    return {
      id: true,
      slug: true,
      title: true,
      description: true,
      coverUrl: true,
      category: true,
      level: true,
      isPublished: true,
      publishedAt: true,
      createdAt: true,
      updatedAt: true,
      deckLinks: {
        orderBy: [{ position: 'asc' as const }, { deckId: 'asc' as const }],
        select: {
          deckId: true,
          position: true,
          deck: {
            select: {
              title: true,
              visibility: true,
              moderationStatus: true,
              archivedAt: true,
            },
          },
        },
      },
    };
  }

  private mapRoadmap(row: {
    id: string;
    slug: string;
    title: string;
    description: string | null;
    coverUrl: string | null;
    category: string | null;
    level: string | null;
    isPublished: boolean;
    publishedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    deckLinks: Array<{
      deckId: string;
      position: number;
      deck: {
        title: string;
        visibility: AdminOfficialDeckDto['visibility'];
        moderationStatus: AdminOfficialDeckDto['moderationStatus'];
        archivedAt: Date | null;
      };
    }>;
  }): AdminRoadmapDto {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      coverUrl: row.coverUrl,
      category: row.category,
      level: row.level,
      isPublished: row.isPublished,
      publishedAt: row.publishedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      decks: row.deckLinks.map((link) => ({
        deckId: link.deckId,
        position: link.position,
        title: link.deck.title,
        visibility: link.deck.visibility,
        moderationStatus: link.deck.moderationStatus,
        archivedAt: link.deck.archivedAt,
      })),
    };
  }
}
