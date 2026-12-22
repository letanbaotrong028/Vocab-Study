import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { RecallRating, SrsState } from '../../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import type { ListDueSrsQueryDto, SrsProgressHistoryQueryDto } from './dto/srs-query.dto';
import type {
  SrsDueItemDto,
  SrsDueListResponseDto,
  SrsProgressMetricsDto,
  SrsReviewLogItemDto,
  SrsSenseProgressResponseDto,
  SrsSummaryResponseDto,
} from './dto/srs-response.dto';
import { calculateSm2Review, isSessionEligibleForSrs, SM2_DEFAULT_EASE_FACTOR } from './sm2.util';
import { ACTIVE_PUBLIC_DECK_WHERE, buildReadableProgressSenseWhere } from './srs-visibility.util';

const MS_PER_DAY = 86_400_000;

export interface ApplySrsReviewParams {
  tx: Prisma.TransactionClient;
  userId: string;
  senseId: string;
  studyAnswerId: string;
  rating: RecallRating;
  reviewedAt?: Date;
  expectedRowVersion?: number;
}

export interface AppliedSrsProgressSnapshot {
  state: SrsState;
  repetitionCount: number;
  intervalDays: number;
  easeFactor: number;
  dueAt: Date | null;
  lastReviewedAt: Date | null;
  reviewCount: number;
  lapseCount: number;
  rowVersion: number;
}

export interface ApplySrsReviewResult {
  wasNewlyApplied: boolean;
  progress: AppliedSrsProgressSnapshot;
  reviewLogId: string;
}

@Injectable()
export class SrsService {
  constructor(private readonly prisma: PrismaService) {}

  async listDue(userId: string, query: ListDueSrsQueryDto): Promise<SrsDueListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const now = new Date();

    if (query.deckId) {
      await this.assertDeckReadableByUser(userId, query.deckId);
    }

    const where: Prisma.UserWordProgressWhereInput = {
      userId,
      dueAt: { lte: now },
      sense: {
        ...buildReadableProgressSenseWhere(userId),
        ...(query.deckId ? { deckItems: { some: { deckId: query.deckId } } } : {}),
      },
    };

