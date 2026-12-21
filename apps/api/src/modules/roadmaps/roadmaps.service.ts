import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { SrsState } from '../../../generated/prisma/enums';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import type { ListRoadmapsQueryDto, RoadmapDeckDetailQueryDto } from './dto/roadmap-query.dto';
import type {
  RoadmapDeckDetailResponseDto,
  RoadmapDeckSummaryDto,
  RoadmapDeckWordItemDto,
  RoadmapDetailResponseDto,
  RoadmapListItemDto,
  RoadmapListResponseDto,
} from './dto/roadmap-response.dto';
import {
  computeAvailableStudyModes,
  computeRoadmapAggregateProgress,
  computeRoadmapDeckProgress,
  type SenseProgressSnapshot,
  SRS_STATE_SORT_RANK,
} from './roadmap-progress.util';

const ROADMAP_SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 100;

const ACTIVE_OFFICIAL_ROADMAP_DECK_WHERE: Prisma.DeckWhereInput = {
  kind: 'OFFICIAL',
  visibility: 'PUBLIC',
  moderationStatus: 'ACTIVE',
  archivedAt: null,
};

const ACTIVE_OFFICIAL_DECK_ITEM_WHERE: Prisma.DeckItemWhereInput = {
  sense: {
    archivedAt: null,
    entry: {
      visibility: 'GLOBAL',
      ownerUserId: null,
      archivedAt: null,
    },
  },
};

@Injectable()
export class RoadmapsService {
  constructor(private readonly prisma: PrismaService) {}

