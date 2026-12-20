import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  type IdempotentExecutionResult,
  IdempotencyService,
} from '../../common/services/idempotency.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { extractPgErrorText } from './deck-pg-error.util';
import type {
  AddDeckItemsDto,
  CloneDeckDto,
  CreateDeckDto,
  CreateDeckReportDto,
  ReorderDeckItemsDto,
  UpdateDeckDto,
} from './dto/deck-mutation.dto';
import type {
  ListBookmarksQueryDto,
  ListMyDecksQueryDto,
  ListPublicDecksQueryDto,
} from './dto/deck-query.dto';
import type {
  AddedDeckItemRefDto,
  AddDeckItemsResponseDto,
  BookmarkDeckResponseDto,
  BookmarkedDeckListItemDto,
  BookmarkedDeckListResponseDto,
  CloneDeckResponseDto,
  CreateDeckReportResponseDto,
  DeckDetailActiveResponseDto,
  DeckDetailDeprecatedResponseDto,
  DeckDetailResponseDto,
  DeckItemDetailDto,
  DeckSummaryDto,
  MyDeckListResponseDto,
  PublicDeckListItemDto,
  PublicDeckListResponseDto,
  PublishDeckResponseDto,
  ReorderDeckItemsResponseDto,
  RepublishDeckResponseDto,
} from './dto/deck-response.dto';

const MAX_PUBLISH_ITEMS = 2000;
const DECK_TITLE_MAX_LENGTH = 160;
const CLONE_TITLE_SUFFIX = ' (Bản sao)';
const MODERATED_DECK_PLACEHOLDER_TITLE = 'Bộ từ không còn khả dụng';

const ACTIVE_PUBLIC_DECK_WHERE: Prisma.DeckWhereInput = {
  visibility: 'PUBLIC',
  moderationStatus: 'ACTIVE',
  archivedAt: null,
  owner: { status: 'ACTIVE' },
};

const ACTIVE_DECK_ITEM_WHERE: Prisma.DeckItemWhereInput = {
  sense: {
    archivedAt: null,
    entry: { archivedAt: null },
  },
};

export interface StatusWrappedResponse<T> {
  statusCode: number;
  body: T;
}