    const [rows, total] = await Promise.all([
      this.prisma.userWordProgress.findMany({
        where,
        orderBy: [{ dueAt: 'asc' }, { senseId: 'asc' }],
        skip,
        take: limit,
        select: {
          senseId: true,
          state: true,
          repetitionCount: true,
          intervalDays: true,
          easeFactor: true,
          dueAt: true,
          lastReviewedAt: true,
          reviewCount: true,
          lapseCount: true,
          rowVersion: true,
          sense: {
            select: {
              id: true,
              entryId: true,
              partOfSpeech: true,
              meaningVi: true,
              definitionEn: true,
              entry: {
                select: {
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
      }),
      this.prisma.userWordProgress.count({ where }),
    ]);

    const senseIds = rows.map((row) => row.senseId);
    const savedRows =
      senseIds.length > 0
        ? await this.prisma.userVocabulary.findMany({
            where: { userId, senseId: { in: senseIds } },
            select: { senseId: true, personalNote: true },
          })
        : [];
    const savedMap = new Map(savedRows.map((row) => [row.senseId, row]));

    const items: SrsDueItemDto[] = rows.map((row) => {
      const saved = savedMap.get(row.senseId);
      return {
        senseId: row.senseId,
        entryId: row.sense.entryId,
        term: row.sense.entry.term,
        language: row.sense.entry.language,
        ipa: row.sense.entry.ipa,
        audioUrl: row.sense.entry.audioUrl,
        partOfSpeech: row.sense.partOfSpeech,
        meaningVi: row.sense.meaningVi,
        definitionEn: row.sense.definitionEn,
        examples: row.sense.examples,
        state: row.state,
        repetitionCount: row.repetitionCount,
        intervalDays: row.intervalDays,
        easeFactor: Number(row.easeFactor),
        dueAt: row.dueAt ?? now,
        lastReviewedAt: row.lastReviewedAt,
        reviewCount: row.reviewCount,
        lapseCount: row.lapseCount,
        rowVersion: row.rowVersion,
        isSaved: Boolean(saved),
        personalNote: saved?.personalNote ?? null,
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

  async getSummary(userId: string): Promise<SrsSummaryResponseDto> {
    const now = new Date();
    const in24Hours = new Date(now.getTime() + MS_PER_DAY);
    const readableSenseWhere = buildReadableProgressSenseWhere(userId);

    const [
      groupedStates,
      newCountRows,
      dueCountToday,
      upcomingDue24h,
      reviewLogCount,
      progressSum,
    ] = await Promise.all([
      this.prisma.userWordProgress.groupBy({
        by: ['state'],
        where: {
          userId,
          sense: readableSenseWhere,
        },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<Array<{ new_count: number }>>`
          SELECT COUNT(DISTINCT s.id)::int AS new_count
          FROM vocabulary_senses s
          JOIN vocabulary_entries e ON e.id = s.entry_id
          LEFT JOIN users e_owner ON e_owner.id = e.owner_user_id
          WHERE s.archived_at IS NULL
            AND e.archived_at IS NULL
            AND (
              (
                EXISTS (
                  SELECT 1
                  FROM user_word_progress uwp
                  WHERE uwp.user_id = ${userId}::uuid
                    AND uwp.sense_id = s.id
                    AND uwp.state = 'NEW'
                )
                AND NOT (e.visibility = 'PRIVATE' AND e.owner_user_id IS DISTINCT FROM ${userId}::uuid)
                AND NOT (e.visibility = 'PUBLIC' AND e_owner.status IS DISTINCT FROM 'ACTIVE')
                AND NOT (
                  e.visibility = 'PUBLIC'
                  AND EXISTS (
                    SELECT 1
                    FROM deck_items di_mod
                    JOIN decks d_mod ON d_mod.id = di_mod.deck_id
                    WHERE di_mod.sense_id = s.id
                      AND d_mod.moderation_status IN ('HIDDEN', 'REMOVED')
                  )
                  AND NOT EXISTS (
                    SELECT 1
                    FROM deck_items di_pub
                    JOIN decks d_pub ON d_pub.id = di_pub.deck_id
                    JOIN users u_pub ON u_pub.id = d_pub.owner_user_id
                    WHERE di_pub.sense_id = s.id
                      AND d_pub.visibility = 'PUBLIC'
                      AND d_pub.moderation_status = 'ACTIVE'
                      AND d_pub.archived_at IS NULL
                      AND u_pub.status = 'ACTIVE'
                  )
                )
              )
              OR (
                NOT EXISTS (
                  SELECT 1
                  FROM user_word_progress uwp
                  WHERE uwp.user_id = ${userId}::uuid
                    AND uwp.sense_id = s.id
                )
                AND (
                  (
                    EXISTS (
                      SELECT 1
                      FROM user_vocabulary uv
                      WHERE uv.user_id = ${userId}::uuid
                        AND uv.sense_id = s.id
                    )
                    AND (
                      (e.visibility = 'GLOBAL' AND e.owner_user_id IS NULL)
                      OR (e.visibility = 'PRIVATE' AND e.owner_user_id = ${userId}::uuid)
                      OR (
                        e.visibility = 'PUBLIC'
                        AND EXISTS (
                          SELECT 1
                          FROM deck_items di_pub
                          JOIN decks d_pub ON d_pub.id = di_pub.deck_id
                          JOIN users u_pub ON u_pub.id = d_pub.owner_user_id
                          WHERE di_pub.sense_id = s.id
                            AND d_pub.visibility = 'PUBLIC'
                            AND d_pub.moderation_status = 'ACTIVE'
                            AND d_pub.archived_at IS NULL
                            AND u_pub.status = 'ACTIVE'
                        )
                      )
                    )
                  )
                  OR EXISTS (
                    SELECT 1
                    FROM deck_items di
                    JOIN decks d ON d.id = di.deck_id
                    WHERE di.sense_id = s.id
                      AND d.owner_user_id = ${userId}::uuid
                      AND d.kind = 'USER'
                      AND d.visibility = 'PRIVATE'
                      AND d.is_publication_snapshot = false
                      AND d.archived_at IS NULL
                  )
                )
              )
            )
        `,
      this.prisma.userWordProgress.count({
        where: {
          userId,
          dueAt: { lte: now },
          sense: readableSenseWhere,
        },
      }),
      this.prisma.userWordProgress.count({
        where: {
          userId,
          dueAt: { gt: now, lte: in24Hours },
          sense: readableSenseWhere,
        },
      }),
      this.prisma.reviewLog.count({ where: { userId } }),
      this.prisma.userWordProgress.aggregate({
        where: { userId },
        _sum: { reviewCount: true },
      }),
    ]);

    const counts = {
      NEW: newCountRows[0]?.new_count ?? 0,
      LEARNING: 0,
      REVIEW: 0,
      MASTERED: 0,
    };

    for (const row of groupedStates) {
      if (row.state === 'LEARNING') {
        counts.LEARNING = row._count._all;
      } else if (row.state === 'REVIEW') {
        counts.REVIEW = row._count._all;
      } else if (row.state === 'MASTERED') {
        counts.MASTERED = row._count._all;
      }
    }

    const totalTrackedWords = counts.NEW + counts.LEARNING + counts.REVIEW + counts.MASTERED;
    const totalReviews = Math.max(reviewLogCount, progressSum._sum.reviewCount ?? 0);

    return {
      counts,
      dueCountToday,
      upcomingDue24h,
      totalTrackedWords,
      totalReviews,
    };
  }

  async getSenseProgress(
    userId: string,
    senseId: string,
    query: SrsProgressHistoryQueryDto,
  ): Promise<SrsSenseProgressResponseDto> {
    const logLimit = query.limit ?? 20;
    const now = new Date();

    const [sense, progressRow, reviewLogRows, savedRow] = await Promise.all([
      this.prisma.vocabularySense.findUnique({
        where: { id: senseId },
        select: {
          id: true,
          entryId: true,
          partOfSpeech: true,
          meaningVi: true,
          definitionEn: true,
          archivedAt: true,
          entry: {
            select: {
              term: true,
              language: true,
              ipa: true,
              audioUrl: true,
              visibility: true,
              ownerUserId: true,
              archivedAt: true,
              owner: { select: { status: true } },
            },
          },
          deckItems: {
            where: {
              OR: [
                { deck: ACTIVE_PUBLIC_DECK_WHERE },
                { deck: { moderationStatus: { in: ['HIDDEN', 'REMOVED'] } } },
              ],
            },
            select: {
              deck: {
                select: {
                  visibility: true,
                  moderationStatus: true,
                  archivedAt: true,
                  owner: { select: { status: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.userWordProgress.findUnique({
        where: { userId_senseId: { userId, senseId } },
        select: {
          state: true,
          repetitionCount: true,
          intervalDays: true,
          easeFactor: true,
          dueAt: true,
          lastReviewedAt: true,
          reviewCount: true,
          lapseCount: true,
          rowVersion: true,
        },
      }),
      this.prisma.reviewLog.findMany({
        where: { userId, senseId },
        orderBy: [{ reviewedAt: 'desc' }, { id: 'desc' }],
        take: logLimit,
        select: {
          id: true,
          studyAnswerId: true,
          rating: true,
          beforeState: true,
          afterState: true,
          reviewedAt: true,
        },
      }),
      this.prisma.userVocabulary.findUnique({
        where: { userId_senseId: { userId, senseId } },
        select: { personalNote: true },
      }),
    ]);

    if (!sense) {
      throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
    }

    const isOtherUserPrivate =
      sense.entry.visibility === 'PRIVATE' && sense.entry.ownerUserId !== userId;
    if (isOtherUserPrivate) {
      throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
    }

    const hasActivePublicDeck = sense.deckItems.some(
      (item) =>
        item.deck.visibility === 'PUBLIC' &&
        item.deck.moderationStatus === 'ACTIVE' &&
        item.deck.archivedAt === null &&
        item.deck.owner.status === 'ACTIVE',
    );
    const hasModeratedDeck = sense.deckItems.some(
      (item) => item.deck.moderationStatus === 'HIDDEN' || item.deck.moderationStatus === 'REMOVED',
    );

    // Moderated or suspended PUBLIC community senses must not leak even if previously studied.
    if (
      sense.entry.visibility === 'PUBLIC' &&
      (sense.entry.owner?.status !== 'ACTIVE' || (hasModeratedDeck && !hasActivePublicDeck))
    ) {
      throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
    }

    const hasOwnHistory = Boolean(progressRow) || reviewLogRows.length > 0;
    if (!hasOwnHistory) {
      const isReadableActiveSense =
        sense.archivedAt === null &&
        sense.entry.archivedAt === null &&
        ((sense.entry.visibility === 'GLOBAL' && sense.entry.ownerUserId === null) ||
          (sense.entry.visibility === 'PRIVATE' && sense.entry.ownerUserId === userId) ||
          (sense.entry.visibility === 'PUBLIC' &&
            sense.entry.owner?.status === 'ACTIVE' &&
            hasActivePublicDeck));

      if (!isReadableActiveSense) {
        throw new NotFoundException('Không tìm thấy nghĩa từ vựng');
      }
    }

    const progress: SrsProgressMetricsDto = progressRow
      ? {
          state: progressRow.state,
          repetitionCount: progressRow.repetitionCount,
          intervalDays: progressRow.intervalDays,
          easeFactor: Number(progressRow.easeFactor),
          dueAt: progressRow.dueAt,
          lastReviewedAt: progressRow.lastReviewedAt,
          reviewCount: progressRow.reviewCount,
          lapseCount: progressRow.lapseCount,
          rowVersion: progressRow.rowVersion,
          isDue: Boolean(progressRow.dueAt && progressRow.dueAt <= now),
        }
      : {
          state: 'NEW',
          repetitionCount: 0,
          intervalDays: 0,
          easeFactor: SM2_DEFAULT_EASE_FACTOR,
          dueAt: null,
          lastReviewedAt: null,
          reviewCount: 0,
          lapseCount: 0,
          rowVersion: 0,
          isDue: false,
        };

    const reviewLogs: SrsReviewLogItemDto[] = reviewLogRows.map((log) => ({
      id: log.id,
      studyAnswerId: log.studyAnswerId,
      rating: log.rating,
      beforeState: this.asJsonRecord(log.beforeState),
      afterState: this.asJsonRecord(log.afterState),
      reviewedAt: log.reviewedAt,
    }));

    return {
      sense: {
        senseId: sense.id,
        entryId: sense.entryId,
        term: sense.entry.term,
        language: sense.entry.language,
        ipa: sense.entry.ipa,
        audioUrl: sense.entry.audioUrl,
        partOfSpeech: sense.partOfSpeech,
        meaningVi: sense.meaningVi,
        definitionEn: sense.definitionEn,
        isSaved: Boolean(savedRow),
        personalNote: savedRow?.personalNote ?? null,
      },
      progress,
      reviewLogs,
    };
  }

  /**
   * Atomically updates `user_word_progress` (SM-2 + optimistic lock on `rowVersion`) and appends
   * an immutable `review_logs` record inside the caller's PostgreSQL transaction.
   *
   * Guarantees:
   * - Idempotent on replayed `studyAnswerId` (returns existing review log without double-updating).
   * - Throws 409 ConflictException on optimistic `rowVersion` mismatch under concurrent reviews.
   * - Respects `trg_review_log_origin` and `trg_review_logs_append_only`.
   */
  async applyReviewInTx(params: ApplySrsReviewParams): Promise<ApplySrsReviewResult> {
    const { tx, userId, senseId, studyAnswerId, rating, expectedRowVersion } = params;
    const reviewedAt = params.reviewedAt ?? new Date();

    // Serialize identical replays of the same studyAnswerId (even on a brand-new word),
    // while allowing distinct studyAnswerIds on the same (userId, senseId) to exercise rowVersion locking.
    const answerLockKey = `srs-answer|${studyAnswerId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${answerLockKey}, 0))`;

    const existingLog = await tx.reviewLog.findUnique({
      where: { studyAnswerId },
      select: { id: true, userId: true, senseId: true, rating: true },
    });
    if (existingLog) {
      if (
        existingLog.userId !== userId ||
        existingLog.senseId !== senseId ||
        existingLog.rating !== rating
      ) {
        throw new ConflictException(
          'Bản ghi review_log không khớp chủ sở hữu, nghĩa từ vựng hoặc mức đánh giá (rating)',
        );
      }
      const existingProgress = await tx.userWordProgress.findUniqueOrThrow({
        where: { userId_senseId: { userId, senseId } },
      });
      return {
        wasNewlyApplied: false,
        progress: this.mapProgressRow(existingProgress),
        reviewLogId: existingLog.id,
      };
    }

    // Defense-in-depth boundary check: verify study_answer origin & session eligibility
    // (only DAILY_REVIEW + any mode, or DECK + FLASHCARD may mutate SRS).
    const studyAnswer = await tx.studyAnswer.findUnique({
      where: { id: studyAnswerId },
      select: {
        recallRating: true,
        item: {
          select: {
            senseId: true,
            session: {
              select: {
                userId: true,
                source: true,
                mode: true,
              },
            },
          },
        },
      },
    });

    if (
      !studyAnswer ||
      studyAnswer.item.session.userId !== userId ||
      studyAnswer.item.senseId !== senseId ||
      studyAnswer.recallRating !== rating
    ) {
      throw new ConflictException(
        'Bản ghi study_answer không tồn tại hoặc không khớp người dùng, nghĩa từ vựng, mức đánh giá (rating)',
      );
    }

    if (!isSessionEligibleForSrs(studyAnswer.item.session.source, studyAnswer.item.session.mode)) {
      throw new UnprocessableEntityException(
        'Chỉ phiên DAILY_REVIEW hoặc phiên DECK chế độ FLASHCARD mới được phép cập nhật SRS',
      );
    }

    // Defense-in-depth moderation/visibility check at SRS write boundary:
    // prevent updating SRS for archived, foreign PRIVATE, or moderated HIDDEN/REMOVED PUBLIC senses.
    const readableSense = await tx.vocabularySense.findFirst({
      where: {
        id: senseId,
        ...buildReadableProgressSenseWhere(userId),
      },
      select: { id: true },
    });
    if (!readableSense) {
      throw new ConflictException('Nghĩa từ vựng này không còn khả dụng để cập nhật SRS');
    }

    await tx.$executeRaw`
      INSERT INTO user_word_progress (user_id, sense_id, updated_at)
      VALUES (${userId}::uuid, ${senseId}::uuid, ${reviewedAt})
      ON CONFLICT (user_id, sense_id) DO NOTHING
    `;

    const current = await tx.userWordProgress.findUniqueOrThrow({
      where: { userId_senseId: { userId, senseId } },
    });

    if (expectedRowVersion !== undefined && current.rowVersion !== expectedRowVersion) {
      throw new ConflictException(
        'Xung đột phiên bản cập nhật tiến độ SRS (rowVersion), vui lòng thử lại',
      );
    }

    const currentEaseFactor = Number(current.easeFactor);
    const beforeState = this.serializeStateSnapshot({
      state: current.state,
      repetitionCount: current.repetitionCount,
      intervalDays: current.intervalDays,
      easeFactor: currentEaseFactor,
      dueAt: current.dueAt,
      lastReviewedAt: current.lastReviewedAt,
      reviewCount: current.reviewCount,
      lapseCount: current.lapseCount,
      rowVersion: current.rowVersion,
    });

    const computed = calculateSm2Review(
      {
        state: current.state,
        repetitionCount: current.repetitionCount,
        intervalDays: current.intervalDays,
        easeFactor: currentEaseFactor,
        reviewCount: current.reviewCount,
        lapseCount: current.lapseCount,
      },
      rating,
      reviewedAt,
    );

    const nextRowVersion = current.rowVersion + 1;
    const updated = await tx.userWordProgress.updateMany({
      where: {
        userId,
        senseId,
        rowVersion: current.rowVersion,
      },
      data: {
        state: computed.state,
        repetitionCount: computed.repetitionCount,
        intervalDays: computed.intervalDays,
        easeFactor: computed.easeFactor.toFixed(2),
        dueAt: computed.dueAt,
        lastReviewedAt: computed.lastReviewedAt,
        reviewCount: computed.reviewCount,
        lapseCount: computed.lapseCount,
        rowVersion: nextRowVersion,
        updatedAt: reviewedAt,
      },
    });

    if (updated.count === 0) {
      // Check if a concurrent identical replay of `studyAnswerId` just committed before throwing 409.
      const replayLog = await tx.reviewLog.findUnique({
        where: { studyAnswerId },
        select: { id: true, userId: true, senseId: true, rating: true },
      });
      if (replayLog) {
        if (
          replayLog.userId !== userId ||
          replayLog.senseId !== senseId ||
          replayLog.rating !== rating
        ) {
          throw new ConflictException(
            'Bản ghi review_log không khớp chủ sở hữu, nghĩa từ vựng hoặc mức đánh giá (rating)',
          );
        }
        const latestProgress = await tx.userWordProgress.findUniqueOrThrow({
          where: { userId_senseId: { userId, senseId } },
        });
        return {
          wasNewlyApplied: false,
          progress: this.mapProgressRow(latestProgress),
          reviewLogId: replayLog.id,
        };
      }

      throw new ConflictException(
        'Xung đột phiên bản cập nhật tiến độ SRS (rowVersion), vui lòng thử lại',
      );
    }

    const nextSnapshot: AppliedSrsProgressSnapshot = {
      state: computed.state,
      repetitionCount: computed.repetitionCount,
      intervalDays: computed.intervalDays,
      easeFactor: computed.easeFactor,
      dueAt: computed.dueAt,
      lastReviewedAt: computed.lastReviewedAt,
      reviewCount: computed.reviewCount,
      lapseCount: computed.lapseCount,
      rowVersion: nextRowVersion,
    };

    const createdLog = await tx.reviewLog.create({
      data: {
        userId,
        senseId,
        studyAnswerId,
        rating,
        beforeState: beforeState as Prisma.InputJsonValue,
        afterState: this.serializeStateSnapshot(nextSnapshot) as Prisma.InputJsonValue,
        reviewedAt,
      },
      select: { id: true },
    });

    return {
      wasNewlyApplied: true,
      progress: nextSnapshot,
      reviewLogId: createdLog.id,
    };
  }

  private async assertDeckReadableByUser(userId: string, deckId: string): Promise<void> {
    const deck = await this.prisma.deck.findUnique({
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

    const isReadableOwn = Boolean(
      deck &&
      deck.ownerUserId === userId &&
      deck.archivedAt === null &&
      (deck.visibility === 'PRIVATE' || deck.moderationStatus === 'ACTIVE'),
    );
    const isReadablePublic = Boolean(
      deck &&
      deck.visibility === 'PUBLIC' &&
      deck.moderationStatus === 'ACTIVE' &&
      deck.archivedAt === null &&
      (deck.kind === 'OFFICIAL' || deck.owner.status === 'ACTIVE'),
    );

    if (!isReadableOwn && !isReadablePublic) {
      throw new NotFoundException('Không tìm thấy bộ từ');
    }
  }

  private mapProgressRow(row: {
    state: SrsState;
    repetitionCount: number;
    intervalDays: number;
    easeFactor: Prisma.Decimal;
    dueAt: Date | null;
    lastReviewedAt: Date | null;
    reviewCount: number;
    lapseCount: number;
    rowVersion: number;
  }): AppliedSrsProgressSnapshot {
    return {
      state: row.state,
      repetitionCount: row.repetitionCount,
      intervalDays: row.intervalDays,
      easeFactor: Number(row.easeFactor),
      dueAt: row.dueAt,
      lastReviewedAt: row.lastReviewedAt,
      reviewCount: row.reviewCount,
      lapseCount: row.lapseCount,
      rowVersion: row.rowVersion,
    };
  }

  private serializeStateSnapshot(snapshot: AppliedSrsProgressSnapshot): Record<string, unknown> {
    return {
      state: snapshot.state,
      repetitionCount: snapshot.repetitionCount,
      intervalDays: snapshot.intervalDays,
      easeFactor: snapshot.easeFactor,
      dueAt: snapshot.dueAt ? snapshot.dueAt.toISOString() : null,
      lastReviewedAt: snapshot.lastReviewedAt ? snapshot.lastReviewedAt.toISOString() : null,
      reviewCount: snapshot.reviewCount,
      lapseCount: snapshot.lapseCount,
      rowVersion: snapshot.rowVersion,
    };
  }

  private asJsonRecord(value: Prisma.JsonValue): Record<string, unknown> {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return {};
  }
}