  async listRoadmaps(
    user: AuthUser | undefined,
    query: ListRoadmapsQueryDto,
  ): Promise<RoadmapListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.LearningPathWhereInput = {
      isPublished: true,
      ...(query.category ? { category: { equals: query.category, mode: 'insensitive' } } : {}),
      ...(query.level ? { level: { equals: query.level, mode: 'insensitive' } } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { category: { contains: search, mode: 'insensitive' } },
              { level: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const sortBy = query.sortBy ?? 'publishedAt';
    const sortOrder = query.sortOrder ?? (sortBy === 'title' ? 'asc' : 'desc');
    let orderBy: Prisma.LearningPathOrderByWithRelationInput[];
    if (sortBy === 'title') {
      orderBy = [{ title: sortOrder }, { id: 'asc' }];
    } else if (sortBy === 'createdAt') {
      orderBy = [{ createdAt: sortOrder }, { id: 'asc' }];
    } else {
      orderBy = [{ publishedAt: sortOrder }, { id: 'asc' }];
    }

    const [paths, total] = await Promise.all([
      this.prisma.learningPath.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        select: {
          id: true,
          slug: true,
          title: true,
          description: true,
          coverUrl: true,
          category: true,
          level: true,
          publishedAt: true,
        },
      }),
      this.prisma.learningPath.count({ where }),
    ]);

    const pathIds = paths.map((p) => p.id);
    const pathLinks =
      pathIds.length > 0
        ? await this.prisma.learningPathDeck.findMany({
            where: {
              pathId: { in: pathIds },
              deck: ACTIVE_OFFICIAL_ROADMAP_DECK_WHERE,
            },
            orderBy: [{ position: 'asc' }, { deckId: 'asc' }],
            select: { pathId: true, deckId: true },
          })
        : [];

    const deckIdsByPath = new Map<string, string[]>();
    const allDeckIds = new Set<string>();
    for (const link of pathLinks) {
      const list = deckIdsByPath.get(link.pathId) ?? [];
      list.push(link.deckId);
      deckIdsByPath.set(link.pathId, list);
      allDeckIds.add(link.deckId);
    }

    const deckItems =
      allDeckIds.size > 0
        ? await this.prisma.deckItem.findMany({
            where: {
              deckId: { in: Array.from(allDeckIds) },
              ...ACTIVE_OFFICIAL_DECK_ITEM_WHERE,
            },
            select: { deckId: true, senseId: true },
          })
        : [];

    const senseIdsByDeck = new Map<string, string[]>();
    const allSenseIds = new Set<string>();
    for (const item of deckItems) {
      const list = senseIdsByDeck.get(item.deckId) ?? [];
      list.push(item.senseId);
      senseIdsByDeck.set(item.deckId, list);
      allSenseIds.add(item.senseId);
    }

    const progressMap = await this.loadUserProgressMap(user?.id, allSenseIds);

    const items: RoadmapListItemDto[] = paths.map((path) => {
      const deckIds = deckIdsByPath.get(path.id) ?? [];
      let wordCount = 0;
      const deckStatuses = deckIds.map((deckId) => {
        const senseIds = senseIdsByDeck.get(deckId) ?? [];
        wordCount += senseIds.length;
        return computeRoadmapDeckProgress(senseIds, progressMap).status;
      });

      return {
        id: path.id,
        slug: path.slug,
        title: path.title,
        description: path.description,
        coverUrl: path.coverUrl,
        category: path.category,
        level: path.level,
        deckCount: deckIds.length,
        wordCount,
        publishedAt: path.publishedAt,
        progress: user ? computeRoadmapAggregateProgress(deckStatuses) : null,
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

  async getRoadmapDetail(
    user: AuthUser | undefined,
    rawSlug: string,
  ): Promise<RoadmapDetailResponseDto> {
    const slug = this.normalizeAndValidateSlug(rawSlug);

    const path = await this.prisma.learningPath.findFirst({
      where: { slug, isPublished: true },
      select: {
        id: true,
        slug: true,
        title: true,
        description: true,
        coverUrl: true,
        category: true,
        level: true,
        publishedAt: true,
        deckLinks: {
          where: { deck: ACTIVE_OFFICIAL_ROADMAP_DECK_WHERE },
          orderBy: [{ position: 'asc' }, { deckId: 'asc' }],
          select: {
            position: true,
            deck: {
              select: {
                id: true,
                title: true,
                description: true,
                coverUrl: true,
              },
            },
          },
        },
      },
    });

    if (!path) {
      throw new NotFoundException('Không tìm thấy lộ trình học');
    }

    const deckIds = path.deckLinks.map((link) => link.deck.id);
    const deckItems =
      deckIds.length > 0
        ? await this.prisma.deckItem.findMany({
            where: {
              deckId: { in: deckIds },
              ...ACTIVE_OFFICIAL_DECK_ITEM_WHERE,
            },
            select: { deckId: true, senseId: true },
          })
        : [];

    const senseIdsByDeck = new Map<string, string[]>();
    const allSenseIds = new Set<string>();
    for (const item of deckItems) {
      const list = senseIdsByDeck.get(item.deckId) ?? [];
      list.push(item.senseId);
      senseIdsByDeck.set(item.deckId, list);
      allSenseIds.add(item.senseId);
    }

    const progressMap = await this.loadUserProgressMap(user?.id, allSenseIds);

    let wordCount = 0;
    const decks: RoadmapDeckSummaryDto[] = path.deckLinks.map((link) => {
      const senseIds = senseIdsByDeck.get(link.deck.id) ?? [];
      wordCount += senseIds.length;
      const deckProgress = computeRoadmapDeckProgress(senseIds, progressMap);

      return {
        id: link.deck.id,
        position: link.position,
        title: link.deck.title,
        description: link.deck.description,
        coverUrl: link.deck.coverUrl,
        itemCount: deckProgress.totalCount,
        status: deckProgress.status,
        learnedCount: deckProgress.learnedCount,
        qualifiedCount: deckProgress.qualifiedCount,
        masteredCount: deckProgress.masteredCount,
        totalCount: deckProgress.totalCount,
        completionPercent: deckProgress.completionPercent,
      };
    });

    return {
      id: path.id,
      slug: path.slug,
      title: path.title,
      description: path.description,
      coverUrl: path.coverUrl,
      category: path.category,
      level: path.level,
      deckCount: decks.length,
      wordCount,
      publishedAt: path.publishedAt,
      progress: user ? computeRoadmapAggregateProgress(decks.map((d) => d.status)) : null,
      decks,
    };
  }

  async getRoadmapDeckDetail(
    user: AuthUser | undefined,
    rawSlug: string,
    deckId: string,
    query: RoadmapDeckDetailQueryDto,
  ): Promise<RoadmapDeckDetailResponseDto> {
    const slug = this.normalizeAndValidateSlug(rawSlug);

    const path = await this.prisma.learningPath.findFirst({
      where: { slug, isPublished: true },
      select: {
        id: true,
        slug: true,
        title: true,
        category: true,
        level: true,
        deckLinks: {
          where: { deck: ACTIVE_OFFICIAL_ROADMAP_DECK_WHERE },
          orderBy: [{ position: 'asc' }, { deckId: 'asc' }],
          select: {
            position: true,
            deck: {
              select: {
                id: true,
                title: true,
                description: true,
                coverUrl: true,
              },
            },
          },
        },
      },
    });

    if (!path) {
      throw new NotFoundException('Không tìm thấy lộ trình học');
    }

    const deckIndex = path.deckLinks.findIndex((link) => link.deck.id === deckId);
    if (deckIndex === -1) {
      throw new NotFoundException('Không tìm thấy bộ từ trong lộ trình này');
    }

    const currentLink = path.deckLinks[deckIndex];
    const previousLink = deckIndex > 0 ? path.deckLinks[deckIndex - 1] : null;
    const nextLink = deckIndex < path.deckLinks.length - 1 ? path.deckLinks[deckIndex + 1] : null;

    const rawItems = await this.prisma.deckItem.findMany({
      where: {
        deckId,
        ...ACTIVE_OFFICIAL_DECK_ITEM_WHERE,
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
                normalizedTerm: true,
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

    const allSenseIds = rawItems.map((item) => item.sense.id);
    const senseIdSet = new Set(allSenseIds);

    const [progressMap, savedRows] = await Promise.all([
      this.loadUserProgressMap(user?.id, senseIdSet),
      user && allSenseIds.length > 0
        ? this.prisma.userVocabulary.findMany({
            where: { userId: user.id, senseId: { in: allSenseIds } },
            select: { senseId: true, personalNote: true },
          })
        : Promise.resolve([]),
    ]);
    const savedMap = new Map(savedRows.map((row) => [row.senseId, row]));

    // Always compute overall deck progress across ALL active items BEFORE applying search/srsState filters.
    const deckProgress = computeRoadmapDeckProgress(allSenseIds, progressMap);

    const normalizedSearch = query.search?.trim().toLowerCase();
    const mappedWithMeta = rawItems.map((item) => {
      const progress = progressMap.get(item.sense.id);
      const effectiveSrsState: SrsState = progress?.state ?? 'NEW';
      const saved = savedMap.get(item.sense.id);

      const dto: RoadmapDeckWordItemDto = {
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
              srsState: effectiveSrsState,
            }
          : {}),
      };

      return {
        dto,
        normalizedTerm: item.sense.entry.normalizedTerm,
        effectiveSrsState,
      };
    });

    const filtered = mappedWithMeta.filter((entry) => {
      if (query.srsState && entry.effectiveSrsState !== query.srsState) {
        return false;
      }
      if (normalizedSearch) {
        const termMatches = entry.normalizedTerm.includes(normalizedSearch);
        const meaningViMatches =
          entry.dto.meaningVi?.toLowerCase().includes(normalizedSearch) ?? false;
        const definitionEnMatches =
          entry.dto.definitionEn?.toLowerCase().includes(normalizedSearch) ?? false;
        if (!termMatches && !meaningViMatches && !definitionEnMatches) {
          return false;
        }
      }
      return true;
    });

    const sortBy = query.sortBy ?? 'position';
    const sortDirection = query.sortOrder === 'desc' ? -1 : 1;

    filtered.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'term') {
        diff = a.normalizedTerm.localeCompare(b.normalizedTerm, 'en');
      } else if (sortBy === 'srsState') {
        diff = SRS_STATE_SORT_RANK[a.effectiveSrsState] - SRS_STATE_SORT_RANK[b.effectiveSrsState];
      } else {
        diff = a.dto.position - b.dto.position;
      }

      if (diff !== 0) {
        return diff * sortDirection;
      }
      if (a.dto.position !== b.dto.position) {
        return a.dto.position - b.dto.position;
      }
      return a.dto.itemId.localeCompare(b.dto.itemId, 'en');
    });

    const items = filtered.map((entry) => entry.dto);
    const availableModes = computeAvailableStudyModes(
      rawItems.map((item) => ({
        normalizedTerm: item.sense.entry.normalizedTerm,
        meaningVi: item.sense.meaningVi,
        definitionEn: item.sense.definitionEn,
      })),
    );

    return {
      id: currentLink.deck.id,
      position: currentLink.position,
      title: currentLink.deck.title,
      description: currentLink.deck.description,
      coverUrl: currentLink.deck.coverUrl,
      roadmap: {
        id: path.id,
        slug: path.slug,
        title: path.title,
        category: path.category,
        level: path.level,
      },
      navigation: {
        previousDeck: previousLink
          ? {
              id: previousLink.deck.id,
              position: previousLink.position,
              title: previousLink.deck.title,
            }
          : null,
        nextDeck: nextLink
          ? {
              id: nextLink.deck.id,
              position: nextLink.position,
              title: nextLink.deck.title,
            }
          : null,
      },
      status: deckProgress.status,
      learnedCount: deckProgress.learnedCount,
      qualifiedCount: deckProgress.qualifiedCount,
      masteredCount: deckProgress.masteredCount,
      totalCount: deckProgress.totalCount,
      completionPercent: deckProgress.completionPercent,
      availableModes,
      filteredCount: items.length,
      items,
    };
  }

  private normalizeAndValidateSlug(rawSlug: string): string {
    const slug = rawSlug.trim().toLowerCase();
    if (!slug || slug.length > MAX_SLUG_LENGTH || !ROADMAP_SLUG_REGEX.test(slug)) {
      throw new NotFoundException('Không tìm thấy lộ trình học');
    }
    return slug;
  }

  private async loadUserProgressMap(
    userId: string | undefined,
    senseIds: ReadonlySet<string>,
  ): Promise<Map<string, SenseProgressSnapshot>> {
    if (!userId || senseIds.size === 0) {
      return new Map();
    }

    const rows = await this.prisma.userWordProgress.findMany({
      where: {
        userId,
        senseId: { in: Array.from(senseIds) },
      },
      select: {
        senseId: true,
        state: true,
        reviewCount: true,
      },
    });

    return new Map(
      rows.map((row) => [
        row.senseId,
        {
          state: row.state,
          reviewCount: row.reviewCount,
        },
      ]),
    );
  }
}