@Injectable()
export class DecksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaService: MediaService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  async listMyDecks(userId: string, query: ListMyDecksQueryDto): Promise<MyDeckListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.DeckWhereInput = {
      ownerUserId: userId,
      kind: 'USER',
      isPublicationSnapshot: false,
      archivedAt: null,
      ...(query.folderId === 'root'
        ? { folderId: null }
        : query.folderId
          ? { folderId: query.folderId }
          : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const sortBy = query.sortBy ?? 'updatedAt';
    const sortOrder = query.sortOrder ?? (sortBy === 'title' ? 'asc' : 'desc');
    let orderBy: Prisma.DeckOrderByWithRelationInput[];
    if (sortBy === 'title') {
      orderBy = [{ title: sortOrder }, { id: 'asc' }];
    } else if (sortBy === 'createdAt') {
      orderBy = [{ createdAt: sortOrder }, { id: 'asc' }];
    } else {
      orderBy = [{ updatedAt: sortOrder }, { id: 'asc' }];
    }

    const [decks, total] = await Promise.all([
      this.prisma.deck.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: {
          id: true,
          title: true,
          description: true,
          coverUrl: true,
          kind: true,
          visibility: true,
          isPublicationSnapshot: true,
          originalDeckId: true,
          folder: { select: { id: true, name: true } },
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.deck.count({ where }),
    ]);

    const deckIds = decks.map((deck) => deck.id);
    const [deckItems, activePublicSnapshots] =
      deckIds.length > 0
        ? await Promise.all([
            this.prisma.deckItem.findMany({
              where: {
                deckId: { in: deckIds },
                ...ACTIVE_DECK_ITEM_WHERE,
              },
              select: { deckId: true, senseId: true },
            }),
            this.prisma.deck.findMany({
              where: {
                originalDeckId: { in: deckIds },
                isPublicationSnapshot: true,
                ...ACTIVE_PUBLIC_DECK_WHERE,
              },
              select: { id: true, originalDeckId: true },
            }),
          ])
        : [[], []];

    const senseIdsByDeck = new Map<string, string[]>();
    const allSenseIds = new Set<string>();
    for (const item of deckItems) {
      const list = senseIdsByDeck.get(item.deckId) ?? [];
      list.push(item.senseId);
      senseIdsByDeck.set(item.deckId, list);
      allSenseIds.add(item.senseId);
    }

    const progressRows =
      allSenseIds.size > 0
        ? await this.prisma.userWordProgress.findMany({
            where: {
              userId,
              senseId: { in: Array.from(allSenseIds) },
            },
            select: {
              senseId: true,
              state: true,
              reviewCount: true,
            },
          })
        : [];
    const progressMap = new Map(progressRows.map((row) => [row.senseId, row]));

    const activePublicMap = new Map<string, string>();
    for (const snapshot of activePublicSnapshots) {
      if (snapshot.originalDeckId) {
        activePublicMap.set(snapshot.originalDeckId, snapshot.id);
      }
    }

    const items: DeckSummaryDto[] = decks.map((deck) => {
      const senseIds = senseIdsByDeck.get(deck.id) ?? [];
      let learnedCount = 0;
      let masteredCount = 0;
      for (const senseId of senseIds) {
        const progress = progressMap.get(senseId);
        if (progress && (progress.reviewCount > 0 || progress.state !== 'NEW')) {
          learnedCount += 1;
        }
        if (progress && progress.state === 'MASTERED') {
          masteredCount += 1;
        }
      }
      const itemCount = senseIds.length;
      const progressPercent = itemCount > 0 ? Math.round((learnedCount / itemCount) * 100) : 0;

      return {
        id: deck.id,
        title: deck.title,
        description: deck.description,
        coverUrl: deck.coverUrl,
        kind: deck.kind,
        visibility: deck.visibility,
        isPublicationSnapshot: deck.isPublicationSnapshot,
        originalDeckId: deck.originalDeckId,
        folder: deck.folder,
        activePublicDeckId: activePublicMap.get(deck.id) ?? null,
        itemCount,
        learnedCount,
        masteredCount,
        progressPercent,
        createdAt: deck.createdAt,
        updatedAt: deck.updatedAt,
      };
    });

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async listBookmarks(
    userId: string,
    query: ListBookmarksQueryDto,
  ): Promise<BookmarkedDeckListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const [bookmarks, total] = await Promise.all([
      this.prisma.deckBookmark.findMany({
        where: { userId },
        orderBy: [{ savedAt: 'desc' }, { deckId: 'asc' }],
        skip,
        take: limit,
        select: {
          deckId: true,
          savedAt: true,
          deck: {
            select: {
              id: true,
              title: true,
              description: true,
              coverUrl: true,
              kind: true,
              visibility: true,
              moderationStatus: true,
              isPublicationSnapshot: true,
              originalDeckId: true,
              publishedAt: true,
              archivedAt: true,
              owner: {
                select: {
                  id: true,
                  displayName: true,
                  avatarUrl: true,
                  status: true,
                },
              },
              _count: {
                select: {
                  items: { where: ACTIVE_DECK_ITEM_WHERE },
                  bookmarks: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.deckBookmark.count({ where: { userId } }),
    ]);

    const deprecatedOriginIds = Array.from(
      new Set(
        bookmarks
          .filter(
            (b) =>
              b.deck.isPublicationSnapshot &&
              b.deck.archivedAt !== null &&
              b.deck.moderationStatus === 'ACTIVE' &&
              b.deck.owner.status === 'ACTIVE' &&
              b.deck.originalDeckId !== null,
          )
          .map((b) => b.deck.originalDeckId as string),
      ),
    );

    const latestPublicSnapshots =
      deprecatedOriginIds.length > 0
        ? await this.prisma.deck.findMany({
            where: {
              originalDeckId: { in: deprecatedOriginIds },
              isPublicationSnapshot: true,
              ...ACTIVE_PUBLIC_DECK_WHERE,
            },
            select: { id: true, originalDeckId: true },
          })
        : [];
    const latestByOriginMap = new Map<string, string>();
    for (const snapshot of latestPublicSnapshots) {
      if (snapshot.originalDeckId) {
        latestByOriginMap.set(snapshot.originalDeckId, snapshot.id);
      }
    }

    const items: BookmarkedDeckListItemDto[] = bookmarks.map((bookmark) => {
      const deck = bookmark.deck;
      const isActivePublic =
        deck.visibility === 'PUBLIC' &&
        deck.moderationStatus === 'ACTIVE' &&
        deck.archivedAt === null &&
        deck.owner.status === 'ACTIVE';
      const isDeprecated = !isActivePublic;

      const latestPublicDeckId =
        isDeprecated &&
        deck.isPublicationSnapshot &&
        deck.archivedAt !== null &&
        deck.moderationStatus === 'ACTIVE' &&
        deck.owner.status === 'ACTIVE' &&
        deck.originalDeckId
          ? (latestByOriginMap.get(deck.originalDeckId) ?? null)
          : null;

      const isModerated = deck.moderationStatus !== 'ACTIVE';
      const displayTitle = isModerated ? MODERATED_DECK_PLACEHOLDER_TITLE : deck.title;

      return {
        deckId: deck.id,
        title: displayTitle,
        description: isActivePublic ? deck.description : null,
        coverUrl: isActivePublic ? deck.coverUrl : null,
        kind: deck.kind,
        itemCount: deck._count.items,
        bookmarkCount: deck._count.bookmarks,
        publishedAt: deck.publishedAt,
        savedAt: bookmark.savedAt,
        author: {
          id: deck.owner.id,
          displayName: deck.owner.displayName,
          avatarUrl: deck.owner.status === 'ACTIVE' ? deck.owner.avatarUrl : null,
        },
        isDeprecated,
        latestPublicDeckId,
      };
    });

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async listPublicDecks(
    user: AuthUser | undefined,
    query: ListPublicDecksQueryDto,
  ): Promise<PublicDeckListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.DeckWhereInput = {
      ...ACTIVE_PUBLIC_DECK_WHERE,
      ...(query.kind ? { kind: query.kind } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.DeckOrderByWithRelationInput[] =
      query.sortBy === 'newest'
        ? [{ publishedAt: 'desc' }, { id: 'asc' }]
        : [{ bookmarks: { _count: 'desc' } }, { publishedAt: 'desc' }, { id: 'asc' }];

    const [decks, total] = await Promise.all([
      this.prisma.deck.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: {
          id: true,
          title: true,
          description: true,
          coverUrl: true,
          kind: true,
          publishedAt: true,
          owner: {
            select: {
              id: true,
              displayName: true,
              avatarUrl: true,
            },
          },
          _count: {
            select: {
              items: { where: ACTIVE_DECK_ITEM_WHERE },
              bookmarks: true,
            },
          },
        },
      }),
      this.prisma.deck.count({ where }),
    ]);

    const deckIds = decks.map((deck) => deck.id);
    const userBookmarks =
      user && deckIds.length > 0
        ? await this.prisma.deckBookmark.findMany({
            where: { userId: user.id, deckId: { in: deckIds } },
            select: { deckId: true },
          })
        : [];
    const bookmarkedSet = new Set(userBookmarks.map((b) => b.deckId));

    const items: PublicDeckListItemDto[] = decks.map((deck) => ({
      id: deck.id,
      title: deck.title,
      description: deck.description,
      coverUrl: deck.coverUrl,
      kind: deck.kind,
      itemCount: deck._count.items,
      bookmarkCount: deck._count.bookmarks,
      isBookmarked: bookmarkedSet.has(deck.id),
      publishedAt: deck.publishedAt,
      author: {
        id: deck.owner.id,
        displayName: deck.owner.displayName,
        avatarUrl: deck.owner.avatarUrl,
      },
    }));

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getDeckDetail(user: AuthUser | undefined, deckId: string): Promise<DeckDetailResponseDto> {
    const deck = await this.prisma.deck.findUnique({
      where: { id: deckId },
      select: {
        id: true,
        ownerUserId: true,
        title: true,
        description: true,
        coverUrl: true,
        kind: true,
        visibility: true,
        moderationStatus: true,
        isPublicationSnapshot: true,
        originalDeckId: true,
        publishedAt: true,
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
        folder: { select: { id: true, name: true } },
        owner: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
            status: true,
          },
        },
        _count: {
          select: { bookmarks: true },
        },
      },
    });

    if (!deck) {
      throw new NotFoundException('Không tìm thấy bộ từ');
    }

    // Archived publication snapshot -> DEPRECATED banner with optional latestPublicDeckId (no items exposed).
    if (deck.isPublicationSnapshot && deck.archivedAt !== null) {
      if (deck.moderationStatus !== 'ACTIVE') {
        throw new NotFoundException('Không tìm thấy bộ từ');
      }

      let latestPublicDeckId: string | null = null;
      if (deck.originalDeckId && deck.owner.status === 'ACTIVE') {
        const latest = await this.prisma.deck.findFirst({
          where: {
            originalDeckId: deck.originalDeckId,
            isPublicationSnapshot: true,
            ...ACTIVE_PUBLIC_DECK_WHERE,
          },
          select: { id: true },
        });
        latestPublicDeckId = latest?.id ?? null;
      }

      const deprecatedResponse: DeckDetailDeprecatedResponseDto = {
        status: 'DEPRECATED',
        deckId: deck.id,
        message: 'Bản đã ngừng xuất bản',
        latestPublicDeckId,
      };
      return deprecatedResponse;
    }

    const isActivePublic =
      deck.visibility === 'PUBLIC' &&
      deck.moderationStatus === 'ACTIVE' &&
      deck.archivedAt === null &&
      deck.owner.status === 'ACTIVE';
    const isOwnerActive = Boolean(user && deck.ownerUserId === user.id && deck.archivedAt === null);

    if (!isActivePublic && !isOwnerActive) {
      throw new NotFoundException('Không tìm thấy bộ từ');
    }

    const deckItems = await this.prisma.deckItem.findMany({
      where: {
        deckId: deck.id,
        ...ACTIVE_DECK_ITEM_WHERE,
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        position: true,
        sense: {
          select: {
            id: true,
            entryId: true,
            partOfSpeech: true,
            meaningVi: true,
            definitionEn: true,
            synonyms: true,
            antonyms: true,
            contentVersion: true,
            entry: {
              select: {
                id: true,
                term: true,
                language: true,
                ipa: true,
                audioUrl: true,
              },
            },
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
        },
      },
    });

    const senseIds = deckItems.map((item) => item.sense.id);
    const isOwnedByMe = Boolean(user && deck.ownerUserId === user.id);

    const [progressRows, savedRows, bookmarkRow, activePublicSnapshot] = await Promise.all([
      user && senseIds.length > 0
        ? this.prisma.userWordProgress.findMany({
            where: { userId: user.id, senseId: { in: senseIds } },
            select: { senseId: true, state: true, reviewCount: true },
          })
        : Promise.resolve([]),
      user && senseIds.length > 0
        ? this.prisma.userVocabulary.findMany({
            where: { userId: user.id, senseId: { in: senseIds } },
            select: { senseId: true, personalNote: true },
          })
        : Promise.resolve([]),
      user
        ? this.prisma.deckBookmark.findUnique({
            where: { userId_deckId: { userId: user.id, deckId: deck.id } },
            select: { deckId: true },
          })
        : Promise.resolve(null),
      isOwnedByMe &&
      !deck.isPublicationSnapshot &&
      deck.kind === 'USER' &&
      deck.visibility === 'PRIVATE'
        ? this.prisma.deck.findFirst({
            where: {
              originalDeckId: deck.id,
              isPublicationSnapshot: true,
              ...ACTIVE_PUBLIC_DECK_WHERE,
            },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    const progressMap = new Map(progressRows.map((row) => [row.senseId, row]));
    const savedMap = new Map(savedRows.map((row) => [row.senseId, row]));

    let learnedCount = 0;
    let masteredCount = 0;
    const items: DeckItemDetailDto[] = deckItems.map((item) => {
      const progress = progressMap.get(item.sense.id);
      const saved = savedMap.get(item.sense.id);
      if (progress && (progress.reviewCount > 0 || progress.state !== 'NEW')) {
        learnedCount += 1;
      }
      if (progress && progress.state === 'MASTERED') {
        masteredCount += 1;
      }

      return {
        itemId: item.id,
        position: item.position,
        senseId: item.sense.id,
        entryId: item.sense.entryId,
        term: item.sense.entry.term,
        language: item.sense.entry.language,
        ipa: item.sense.entry.ipa,
        audioUrl: item.sense.entry.audioUrl,
        partOfSpeech: item.sense.partOfSpeech,
        meaningVi: item.sense.meaningVi,
        definitionEn: item.sense.definitionEn,
        synonyms: item.sense.synonyms,
        antonyms: item.sense.antonyms,
        contentVersion: item.sense.contentVersion,
        examples: item.sense.examples,
        ...(user
          ? {
              isSaved: Boolean(saved),
              personalNote: saved?.personalNote ?? null,
              srsState: progress?.state ?? 'NEW',
            }
          : {}),
      };
    });

    const itemCount = items.length;
    const progressPercent = itemCount > 0 ? Math.round((learnedCount / itemCount) * 100) : 0;
    const canEdit = Boolean(
      isOwnedByMe &&
      deck.kind === 'USER' &&
      deck.visibility === 'PRIVATE' &&
      !deck.isPublicationSnapshot &&
      deck.archivedAt === null,
    );

    const activeResponse: DeckDetailActiveResponseDto = {
      status: 'ACTIVE',
      id: deck.id,
      title: deck.title,
      description: deck.description,
      coverUrl: deck.coverUrl,
      kind: deck.kind,
      visibility: deck.visibility,
      isPublicationSnapshot: deck.isPublicationSnapshot,
      originalDeckId: deck.originalDeckId,
      activePublicDeckId: activePublicSnapshot?.id ?? null,
      folder: isOwnedByMe ? deck.folder : null,
      author: {
        id: deck.owner.id,
        displayName: deck.owner.displayName,
        avatarUrl: deck.owner.avatarUrl,
      },
      isOwnedByMe,
      canEdit,
      isBookmarked: Boolean(bookmarkRow),
      bookmarkCount: deck._count.bookmarks,
      itemCount,
      learnedCount,
      masteredCount,
      progressPercent,
      publishedAt: deck.publishedAt,
      createdAt: deck.createdAt,
      updatedAt: deck.updatedAt,
      items,
    };

    return activeResponse;
  }

  async createDeck(userId: string, dto: CreateDeckDto): Promise<DeckSummaryDto> {
    let validatedCoverUrl: string | null = null;
    if (dto.coverUrl) {
      validatedCoverUrl = await this.mediaService.validateMediaUrlForPurpose(
        userId,
        'DECK_COVER',
        dto.coverUrl,
      );
    }

    const folderId = dto.folderId ?? null;
    if (folderId) {
      const folder = await this.prisma.deckFolder.findFirst({
        where: { id: folderId, ownerUserId: userId },
        select: { id: true },
      });
      if (!folder) {
        throw new NotFoundException('Không tìm thấy thư mục');
      }
    }

    const created = await this.prisma.deck.create({
      data: {
        ownerUserId: userId,
        folderId,
        kind: 'USER',
        visibility: 'PRIVATE',
        isPublicationSnapshot: false,
        moderationStatus: 'ACTIVE',
        title: dto.title,
        description: dto.description ?? null,
        coverUrl: validatedCoverUrl,
      },
      select: {
        id: true,
        title: true,
        description: true,
        coverUrl: true,
        kind: true,
        visibility: true,
        isPublicationSnapshot: true,
        originalDeckId: true,
        folder: { select: { id: true, name: true } },
        createdAt: true,
        updatedAt: true,
      },
    });

    return {
      ...created,
      activePublicDeckId: null,
      itemCount: 0,
      learnedCount: 0,
      masteredCount: 0,
      progressPercent: 0,
    };
  }

  async updateDeck(userId: string, deckId: string, dto: UpdateDeckDto): Promise<DeckSummaryDto> {
    if (
      dto.title === undefined &&
      dto.description === undefined &&
      dto.coverUrl === undefined &&
      dto.folderId === undefined
    ) {
      throw new BadRequestException('Cần cung cấp ít nhất một trường để cập nhật bộ từ');
    }

    let validatedCoverUrl: string | null | undefined = undefined;
    if (dto.coverUrl !== undefined) {
      validatedCoverUrl =
        dto.coverUrl === null
          ? null
          : await this.mediaService.validateMediaUrlForPurpose(userId, 'DECK_COVER', dto.coverUrl);
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockAndAssertEditablePrivateSourceDeck(tx, userId, deckId);

      if (dto.folderId !== undefined && dto.folderId !== null) {
        const folder = await tx.deckFolder.findFirst({
          where: { id: dto.folderId, ownerUserId: userId },
          select: { id: true },
        });
        if (!folder) {
          throw new NotFoundException('Không tìm thấy thư mục');
        }
      }

      const updated = await tx.deck.update({
        where: { id: deckId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(validatedCoverUrl !== undefined ? { coverUrl: validatedCoverUrl } : {}),
          ...(dto.folderId !== undefined ? { folderId: dto.folderId } : {}),
        },
        select: {
          id: true,
          title: true,
          description: true,
          coverUrl: true,
          kind: true,
          visibility: true,
          isPublicationSnapshot: true,
          originalDeckId: true,
          folder: { select: { id: true, name: true } },
          createdAt: true,
          updatedAt: true,
        },
      });

      const items = await tx.deckItem.findMany({
        where: { deckId, ...ACTIVE_DECK_ITEM_WHERE },
        select: { senseId: true },
      });
      const activePublicSnapshot = await tx.deck.findFirst({
        where: {
          originalDeckId: deckId,
          isPublicationSnapshot: true,
          ...ACTIVE_PUBLIC_DECK_WHERE,
        },
        select: { id: true },
      });

      const senseIds = items.map((item) => item.senseId);
      const progressRows =
        senseIds.length > 0
          ? await tx.userWordProgress.findMany({
              where: { userId, senseId: { in: senseIds } },
              select: { state: true, reviewCount: true },
            })
          : [];

      let learnedCount = 0;
      let masteredCount = 0;
      for (const row of progressRows) {
        if (row.reviewCount > 0 || row.state !== 'NEW') {
          learnedCount += 1;
        }
        if (row.state === 'MASTERED') {
          masteredCount += 1;
        }
      }

      const itemCount = senseIds.length;
      const progressPercent = itemCount > 0 ? Math.round((learnedCount / itemCount) * 100) : 0;

      return {
        ...updated,
        activePublicDeckId: activePublicSnapshot?.id ?? null,
        itemCount,
        learnedCount,
        masteredCount,
        progressPercent,
      };
    });
  }

  async deleteDeck(userId: string, deckId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM decks WHERE id = ${deckId}::uuid FOR UPDATE`;

      const deck = await tx.deck.findUnique({
        where: { id: deckId },
        select: {
          id: true,
          ownerUserId: true,
          kind: true,
          visibility: true,
          moderationStatus: true,
          archivedAt: true,
          owner: { select: { status: true } },
        },
      });

      if (!deck) {
        throw new NotFoundException('Không tìm thấy bộ từ');
      }

      if (deck.ownerUserId !== userId) {
        const isPubliclyVisible =
          deck.visibility === 'PUBLIC' &&
          deck.moderationStatus === 'ACTIVE' &&
          deck.archivedAt === null &&
          deck.owner.status === 'ACTIVE';
        if (isPubliclyVisible) {
          throw new ForbiddenException('Bạn không có quyền xóa bộ từ của người khác');
        }
        throw new NotFoundException('Không tìm thấy bộ từ');
      }

      if (deck.kind === 'OFFICIAL') {
        throw new ForbiddenException('Không thể xóa bộ từ OFFICIAL qua endpoint người dùng');
      }

      if (deck.archivedAt !== null) {
        return;
      }

      const now = new Date();
      await tx.deck.update({
        where: { id: deckId },
        data: {
          archivedAt: now,
          ...(deck.visibility === 'PUBLIC' ? { visibility: 'PRIVATE' } : {}),
        },
      });
    });
  }

  async addItems(
    userId: string,
    deckId: string,
    dto: AddDeckItemsDto,
  ): Promise<AddDeckItemsResponseDto> {
    const uniqueSenseIds: string[] = [];
    const seen = new Set<string>();
    for (const senseId of dto.senseIds) {
      if (!seen.has(senseId)) {
        seen.add(senseId);
        uniqueSenseIds.push(senseId);
      }
    }
    const duplicateInputCount = dto.senseIds.length - uniqueSenseIds.length;

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.lockAndAssertEditablePrivateSourceDeck(tx, userId, deckId);

          // Verify every requested sense exists and is readable by `userId`
          // (GLOBAL, own PRIVATE, or currently in an active PUBLIC deck).
          const sourceSenses = await tx.vocabularySense.findMany({
            where: {
              id: { in: uniqueSenseIds },
              archivedAt: null,
              entry: { archivedAt: null },
            },
            select: {
              id: true,
              entry: {
                select: {
                  visibility: true,
                  ownerUserId: true,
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

          const accessibleSenseIds = new Set<string>();
          for (const sense of sourceSenses) {
            const canAccess =
              (sense.entry.visibility === 'GLOBAL' && sense.entry.ownerUserId === null) ||
              (sense.entry.visibility === 'PRIVATE' && sense.entry.ownerUserId === userId) ||
              (sense.entry.visibility === 'PUBLIC' &&
                sense.entry.owner?.status === 'ACTIVE' &&
                sense.deckItems.length > 0);
            if (canAccess) {
              accessibleSenseIds.add(sense.id);
            }
          }

          if (accessibleSenseIds.size !== uniqueSenseIds.length) {
            throw new NotFoundException(
              'Một hoặc nhiều nghĩa từ vựng không tồn tại, đã lưu trữ hoặc không có quyền truy cập',
            );
          }

          const existingItems = await tx.deckItem.findMany({
            where: { deckId },
            select: { id: true, position: true },
          });
          const existingItemIds = new Set(existingItems.map((item) => item.id));
          let maxPosition = existingItems.reduce(
            (max, item) => (item.position > max ? item.position : max),
            0,
          );

          let addedCount = 0;
          let skippedDuplicatesCount = duplicateInputCount;
          const touchedItemIds: string[] = [];

          for (const senseId of uniqueSenseIds) {
            const nextPos = maxPosition + 1;
            const rows = await tx.$queryRaw<Array<{ item_id: string }>>`
              SELECT vocabstudy_add_sense_to_user_deck(
                ${deckId}::uuid,
                ${senseId}::uuid,
                ${userId}::uuid,
                ${nextPos}::integer
              ) AS item_id
            `;
            const itemId = rows[0]?.item_id;
            if (!itemId) {
              throw new UnprocessableEntityException('Không thể thêm từ vào bộ từ');
            }

            if (existingItemIds.has(itemId)) {
              skippedDuplicatesCount += 1;
            } else {
              existingItemIds.add(itemId);
              addedCount += 1;
              maxPosition = nextPos;
            }
            if (!touchedItemIds.includes(itemId)) {
              touchedItemIds.push(itemId);
            }
          }

          const resolvedItems = await tx.deckItem.findMany({
            where: { id: { in: touchedItemIds } },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { id: true, senseId: true, position: true },
          });

          const itemRefs: AddedDeckItemRefDto[] = resolvedItems.map((item) => ({
            itemId: item.id,
            senseId: item.senseId,
            position: item.position,
          }));

          return {
            deckId,
            addedCount,
            skippedDuplicatesCount,
            items: itemRefs,
          };
        },
        { maxWait: 10_000, timeout: 30_000 },
      );
    } catch (error) {
      this.rethrowMappedDeckWorkflowError(error);
    }
  }

  async reorderItems(
    userId: string,
    deckId: string,
    dto: ReorderDeckItemsDto,
  ): Promise<ReorderDeckItemsResponseDto> {
    const uniqueOrderedIds = new Set(dto.orderedItemIds);
    if (uniqueOrderedIds.size !== dto.orderedItemIds.length) {
      throw new BadRequestException('Danh sách orderedItemIds không được chứa phần tử trùng lặp');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockAndAssertEditablePrivateSourceDeck(tx, userId, deckId);

      const existingItems = await tx.deckItem.findMany({
        where: { deckId },
        select: { id: true },
      });
      const existingIdSet = new Set(existingItems.map((item) => item.id));

      if (
        existingIdSet.size !== dto.orderedItemIds.length ||
        dto.orderedItemIds.some((id) => !existingIdSet.has(id))
      ) {
        throw new BadRequestException(
          'Danh sách orderedItemIds phải khớp chính xác toàn bộ các mục từ hiện có trong bộ từ',
        );
      }

      const orderedIdsJson = JSON.stringify(dto.orderedItemIds);
      await tx.$executeRaw`
        UPDATE deck_items AS di
        SET position = ord.pos::integer
        FROM jsonb_array_elements_text(${orderedIdsJson}::jsonb) WITH ORDINALITY AS ord(item_id, pos)
        WHERE di.id = ord.item_id::uuid
          AND di.deck_id = ${deckId}::uuid
      `;

      return {
        deckId,
        itemCount: dto.orderedItemIds.length,
        orderedItemIds: dto.orderedItemIds,
      };
    });
  }

  async removeItem(userId: string, deckId: string, itemId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockAndAssertEditablePrivateSourceDeck(tx, userId, deckId);

      const deleted = await tx.deckItem.deleteMany({
        where: { id: itemId, deckId },
      });
      if (deleted.count === 0) {
        throw new NotFoundException('Không tìm thấy mục từ trong bộ từ');
      }
    });
  }

  async publishDeck(
    userId: string,
    deckId: string,
  ): Promise<StatusWrappedResponse<PublishDeckResponseDto>> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.lockAndAssertPublishablePrivateSourceDeck(tx, userId, deckId);

          const existingSnapshot = await tx.deck.findFirst({
            where: {
              originalDeckId: deckId,
              isPublicationSnapshot: true,
              visibility: 'PUBLIC',
              archivedAt: null,
            },
            select: { id: true, publishedAt: true },
          });

          if (!existingSnapshot) {
            await this.assertDeckItemsValidForPublication(tx, deckId);
          }

          const rows = await tx.$queryRaw<Array<{ public_deck_id: string }>>`
            SELECT vocabstudy_publish_deck_copy(${deckId}::uuid, ${userId}::uuid) AS public_deck_id
          `;
          const publicDeckId = rows[0]?.public_deck_id;
          if (!publicDeckId) {
            throw new UnprocessableEntityException('Không thể xuất bản bản sao bộ từ');
          }

          const snapshot = await tx.deck.findUnique({
            where: { id: publicDeckId },
            select: { publishedAt: true },
          });

          const isNewlyPublished = !existingSnapshot;
          return {
            statusCode: isNewlyPublished ? 201 : 200,
            body: {
              sourceDeckId: deckId,
              publicDeckId,
              isNewlyPublished,
              publishedAt: snapshot?.publishedAt ?? new Date(),
            },
          };
        },
        { maxWait: 10_000, timeout: 30_000 },
      );
    } catch (error) {
      this.rethrowMappedDeckWorkflowError(error);
    }
  }

  async republishDeck(
    userId: string,
    deckId: string,
    idempotencyKey: string,
  ): Promise<IdempotentExecutionResult<RepublishDeckResponseDto>> {
    try {
      return await this.idempotencyService.execute<RepublishDeckResponseDto>({
        userId,
        action: 'REPUBLISH_DECK',
        idempotencyKey,
        requestPayload: {
          action: 'REPUBLISH_DECK',
          deckId,
        },
        work: async (tx) => {
          await this.lockAndAssertPublishablePrivateSourceDeck(tx, userId, deckId);

          // Fallback check if idempotency_records expired after 24h while decks.publication_request_key still exists.
          const existingByRequestKey = await tx.deck.findFirst({
            where: {
              originalDeckId: deckId,
              isPublicationSnapshot: true,
              publicationRequestKey: idempotencyKey,
            },
            select: { id: true, publishedAt: true },
          });

          if (!existingByRequestKey) {
            await this.assertDeckItemsValidForPublication(tx, deckId);
          }

          const rows = await tx.$queryRaw<Array<{ public_deck_id: string }>>`
            SELECT vocabstudy_republish_deck_copy(
              ${deckId}::uuid,
              ${userId}::uuid,
              ${idempotencyKey}::text
            ) AS public_deck_id
          `;
          const publicDeckId = rows[0]?.public_deck_id;
          if (!publicDeckId) {
            throw new UnprocessableEntityException('Không thể xuất bản phiên bản mới cho bộ từ');
          }

          const snapshot = await tx.deck.findUnique({
            where: { id: publicDeckId },
            select: { publishedAt: true },
          });

          const body: RepublishDeckResponseDto = {
            sourceDeckId: deckId,
            publicDeckId,
            requestKey: idempotencyKey,
            publishedAt: (snapshot?.publishedAt ?? new Date()).toISOString(),
          };

          return {
            resourceId: publicDeckId,
            responseStatus: existingByRequestKey ? 200 : 201,
            body,
          };
        },
      });
    } catch (error) {
      this.rethrowMappedDeckWorkflowError(error);
    }
  }

  async cloneDeck(
    userId: string,
    deckId: string,
    idempotencyKey: string,
    dto: CloneDeckDto = {},
  ): Promise<IdempotentExecutionResult<CloneDeckResponseDto>> {
    const safeDto = dto ?? {};
    const normalizedTitle = safeDto.title !== undefined ? safeDto.title.trim() : null;
    const normalizedFolderId = safeDto.folderId ?? null;

    try {
      return await this.idempotencyService.execute<CloneDeckResponseDto>({
        userId,
        action: 'CLONE_DECK',
        idempotencyKey,
        requestPayload: {
          action: 'CLONE_DECK',
          deckId,
          title: normalizedTitle,
          folderId: normalizedFolderId,
        },
        work: async (tx) => {
          const sourceDeck = await tx.deck.findUnique({
            where: { id: deckId },
            select: {
              id: true,
              ownerUserId: true,
              title: true,
              description: true,
              coverUrl: true,
              visibility: true,
              moderationStatus: true,
              archivedAt: true,
              owner: { select: { status: true } },
            },
          });

          const isReadablePublic = Boolean(
            sourceDeck &&
            sourceDeck.visibility === 'PUBLIC' &&
            sourceDeck.moderationStatus === 'ACTIVE' &&
            sourceDeck.archivedAt === null &&
            sourceDeck.owner.status === 'ACTIVE',
          );
          const isReadableOwn = Boolean(
            sourceDeck && sourceDeck.ownerUserId === userId && sourceDeck.archivedAt === null,
          );

          if (!sourceDeck || (!isReadablePublic && !isReadableOwn)) {
            throw new NotFoundException('Không tìm thấy bộ từ để sao chép');
          }

          await tx.$executeRaw`SELECT id FROM decks WHERE id = ${sourceDeck.id}::uuid FOR SHARE`;

          if (await this.isDeckLineageModerated(tx, sourceDeck.id, userId)) {
            throw new ForbiddenException(
              'Không thể sao chép bộ từ có nguồn gốc đang bị quản trị viên tạm ẩn hoặc gỡ bỏ',
            );
          }

          if (normalizedFolderId !== null) {
            const folder = await tx.deckFolder.findFirst({
              where: { id: normalizedFolderId, ownerUserId: userId },
              select: { id: true },
            });
            if (!folder) {
              throw new NotFoundException('Không tìm thấy thư mục đích');
            }
          }

          const targetTitle = normalizedTitle ?? this.buildDefaultCloneTitle(sourceDeck.title);
          // Never copy another user's coverUrl so media ownership isolation stays intact.
          const targetCoverUrl = sourceDeck.ownerUserId === userId ? sourceDeck.coverUrl : null;

          const clonedDeck = await tx.deck.create({
            data: {
              ownerUserId: userId,
              originalDeckId: sourceDeck.id,
              isPublicationSnapshot: false,
              folderId: normalizedFolderId,
              kind: 'USER',
              title: targetTitle,
              description: sourceDeck.description,
              coverUrl: targetCoverUrl,
              visibility: 'PRIVATE',
              moderationStatus: 'ACTIVE',
            },
            select: {
              id: true,
              title: true,
              folderId: true,
              createdAt: true,
            },
          });

          const sourceItems = await tx.deckItem.findMany({
            where: {
              deckId: sourceDeck.id,
              ...ACTIVE_DECK_ITEM_WHERE,
            },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: { senseId: true },
          });

          const insertedItemIds = new Set<string>();
          let nextPosition = 1;
          for (const sourceItem of sourceItems) {
            const rows = await tx.$queryRaw<Array<{ item_id: string }>>`
              SELECT vocabstudy_add_sense_to_user_deck(
                ${clonedDeck.id}::uuid,
                ${sourceItem.senseId}::uuid,
                ${userId}::uuid,
                ${nextPosition}::integer
              ) AS item_id
            `;
            const itemId = rows[0]?.item_id;
            if (itemId && !insertedItemIds.has(itemId)) {
              insertedItemIds.add(itemId);
              nextPosition += 1;
            }
          }

          const body: CloneDeckResponseDto = {
            sourceDeckId: sourceDeck.id,
            clonedDeckId: clonedDeck.id,
            title: clonedDeck.title,
            folderId: clonedDeck.folderId,
            itemCount: insertedItemIds.size,
            createdAt: clonedDeck.createdAt.toISOString(),
          };

          return {
            resourceId: clonedDeck.id,
            responseStatus: 201,
            body,
          };
        },
      });
    } catch (error) {
      this.rethrowMappedDeckWorkflowError(error);
    }
  }

  async bookmarkDeck(userId: string, deckId: string): Promise<BookmarkDeckResponseDto> {
    const publicDeck = await this.prisma.deck.findFirst({
      where: {
        id: deckId,
        ...ACTIVE_PUBLIC_DECK_WHERE,
      },
      select: { id: true },
    });

    if (!publicDeck) {
      throw new NotFoundException('Không tìm thấy bộ từ công khai hợp lệ để lưu');
    }

    try {
      const bookmark = await this.prisma.deckBookmark.upsert({
        where: { userId_deckId: { userId, deckId } },
        create: { userId, deckId },
        update: {},
        select: { deckId: true, savedAt: true },
      });

      return {
        deckId: bookmark.deckId,
        bookmarked: true,
        savedAt: bookmark.savedAt,
      };
    } catch (error) {
      const pgText = extractPgErrorText(error);
      if (pgText.includes('Cannot bookmark a non-public deck')) {
        throw new NotFoundException('Không tìm thấy bộ từ công khai hợp lệ để lưu');
      }
      throw error;
    }
  }

  async unbookmarkDeck(userId: string, deckId: string): Promise<void> {
    await this.prisma.deckBookmark.deleteMany({
      where: { userId, deckId },
    });
  }

  async reportDeck(
    userId: string,
    deckId: string,
    dto: CreateDeckReportDto,
  ): Promise<CreateDeckReportResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const lockKey = `deck-report|${userId}|${deckId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const deck = await tx.deck.findFirst({
        where: {
          id: deckId,
          ...ACTIVE_PUBLIC_DECK_WHERE,
        },
        select: { id: true, ownerUserId: true },
      });

      if (!deck) {
        throw new NotFoundException('Không tìm thấy bộ từ công khai để báo cáo');
      }

      if (deck.ownerUserId === userId) {
        throw new BadRequestException('Bạn không thể tự báo cáo bộ từ của chính mình');
      }

      const existingOpen = await tx.contentReport.findFirst({
        where: {
          reporterId: userId,
          deckId,
          status: { in: ['OPEN', 'REVIEWING'] },
        },
        select: { id: true },
      });

      if (existingOpen) {
        throw new ConflictException('Bạn đã gửi báo cáo cho bộ từ này và đang chờ xử lý');
      }

      const created = await tx.contentReport.create({
        data: {
          reporterId: userId,
          deckId,
          reason: dto.reason,
          details: dto.details ?? null,
          status: 'OPEN',
        },
        select: {
          id: true,
          deckId: true,
          reason: true,
          details: true,
          status: true,
          createdAt: true,
        },
      });

      return created;
    });
  }

  private async lockAndAssertEditablePrivateSourceDeck(
    tx: Prisma.TransactionClient,
    userId: string,
    deckId: string,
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
        moderationStatus: true,
        archivedAt: true,
        owner: { select: { status: true } },
      },
    });

    if (!deck || deck.archivedAt !== null) {
      throw new NotFoundException('Không tìm thấy bộ từ');
    }

    if (deck.ownerUserId !== userId) {
      const isPubliclyVisible =
        deck.visibility === 'PUBLIC' &&
        deck.moderationStatus === 'ACTIVE' &&
        deck.owner.status === 'ACTIVE';
      if (isPubliclyVisible) {
        throw new ForbiddenException('Bạn không có quyền chỉnh sửa bộ từ này');
      }
      throw new NotFoundException('Không tìm thấy bộ từ');
    }

    if (deck.isPublicationSnapshot || deck.visibility !== 'PRIVATE' || deck.kind !== 'USER') {
      throw new ForbiddenException(
        'Không thể chỉnh sửa trực tiếp bản sao công khai (PUBLIC) hoặc bộ từ OFFICIAL. Hãy chỉnh sửa bộ nguồn PRIVATE rồi xuất bản phiên bản mới',
      );
    }
  }

  private async isDeckLineageModerated(
    tx: Prisma.TransactionClient,
    deckId: string,
    actorUserId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ is_moderated: boolean }>>`
      SELECT vocabstudy_deck_lineage_is_moderated(
        ${deckId}::uuid,
        ${actorUserId}::uuid
      ) AS is_moderated
    `;
    return Boolean(rows[0]?.is_moderated);
  }

  private async lockAndAssertPublishablePrivateSourceDeck(
    tx: Prisma.TransactionClient,
    userId: string,
    deckId: string,
  ): Promise<void> {
    await this.lockAndAssertEditablePrivateSourceDeck(tx, userId, deckId);

    const deck = await tx.deck.findUnique({
      where: { id: deckId },
      select: { moderationStatus: true },
    });
    if (!deck || deck.moderationStatus !== 'ACTIVE') {
      throw new ForbiddenException('Bộ từ này hiện không đủ điều kiện xuất bản');
    }

    // Walk full original_deck_id ancestor lineage + same-owner historical snapshots (active or archived)
    // so neither Republish, DELETE + Publish, nor Clone (before or after moderation) + Publish can bypass moderation.
    if (await this.isDeckLineageModerated(tx, deckId, userId)) {
      throw new ForbiddenException(
        'Bộ từ hoặc nguồn gốc của bộ từ này đã bị quản trị viên tạm ẩn hoặc gỡ bỏ; chỉ quản trị viên mới có quyền gỡ chặn kiểm duyệt',
      );
    }
  }

  private async assertDeckItemsValidForPublication(
    tx: Prisma.TransactionClient,
    deckId: string,
  ): Promise<void> {
    const totalItems = await tx.deckItem.count({ where: { deckId } });
    const archivedItems = await tx.deckItem.count({
      where: {
        deckId,
        OR: [
          { sense: { archivedAt: { not: null } } },
          { sense: { entry: { archivedAt: { not: null } } } },
        ],
      },
    });

    if (totalItems === 0) {
      throw new UnprocessableEntityException(
        'Bộ từ phải có ít nhất 1 từ vựng trước khi xuất bản công khai',
      );
    }

    if (totalItems > MAX_PUBLISH_ITEMS) {
      throw new UnprocessableEntityException(
        `Bộ từ vượt quá giới hạn tối đa ${MAX_PUBLISH_ITEMS} từ khi xuất bản`,
      );
    }

    if (archivedItems > 0) {
      throw new UnprocessableEntityException(
        'Bộ từ đang chứa từ vựng đã bị lưu trữ, vui lòng gỡ bỏ trước khi xuất bản',
      );
    }
  }

  private buildDefaultCloneTitle(sourceTitle: string): string {
    const trimmed = sourceTitle.trim();
    const maxBaseLength = DECK_TITLE_MAX_LENGTH - CLONE_TITLE_SUFFIX.length;
    const base =
      trimmed.length > maxBaseLength ? trimmed.slice(0, maxBaseLength).trimEnd() : trimmed;
    return `${base}${CLONE_TITLE_SUFFIX}`;
  }

  private rethrowMappedDeckWorkflowError(error: unknown): never {
    if (
      error instanceof BadRequestException ||
      error instanceof ConflictException ||
      error instanceof ForbiddenException ||
      error instanceof NotFoundException ||
      error instanceof UnprocessableEntityException
    ) {
      throw error;
    }

    const pgText = extractPgErrorText(error);
    if (pgText.includes('Deck exceeds the 2000-item publication limit')) {
      throw new UnprocessableEntityException(
        `Bộ từ vượt quá giới hạn tối đa ${MAX_PUBLISH_ITEMS} từ khi xuất bản`,
      );
    }
    if (
      pgText.includes('Source sense not available') ||
      pgText.includes('Source vocabulary entry not available') ||
      pgText.includes('Archived vocabulary cannot be added')
    ) {
      throw new UnprocessableEntityException('Từ vựng nguồn đã bị lưu trữ hoặc không khả dụng');
    }
    if (pgText.includes('Cannot import another user private vocabulary')) {
      throw new NotFoundException('Không tìm thấy nghĩa từ vựng hợp lệ để nhập');
    }
    if (
      pgText.includes('Deck publication has been moderated') ||
      pgText.includes('Cannot publish a public copy of this deck') ||
      pgText.includes('Cannot republish this deck') ||
      pgText.includes('Destination deck unavailable or actor is not its owner')
    ) {
      throw new ForbiddenException('Không thể thực hiện thao tác trên bộ từ này');
    }
    if (pgText.includes('Republish requires an Idempotency-Key')) {
      throw new BadRequestException('Thiếu hoặc sai định dạng header Idempotency-Key');
    }

    throw error;
  }
}
