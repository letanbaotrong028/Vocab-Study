import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type {
  ModerationStatus,
  RecallRating,
  SessionStatus,
  StudyMode,
  StudySource,
} from '../../../generated/prisma/enums';
import {
  canonicalJsonStringify,
  computeIdempotencyRequestHash,
} from '../../common/utils/idempotency.util';
import { calculateLevel } from '../../common/utils/level.util';
import {
  computeEffectiveCurrentStreak,
  getVietnamDateString,
  isoDateToUtcDate,
} from '../../common/utils/streak.util';
import { PrismaService } from '../../prisma/prisma.service';
import { isSessionEligibleForSrs } from '../srs/sm2.util';
import { SrsService, type AppliedSrsProgressSnapshot } from '../srs/srs.service';
import { buildReadableProgressSenseWhere } from '../srs/srs-visibility.util';
import {
  isAchievementRuleSatisfied,
  type AchievementUserMetrics,
} from './achievement-evaluator.util';
import type { StartStudySessionDto, SubmitStudyAnswerDto } from './dto/learning-mutation.dto';
import type { ListStudySessionsQueryDto } from './dto/learning-query.dto';
import type {
  AbandonStudySessionResponseDto,
  CompleteStudySessionResponseDto,
  LearningHubResponseDto,
  LearningInProgressSessionDto,
  LearningRecentDeckDto,
  StudySessionDetailResponseDto,
  StudySessionItemResponseDto,
  StudySessionListResponseDto,
  StudySessionSummaryDto,
  SubmitStudyAnswerResponseDto,
  UnlockedAchievementDto,
  WordToReviewDto,
} from './dto/learning-response.dto';
import {
  calculateServerSessionXp,
  generateStudySessionItems,
  getPrimaryMeaningLabel,
  gradeObjectiveAnswer,
  isAnswerCountedCorrect,
  LEARNING_DEFAULT_SESSION_LIMIT,
  LEARNING_MAX_ELAPSED_MS,
  selectUnambiguousMatchingSenses,
  type LearningDistractorCandidate,
  type LearningSenseCandidate,
  type StudyAnswerSpec,
  type StudyPromptSnapshot,
} from './learning-engine.util';

const LEARNING_START_IDEMPOTENCY_ACTION = 'LEARNING_START_SESSION';
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const INT4_MAX = 2_147_483_647;
const MODERATED_DECK_FALLBACK_TITLE = 'Bộ từ không còn khả dụng';

interface LockedSessionRow {
  id: string;
  user_id: string;
  source: StudySource;
  mode: StudyMode;
  status: SessionStatus;
  deck_id: string | null;
  path_id: string | null;
  deck_title_snapshot: string | null;
  item_count: number;
  started_at: Date;
  completed_at: Date | null;
  elapsed_ms: number | null;
  correct_count: number | null;
}

interface CompletionSqlRow {
  completed_session_id: string;
  was_newly_completed: boolean;
  xp_granted: number;
}

@Injectable()
export class LearningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly srsService: SrsService,
  ) {}

  async getHub(userId: string): Promise<LearningHubResponseDto> {
    const now = new Date();

    const [
      activeSession,
      dueCountToday,
      recentDeckSessions,
      ownRecentDecks,
      recentSessions,
      stats,
    ] = await Promise.all([
      this.prisma.studySession.findFirst({
        where: { userId, status: 'IN_PROGRESS' },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          source: true,
          mode: true,
          deckId: true,
          pathId: true,
          deckTitleSnapshot: true,
          itemCount: true,
          startedAt: true,
          deck: {
            select: {
              title: true,
              kind: true,
              visibility: true,
              moderationStatus: true,
              owner: { select: { status: true } },
            },
          },
          items: { select: { answer: { select: { id: true } } } },
        },
      }),
      this.prisma.userWordProgress.count({
        where: {
          userId,
          dueAt: { lte: now },
          sense: buildReadableProgressSenseWhere(userId),
        },
      }),
      this.prisma.studySession.findMany({
        where: { userId, deckId: { not: null } },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: 20,
        select: {
          startedAt: true,
          deck: {
            select: {
              id: true,
              ownerUserId: true,
              title: true,
              description: true,
              coverUrl: true,
              kind: true,
              visibility: true,
              moderationStatus: true,
              archivedAt: true,
              owner: { select: { status: true } },
              _count: {
                select: {
                  items: {
                    where: {
                      sense: { archivedAt: null, entry: { archivedAt: null } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.deck.findMany({
        where: {
          ownerUserId: userId,
          isPublicationSnapshot: false,
          archivedAt: null,
          moderationStatus: 'ACTIVE',
        },
        orderBy: { updatedAt: 'desc' },
        take: 6,
        select: {
          id: true,
          title: true,
          description: true,
          coverUrl: true,
          kind: true,
          visibility: true,
          _count: {
            select: {
              items: {
                where: {
                  sense: { archivedAt: null, entry: { archivedAt: null } },
                },
              },
            },
          },
        },
      }),
      this.prisma.studySession.findMany({
        where: { userId },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: 5,
        select: {
          id: true,
          source: true,
          mode: true,
          status: true,
          deckId: true,
          pathId: true,
          deckTitleSnapshot: true,
          itemCount: true,
          correctCount: true,
          elapsedMs: true,
          startedAt: true,
          completedAt: true,
          deck: {
            select: {
              title: true,
              kind: true,
              visibility: true,
              moderationStatus: true,
              owner: { select: { status: true } },
            },
          },
          xpEvent: { select: { delta: true } },
          items: { select: { answer: { select: { id: true } } } },
        },
      }),
      this.prisma.userStats.findUnique({
        where: { userId },
        select: {
          xpTotal: true,
          currentStreak: true,
          lastQualifiedDate: true,
          completedSessions: true,
        },
      }),
    ]);

    let inProgressSession: LearningInProgressSessionDto | null = null;
    if (activeSession) {
      const answeredCount = activeSession.items.filter((item) => item.answer !== null).length;
      inProgressSession = {
        id: activeSession.id,
        source: activeSession.source,
        mode: activeSession.mode,
        deckId: activeSession.deckId,
        pathId: activeSession.pathId,
        deckTitle: this.resolveVisibleDeckTitle(
          activeSession.deck,
          activeSession.deckTitleSnapshot,
        ),
        itemCount: activeSession.itemCount,
        answeredCount,
        startedAt: activeSession.startedAt,
      };
    }

    const recentDecks: LearningRecentDeckDto[] = [];
    const seenDeckIds = new Set<string>();

    for (const row of recentDeckSessions) {
      const deck = row.deck;
      if (!deck || seenDeckIds.has(deck.id)) {
        continue;
      }
      const isReadable =
        deck.archivedAt === null &&
        deck.moderationStatus === 'ACTIVE' &&
        (deck.ownerUserId === userId ||
          (deck.visibility === 'PUBLIC' &&
            (deck.kind === 'OFFICIAL' || deck.owner.status === 'ACTIVE')));
      if (!isReadable) {
        continue;
      }

      seenDeckIds.add(deck.id);
      recentDecks.push({
        id: deck.id,
        title: deck.title,
        description: deck.description,
        coverUrl: deck.coverUrl,
        kind: deck.kind,
        visibility: deck.visibility,
        itemCount: deck._count.items,
        lastStudiedAt: row.startedAt,
      });

      if (recentDecks.length >= 6) {
        break;
      }
    }

    if (recentDecks.length < 6) {
      for (const deck of ownRecentDecks) {
        if (seenDeckIds.has(deck.id)) {
          continue;
        }
        seenDeckIds.add(deck.id);
        recentDecks.push({
          id: deck.id,
          title: deck.title,
          description: deck.description,
          coverUrl: deck.coverUrl,
          kind: deck.kind,
          visibility: deck.visibility,
          itemCount: deck._count.items,
          lastStudiedAt: null,
        });
        if (recentDecks.length >= 6) {
          break;
        }
      }
    }

    const xpTotal = stats?.xpTotal ?? 0;
    const currentStreak = computeEffectiveCurrentStreak(
      stats?.currentStreak ?? 0,
      stats?.lastQualifiedDate ?? null,
      now,
    );

    return {
      inProgressSession,
      dueCountToday,
      recentDecks,
      recentSessions: recentSessions.map((session) => this.mapSessionSummary(session)),
      stats: {
        xpTotal,
        level: calculateLevel(xpTotal),
        currentStreak,
        completedSessions: stats?.completedSessions ?? 0,
      },
    };
  }

  async startSession(
    userId: string,
    idempotencyKey: string,
    dto: StartStudySessionDto,
  ): Promise<{ statusCode: 200 | 201; body: StudySessionDetailResponseDto }> {
    this.validateStartSessionDto(dto);
    const effectiveLimit = dto.limit ?? LEARNING_DEFAULT_SESSION_LIMIT;

    const requestHash = computeIdempotencyRequestHash({
      source: dto.source,
      mode: dto.mode,
      deckId: dto.deckId ?? null,
      pathId: dto.pathId ?? null,
      limit: effectiveLimit,
    });

    const outcome = await this.prisma.$transaction(async (tx) => {
      // Serialize concurrent retries sharing the same (userId, Idempotency-Key).
      const lockKey = `learning-start|${userId}|${idempotencyKey}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const existingSession = await tx.studySession.findUnique({
        where: { userId_startRequestKey: { userId, startRequestKey: idempotencyKey } },
        select: {
          id: true,
          source: true,
          mode: true,
          deckId: true,
          pathId: true,
        },
      });

      const existingIdem = await tx.idempotencyRecord.findUnique({
        where: {
          userId_action_idempotencyKey: {
            userId,
            action: LEARNING_START_IDEMPOTENCY_ACTION,
            idempotencyKey,
          },
        },
        select: { requestHash: true, resourceId: true },
      });

      if (existingSession) {
        if (existingIdem && existingIdem.requestHash !== requestHash) {
          throw new ConflictException(
            'Idempotency-Key đã được sử dụng với tham số bắt đầu phiên học khác',
          );
        }
        if (
          existingSession.source !== dto.source ||
          existingSession.mode !== dto.mode ||
          existingSession.deckId !== (dto.deckId ?? null) ||
          existingSession.pathId !== (dto.pathId ?? null)
        ) {
          throw new ConflictException(
            'Idempotency-Key đã được sử dụng cho một phiên học khác (source/mode/deckId/pathId không khớp)',
          );
        }
        return { statusCode: 200 as const, sessionId: existingSession.id };
      }

      if (existingIdem && existingIdem.requestHash !== requestHash) {
        throw new ConflictException(
          'Idempotency-Key đã được sử dụng với tham số bắt đầu phiên học khác',
        );
      }

      let deckTitleSnapshot: string | null = null;
      let candidates: LearningSenseCandidate[] = [];
      let selectedSenses: LearningSenseCandidate[];

      if (dto.source === 'DECK') {
        const deckId = dto.deckId!;
        const deck = await this.loadReadableDeckForStudy(tx, userId, deckId, dto.pathId);
        deckTitleSnapshot = deck.title;
        candidates = await this.loadDeckSenseCandidates(tx, userId, deckId);
        if (candidates.length === 0) {
          throw new UnprocessableEntityException('Bộ từ chưa có từ vựng nào để bắt đầu học');
        }
        if (dto.mode === 'MATCHING') {
          selectedSenses = selectUnambiguousMatchingSenses(candidates, effectiveLimit);
          if (selectedSenses.length < 2) {
            throw new UnprocessableEntityException(
              'Chế độ ghép cặp yêu cầu ít nhất 2 từ có thuật ngữ và nghĩa khác nhau rõ ràng',
            );
          }
        } else {
          selectedSenses = candidates.slice(0, effectiveLimit);
        }
      } else {
        const dailyResult = await this.loadDailyReviewSenseCandidates(
          tx,
          userId,
          effectiveLimit,
          dto.mode,
        );
        if (!dailyResult.hasAnyDueWords) {
          throw new UnprocessableEntityException('Hiện chưa có từ nào đến hạn ôn tập hôm nay');
        }
        candidates = dailyResult.candidates;
        selectedSenses = dailyResult.selectedSenses;
        if (dto.mode === 'MATCHING' && selectedSenses.length < 2) {
          throw new UnprocessableEntityException(
            'Chế độ ghép cặp yêu cầu ít nhất 2 từ có thuật ngữ và nghĩa khác nhau rõ ràng',
          );
        }
      }

      let distractorPool: LearningDistractorCandidate[] = [];
      if (dto.mode === 'QUIZ' || dto.mode === 'LISTENING') {
        distractorPool = await this.buildDistractorPool(tx, candidates, selectedSenses);
      }

      const generatedItems = generateStudySessionItems({
        mode: dto.mode,
        selectedSenses,
        distractorPool,
      });

      const created = await tx.studySession.create({
        data: {
          userId,
          deckId: dto.source === 'DECK' ? dto.deckId! : null,
          pathId: dto.source === 'DECK' ? (dto.pathId ?? null) : null,
          deckTitleSnapshot,
          source: dto.source,
          mode: dto.mode,
          status: 'IN_PROGRESS',
          startRequestKey: idempotencyKey,
          itemCount: generatedItems.length,
          items: {
            create: generatedItems.map((item) => ({
              senseId: item.senseId,
              position: item.position,
              promptSnapshot: item.promptSnapshot as unknown as Prisma.InputJsonValue,
              answerSpec: item.answerSpec as unknown as Prisma.InputJsonValue,
            })),
          },
        },
        select: { id: true },
      });

      await tx.idempotencyRecord.upsert({
        where: {
          userId_action_idempotencyKey: {
            userId,
            action: LEARNING_START_IDEMPOTENCY_ACTION,
            idempotencyKey,
          },
        },
        update: {
          requestHash,
          responseStatus: 201,
          resourceId: created.id,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        },
        create: {
          userId,
          action: LEARNING_START_IDEMPOTENCY_ACTION,
          idempotencyKey,
          requestHash,
          responseStatus: 201,
          resourceId: created.id,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        },
      });

      return { statusCode: 201 as const, sessionId: created.id };
    });

    const body = await this.getSessionDetail(userId, outcome.sessionId);
    return { statusCode: outcome.statusCode, body };
  }

  async listSessions(
    userId: string,
    query: ListStudySessionsQueryDto,
  ): Promise<StudySessionListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.StudySessionWhereInput = {
      userId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.mode ? { mode: query.mode } : {}),
      ...(query.source ? { source: query.source } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.studySession.findMany({
        where,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          source: true,
          mode: true,
          status: true,
          deckId: true,
          pathId: true,
          deckTitleSnapshot: true,
          itemCount: true,
          correctCount: true,
          elapsedMs: true,
          startedAt: true,
          completedAt: true,
          deck: {
            select: {
              title: true,
              kind: true,
              visibility: true,
              moderationStatus: true,
              owner: { select: { status: true } },
            },
          },
          xpEvent: { select: { delta: true } },
          items: { select: { answer: { select: { id: true } } } },
        },
      }),
      this.prisma.studySession.count({ where }),
    ]);

    return {
      items: rows.map((row) => this.mapSessionSummary(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getSessionDetail(
    userId: string,
    sessionId: string,
  ): Promise<StudySessionDetailResponseDto> {
    const session = await this.prisma.studySession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        userId: true,
        source: true,
        mode: true,
        status: true,
        deckId: true,
        pathId: true,
        deckTitleSnapshot: true,
        itemCount: true,
        correctCount: true,
        elapsedMs: true,
        startedAt: true,
        completedAt: true,
        deck: {
          select: {
            title: true,
            kind: true,
            visibility: true,
            moderationStatus: true,
            owner: { select: { status: true } },
          },
        },
        xpEvent: { select: { delta: true } },
        items: {
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            senseId: true,
            position: true,
            promptSnapshot: true,
            answerSpec: true,
            answer: {
              select: {
                id: true,
                submittedAnswer: true,
                isCorrect: true,
                recallRating: true,
                responseMs: true,
                answeredAt: true,
              },
            },
          },
        },
      },
    });

    if (!session || session.userId !== userId) {
      throw new NotFoundException('Không tìm thấy phiên học');
    }

    const isDeckModeratedOrUnavailable = this.isDeckModeratedOrOwnerInactive(session.deck);
    const senseIds = [...new Set(session.items.map((item) => item.senseId))];
    const readableSenseIds =
      !isDeckModeratedOrUnavailable && senseIds.length > 0
        ? new Set(
            (
              await this.prisma.vocabularySense.findMany({
                where: {
                  id: { in: senseIds },
                  ...buildReadableProgressSenseWhere(userId),
                },
                select: { id: true },
              })
            ).map((row) => row.id),
          )
        : new Set<string>();

    // Session-wide moderation redaction: in MATCHING / QUIZ / LISTENING, sibling items embed
    // meanings/terms from other senses in the same session (boardRightCards / options).
    // If ANY sense in the session is no longer readable, redact every item in the session.
    const isSessionUnavailable =
      isDeckModeratedOrUnavailable || senseIds.some((id) => !readableSenseIds.has(id));

    const items: StudySessionItemResponseDto[] = session.items.map((item) => {
      const answered = item.answer !== null;
      return {
        id: item.id,
        senseId: item.senseId,
        position: item.position,
        promptSnapshot: isSessionUnavailable
          ? { unavailable: true }
          : this.asJsonRecord(item.promptSnapshot),
        answered,
        answer: item.answer
          ? {
              id: item.answer.id,
              submittedAnswer: this.asNullableJsonRecord(item.answer.submittedAnswer),
              isCorrect: item.answer.isCorrect,
              recallRating: item.answer.recallRating,
              responseMs: item.answer.responseMs,
              answeredAt: item.answer.answeredAt,
            }
          : null,
        // STRICT ANTI-CHEAT: NEVER reveal `answerSpec` while unanswered or if session content was moderated!
        revealedAnswer:
          answered && !isSessionUnavailable ? this.asJsonRecord(item.answerSpec) : null,
      };
    });

    const answeredCount = items.filter((item) => item.answered).length;
    const accuracyPercent =
      session.correctCount !== null && session.itemCount > 0
        ? Math.round((session.correctCount / session.itemCount) * 100)
        : null;

    return {
      id: session.id,
      source: session.source,
      mode: session.mode,
      status: session.status,
      updatesSrs: isSessionEligibleForSrs(session.source, session.mode),
      deckId: session.deckId,
      pathId: session.pathId,
      deckTitle: this.resolveVisibleDeckTitle(session.deck, session.deckTitleSnapshot),
      itemCount: session.itemCount,
      answeredCount,
      correctCount: session.correctCount,
      accuracyPercent,
      elapsedMs: session.elapsedMs,
      xpGranted: session.xpEvent?.delta ?? 0,
      startedAt: session.startedAt,
      completedAt: session.completedAt,
      items,
    };
  }

  async submitAnswer(
    userId: string,
    sessionId: string,
    itemId: string,
    dto: SubmitStudyAnswerDto,
  ): Promise<SubmitStudyAnswerResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      // Lock order: study_sessions (FOR SHARE) -> study_session_items (FOR UPDATE) -> SRS.
      // Prevents complete/abandon (which lock study_sessions FOR UPDATE) from racing with submitAnswer.
      const lockedSessions = await tx.$queryRaw<Array<LockedSessionRow>>`
        SELECT id, user_id, source, mode, status, deck_id, path_id, deck_title_snapshot,
               item_count, started_at, completed_at, elapsed_ms, correct_count
        FROM study_sessions
        WHERE id = ${sessionId}::uuid AND user_id = ${userId}::uuid
        FOR SHARE
      `;
      const session = lockedSessions[0];
      if (!session) {
        throw new NotFoundException('Không tìm thấy phiên học');
      }

      if (session.status !== 'IN_PROGRESS') {
        throw new ConflictException(
          'Phiên học đã kết thúc hoặc đã bị hủy, không thể nộp thêm câu trả lời',
        );
      }

      if (session.deck_id) {
        const sessionDeck = await tx.deck.findUnique({
          where: { id: session.deck_id },
          select: {
            kind: true,
            visibility: true,
            moderationStatus: true,
            owner: { select: { status: true } },
          },
        });
        if (this.isDeckModeratedOrOwnerInactive(sessionDeck)) {
          throw new ConflictException(
            'Bộ từ của phiên học này không còn khả dụng, vui lòng hủy phiên học',
          );
        }
      }

      // Lock the specific session item row to serialize duplicate submissions on the same question.
      const lockedItems = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM study_session_items
        WHERE id = ${itemId}::uuid AND session_id = ${sessionId}::uuid
        FOR UPDATE
      `;
      if (lockedItems.length === 0) {
        throw new NotFoundException('Không tìm thấy câu hỏi trong phiên học');
      }

      const item = await tx.studySessionItem.findUniqueOrThrow({
        where: { id: itemId },
        select: {
          id: true,
          senseId: true,
          promptSnapshot: true,
          answerSpec: true,
          answer: {
            select: {
              id: true,
              submittedAnswer: true,
              isCorrect: true,
              recallRating: true,
              responseMs: true,
              answeredAt: true,
            },
          },
        },
      });

      // Session-wide visibility/moderation check: if ANY sense in the session is no longer readable
      // (including in DAILY_REVIEW where deck_id is null and sibling items share options/boardRightCards),
      // block new answers on the entire session so the learner cleanly abandons it.
      const sessionSenseRows = await tx.studySessionItem.findMany({
        where: { sessionId },
        select: { senseId: true },
      });
      const uniqueSessionSenseIds = [...new Set(sessionSenseRows.map((row) => row.senseId))];
      const readableSessionSenseCount =
        uniqueSessionSenseIds.length > 0
          ? await tx.vocabularySense.count({
              where: {
                id: { in: uniqueSessionSenseIds },
                ...buildReadableProgressSenseWhere(userId),
              },
            })
          : 0;
      if (readableSessionSenseCount < uniqueSessionSenseIds.length) {
        throw new ConflictException(
          'Phiên học chứa nội dung không còn khả dụng theo chính sách kiểm duyệt, vui lòng hủy phiên học',
        );
      }

      const promptSnapshot = item.promptSnapshot as unknown as StudyPromptSnapshot;
      const answerSpec = item.answerSpec as unknown as StudyAnswerSpec;
      const updatesSrs = isSessionEligibleForSrs(session.source, session.mode);

      let isCorrect: boolean | null = null;
      let recallRating: RecallRating | null = null;
      let canonicalSubmittedAnswer: Record<string, unknown> | null = null;
      let feedbackCode: string | null = null;

      if (session.mode === 'FLASHCARD') {
        if (!dto.recallRating) {
          throw new BadRequestException('Chế độ FLASHCARD bắt buộc truyền recallRating');
        }
        if (dto.submittedAnswer !== undefined) {
          throw new BadRequestException('Chế độ FLASHCARD không nhận trường submittedAnswer');
        }
        isCorrect = null;
        recallRating = dto.recallRating;
        canonicalSubmittedAnswer = null;
      } else {
        if (dto.recallRating !== undefined) {
          throw new BadRequestException(
            `Chế độ ${session.mode} không nhận trường recallRating (server tự chấm điểm)`,
          );
        }
        if (dto.submittedAnswer === undefined) {
          throw new BadRequestException(`Chế độ ${session.mode} bắt buộc truyền submittedAnswer`);
        }
        const graded = gradeObjectiveAnswer({
          mode: session.mode,
          source: session.source,
          promptSnapshot,
          answerSpec,
          submittedAnswer: dto.submittedAnswer,
        });
        if (!graded.ok) {
          throw new BadRequestException(graded.error);
        }
        isCorrect = graded.result.isCorrect;
        recallRating = graded.result.recallRating;
        canonicalSubmittedAnswer = graded.result.canonicalSubmittedAnswer;
        feedbackCode = graded.result.feedbackCode ?? null;
      }

      // Already answered: idempotent ONLY if payload matches exactly; changing answers after
      // seeing the revealed answerSpec is strictly rejected (409 Conflict).
      if (item.answer) {
        const isExactRetry =
          session.mode === 'FLASHCARD'
            ? item.answer.recallRating === recallRating
            : canonicalJsonStringify(item.answer.submittedAnswer) ===
              canonicalJsonStringify(canonicalSubmittedAnswer);

        if (!isExactRetry) {
          throw new ConflictException('Câu hỏi này đã được trả lời, không thể thay đổi đáp án');
        }

        const answeredCount = await tx.studyAnswer.count({
          where: { item: { sessionId } },
        });

        let existingSrsProgress: AppliedSrsProgressSnapshot | null = null;
        if (updatesSrs) {
          const progressRow = await tx.userWordProgress.findUnique({
            where: { userId_senseId: { userId, senseId: item.senseId } },
          });
          if (progressRow) {
            existingSrsProgress = {
              state: progressRow.state,
              repetitionCount: progressRow.repetitionCount,
              intervalDays: progressRow.intervalDays,
              easeFactor: Number(progressRow.easeFactor),
              dueAt: progressRow.dueAt,
              lastReviewedAt: progressRow.lastReviewedAt,
              reviewCount: progressRow.reviewCount,
              lapseCount: progressRow.lapseCount,
              rowVersion: progressRow.rowVersion,
            };
          }
        }

        return {
          sessionId,
          itemId: item.id,
          answerId: item.answer.id,
          alreadyAnswered: true,
          answeredCount,
          itemCount: session.item_count,
          isCorrect: item.answer.isCorrect,
          recallRating: item.answer.recallRating,
          submittedAnswer: this.asNullableJsonRecord(item.answer.submittedAnswer),
          feedbackCode,
          revealedAnswer: this.asJsonRecord(item.answerSpec),
          srsProgress: existingSrsProgress,
          answeredAt: item.answer.answeredAt,
        };
      }

      const answeredAt = new Date();
      const createdAnswer = await tx.studyAnswer.create({
        data: {
          sessionItemId: item.id,
          submittedAnswer:
            canonicalSubmittedAnswer !== null
              ? (canonicalSubmittedAnswer as Prisma.InputJsonValue)
              : undefined,
          isCorrect,
          recallRating,
          attemptCount: 1,
          responseMs: dto.responseMs ?? null,
          answeredAt,
        },
        select: {
          id: true,
          submittedAnswer: true,
          isCorrect: true,
          recallRating: true,
          answeredAt: true,
        },
      });

      let srsProgress: AppliedSrsProgressSnapshot | null = null;
      if (updatesSrs) {
        const applied = await this.srsService.applyReviewInTx({
          tx,
          userId,
          senseId: item.senseId,
          studyAnswerId: createdAnswer.id,
          rating: recallRating!,
          reviewedAt: answeredAt,
        });
        srsProgress = applied.progress;
      }

      const answeredCount = await tx.studyAnswer.count({
        where: { item: { sessionId } },
      });

      return {
        sessionId,
        itemId: item.id,
        answerId: createdAnswer.id,
        alreadyAnswered: false,
        answeredCount,
        itemCount: session.item_count,
        isCorrect: createdAnswer.isCorrect,
        recallRating: createdAnswer.recallRating,
        submittedAnswer: this.asNullableJsonRecord(createdAnswer.submittedAnswer),
        feedbackCode,
        revealedAnswer: this.asJsonRecord(item.answerSpec),
        srsProgress,
        answeredAt: createdAnswer.answeredAt,
      };
    });
  }

  async completeSession(
    userId: string,
    sessionId: string,
  ): Promise<CompleteStudySessionResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      // Lock order: study_sessions (FOR UPDATE) -> user_stats (FOR UPDATE inside SQL function).
      const lockedSessions = await tx.$queryRaw<Array<LockedSessionRow>>`
        SELECT id, user_id, source, mode, status, deck_id, path_id, deck_title_snapshot,
               item_count, started_at, completed_at, elapsed_ms, correct_count
        FROM study_sessions
        WHERE id = ${sessionId}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `;
      const session = lockedSessions[0];
      if (!session) {
        throw new NotFoundException('Không tìm thấy phiên học');
      }

      if (session.status === 'ABANDONED') {
        throw new ConflictException('Phiên học đã bị hủy, không thể hoàn thành');
      }

      const sessionDeck = session.deck_id
        ? await tx.deck.findUnique({
            where: { id: session.deck_id },
            select: {
              kind: true,
              visibility: true,
              moderationStatus: true,
              owner: { select: { status: true } },
            },
          })
        : null;
      const isDeckUnavailable = this.isDeckModeratedOrOwnerInactive(sessionDeck);
      if (session.status === 'IN_PROGRESS' && isDeckUnavailable) {
        throw new ConflictException(
          'Bộ từ của phiên học này không còn khả dụng, vui lòng hủy phiên học',
        );
      }

      const items = await tx.studySessionItem.findMany({
        where: { sessionId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          senseId: true,
          sense: {
            select: {
              meaningVi: true,
              definitionEn: true,
              entry: { select: { term: true } },
            },
          },
          answer: {
            select: {
              id: true,
              isCorrect: true,
              recallRating: true,
            },
          },
        },
      });

      const uniqueSenseIds = [...new Set(items.map((item) => item.senseId))];
      const readableSenseIds =
        !isDeckUnavailable && uniqueSenseIds.length > 0
          ? new Set(
              (
                await tx.vocabularySense.findMany({
                  where: {
                    id: { in: uniqueSenseIds },
                    ...buildReadableProgressSenseWhere(userId),
                  },
                  select: { id: true },
                })
              ).map((row) => row.id),
            )
          : new Set<string>();

      if (session.status === 'IN_PROGRESS') {
        const hasUnavailableSense = uniqueSenseIds.some((id) => !readableSenseIds.has(id));
        if (hasUnavailableSense) {
          throw new ConflictException(
            'Phiên học chứa nội dung không còn khả dụng theo chính sách kiểm duyệt, vui lòng hủy phiên học',
          );
        }

        const answeredItems = items.filter((item) => item.answer !== null);
        if (
          items.length === 0 ||
          session.item_count !== items.length ||
          answeredItems.length !== items.length
        ) {
          throw new UnprocessableEntityException(
            'Vui lòng trả lời đầy đủ tất cả câu hỏi trước khi hoàn thành phiên học',
          );
        }
      }

      let correctCount = 0;
      const wordsToReview: WordToReviewDto[] = [];
      for (const item of items) {
        const answer = item.answer;
        if (!answer) {
          continue;
        }
        if (isAnswerCountedCorrect(answer)) {
          correctCount += 1;
        } else if (!isDeckUnavailable && readableSenseIds.has(item.senseId)) {
          wordsToReview.push({
            senseId: item.senseId,
            term: item.sense.entry.term,
            meaningVi: item.sense.meaningVi,
            definitionEn: item.sense.definitionEn,
          });
        }
      }

      // Compute elapsedMs strictly from PostgreSQL wall clock (never from client input).
      let serverElapsedMs: number;
      let serverCalculatedXp: number;
      if (session.status === 'COMPLETED') {
        serverElapsedMs = session.elapsed_ms ?? 0;
        serverCalculatedXp = 0;
      } else {
        const elapsedRows = await tx.$queryRaw<Array<{ elapsed_ms: number }>>`
          SELECT GREATEST(
            0,
            LEAST(
              ${LEARNING_MAX_ELAPSED_MS},
              FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - ${session.started_at})) * 1000)
            )
          )::int AS elapsed_ms
        `;
        serverElapsedMs = elapsedRows[0]?.elapsed_ms ?? 0;
        serverCalculatedXp = calculateServerSessionXp({
          source: session.source,
          itemCount: session.item_count,
          correctCount,
        });
      }

      const completionRows = await tx.$queryRaw<Array<CompletionSqlRow>>`
        SELECT completed_session_id, was_newly_completed, xp_granted
        FROM vocabstudy_complete_study_session(
          ${sessionId}::uuid,
          ${userId}::uuid,
          ${serverElapsedMs}::integer,
          ${serverCalculatedXp}::integer
        )
      `;
      const completion = completionRows[0];
      if (!completion) {
        throw new ConflictException('Không thể hoàn thành phiên học');
      }

      const persistedSession = await tx.studySession.findUniqueOrThrow({
        where: { id: sessionId },
        select: {
          itemCount: true,
          correctCount: true,
          elapsedMs: true,
          completedAt: true,
        },
      });

      const newAchievements: UnlockedAchievementDto[] = [];
      let achievementXpGranted = 0;

      // ONLY when newly transitioned IN_PROGRESS -> COMPLETED (user_stats FOR UPDATE is already held):
      if (completion.was_newly_completed) {
        const effectiveCompletedAt = persistedSession.completedAt ?? new Date();

        // Sync qualifying_review_count on user_daily_activity for SRS reviews recorded in this session.
        const sessionReviewCount = await tx.reviewLog.count({
          where: {
            userId,
            answer: { item: { sessionId } },
          },
        });
        if (sessionReviewCount > 0) {
          const activityDate = isoDateToUtcDate(getVietnamDateString(effectiveCompletedAt));
          await tx.userDailyActivity.updateMany({
            where: { userId, activityDate },
            data: {
              qualifyingReviewCount: { increment: sessionReviewCount },
            },
          });
        }

        // Idempotent Achievement unlocking inside the same transaction (holding user_stats lock).
        const unlockOutcome = await this.unlockEligibleAchievementsInTx(
          tx,
          userId,
          effectiveCompletedAt,
        );
        newAchievements.push(...unlockOutcome.newAchievements);
        achievementXpGranted = unlockOutcome.achievementXpGranted;
      }

      const finalStats = await tx.userStats.findUnique({
        where: { userId },
        select: {
          xpTotal: true,
          currentStreak: true,
          lastQualifiedDate: true,
        },
      });

      const xpTotal = finalStats?.xpTotal ?? 0;
      const streakReferenceTime = completion.was_newly_completed
        ? (persistedSession.completedAt ?? new Date())
        : new Date();
      const liveCurrentStreak = computeEffectiveCurrentStreak(
        finalStats?.currentStreak ?? 0,
        finalStats?.lastQualifiedDate ?? null,
        streakReferenceTime,
      );

      const finalItemCount = persistedSession.itemCount;
      const finalCorrectCount = persistedSession.correctCount ?? correctCount;
      const incorrectCount = Math.max(0, finalItemCount - finalCorrectCount);
      const accuracyPercent =
        finalItemCount > 0 ? Math.round((finalCorrectCount / finalItemCount) * 100) : 0;

      return {
        sessionId: completion.completed_session_id,
        wasNewlyCompleted: completion.was_newly_completed,
        itemCount: finalItemCount,
        correctCount: finalCorrectCount,
        incorrectCount,
        accuracyPercent,
        elapsedMs: persistedSession.elapsedMs ?? serverElapsedMs,
        xpGranted: completion.xp_granted,
        achievementXpGranted,
        newAchievements,
        wordsToReview,
        stats: {
          xpTotal,
          level: calculateLevel(xpTotal),
          currentStreak: liveCurrentStreak,
        },
      };
    });
  }

  async abandonSession(userId: string, sessionId: string): Promise<AbandonStudySessionResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<
        Array<{ id: string; status: SessionStatus; item_count: number }>
      >`
        SELECT id, status, item_count
        FROM study_sessions
        WHERE id = ${sessionId}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `;
      const session = lockedSessions[0];
      if (!session) {
        throw new NotFoundException('Không tìm thấy phiên học');
      }

      if (session.status === 'COMPLETED') {
        throw new ConflictException('Không thể hủy phiên học đã hoàn thành');
      }

      const answeredCount = await tx.studyAnswer.count({
        where: { item: { sessionId } },
      });

      if (session.status === 'ABANDONED') {
        return {
          sessionId: session.id,
          status: 'ABANDONED',
          wasAlreadyAbandoned: true,
          answeredCount,
          itemCount: session.item_count,
        };
      }

      await tx.studySession.update({
        where: { id: sessionId },
        data: { status: 'ABANDONED' },
      });

      return {
        sessionId: session.id,
        status: 'ABANDONED',
        wasAlreadyAbandoned: false,
        answeredCount,
        itemCount: session.item_count,
      };
    });
  }

  private validateStartSessionDto(dto: StartStudySessionDto): void {
    if (dto.source === 'DECK') {
      if (!dto.deckId) {
        throw new BadRequestException('source = DECK bắt buộc truyền deckId');
      }
      return;
    }

    // DAILY_REVIEW
    if (dto.deckId) {
      throw new BadRequestException(
        'source = DAILY_REVIEW không được truyền deckId (ôn tập toàn bộ từ đến hạn)',
      );
    }
    if (dto.pathId) {
      throw new BadRequestException('source = DAILY_REVIEW không được truyền pathId');
    }
  }

  private async loadReadableDeckForStudy(
    tx: Prisma.TransactionClient,
    userId: string,
    deckId: string,
    pathId?: string,
  ): Promise<{ id: string; title: string }> {
    const deck = await tx.deck.findUnique({
      where: { id: deckId },
      select: {
        id: true,
        title: true,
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

    if (!deck || (!isReadableOwn && !isReadablePublic)) {
      throw new NotFoundException('Không tìm thấy bộ từ');
    }

    if (pathId) {
      const pathLink = await tx.learningPathDeck.findFirst({
        where: {
          pathId,
          deckId,
          path: { isPublished: true },
          deck: {
            kind: 'OFFICIAL',
            visibility: 'PUBLIC',
            moderationStatus: 'ACTIVE',
            archivedAt: null,
          },
        },
        select: { deckId: true },
      });
      if (!pathLink) {
        throw new NotFoundException('Không tìm thấy bộ từ trong lộ trình học đã xuất bản');
      }
    }

    return { id: deck.id, title: deck.title };
  }

  private async loadDeckSenseCandidates(
    tx: Prisma.TransactionClient,
    userId: string,
    deckId: string,
  ): Promise<LearningSenseCandidate[]> {
    const rows = await tx.deckItem.findMany({
      where: {
        deckId,
        sense: buildReadableProgressSenseWhere(userId),
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      select: {
        sense: {
          select: {
            id: true,
            entryId: true,
            partOfSpeech: true,
            meaningVi: true,
            definitionEn: true,
            synonyms: true,
            antonyms: true,
            entry: {
              select: {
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
                sentenceEn: true,
                translationVi: true,
              },
            },
          },
        },
      },
    });

    return rows.map((row) => ({
      senseId: row.sense.id,
      entryId: row.sense.entryId,
      term: row.sense.entry.term,
      normalizedTerm: row.sense.entry.normalizedTerm,
      language: row.sense.entry.language,
      ipa: row.sense.entry.ipa,
      audioUrl: row.sense.entry.audioUrl,
      partOfSpeech: row.sense.partOfSpeech,
      meaningVi: row.sense.meaningVi,
      definitionEn: row.sense.definitionEn,
      synonyms: row.sense.synonyms,
      antonyms: row.sense.antonyms,
      examples: row.sense.examples,
    }));
  }

  private async loadDailyReviewSenseCandidates(
    tx: Prisma.TransactionClient,
    userId: string,
    limit: number,
    mode: StudyMode,
  ): Promise<{
    hasAnyDueWords: boolean;
    candidates: LearningSenseCandidate[];
    selectedSenses: LearningSenseCandidate[];
  }> {
    const now = new Date();
    const senseSelect = {
      id: true,
      entryId: true,
      partOfSpeech: true,
      meaningVi: true,
      definitionEn: true,
      synonyms: true,
      antonyms: true,
      entry: {
        select: {
          term: true,
          normalizedTerm: true,
          language: true,
          ipa: true,
          audioUrl: true,
        },
      },
      examples: {
        orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
        select: {
          sentenceEn: true,
          translationVi: true,
        },
      },
    };

    if (mode !== 'MATCHING') {
      const rows = await tx.userWordProgress.findMany({
        where: {
          userId,
          dueAt: { lte: now },
          sense: buildReadableProgressSenseWhere(userId),
        },
        orderBy: [{ dueAt: 'asc' }, { senseId: 'asc' }],
        take: limit,
        select: { sense: { select: senseSelect } },
      });

      const candidates = rows.map((row) => this.mapSenseRowToCandidate(row.sense));
      return {
        hasAnyDueWords: candidates.length > 0,
        candidates,
        selectedSenses: candidates,
      };
    }

    // For MATCHING, scan overdue words in deterministic keyset-paginated batches (dueAt ASC, senseId ASC)
    // until `limit` strictly unambiguous (distinct term + distinct meaning) pairs are collected or queue ends.
    const batchSize = Math.min(Math.max(limit * 2, 40), 100);
    const maxBatches = 50;
    const selected: LearningSenseCandidate[] = [];
    const usedTerms = new Set<string>();
    const usedMeanings = new Set<string>();
    let hasAnyDueWords = false;
    let cursorDueAt: Date | null = null;
    let cursorSenseId: string | null = null;

    for (let batch = 0; batch < maxBatches && selected.length < limit; batch += 1) {
      const batchWhere: Prisma.UserWordProgressWhereInput = {
        userId,
        dueAt: { lte: now },
        sense: buildReadableProgressSenseWhere(userId),
        ...(cursorDueAt && cursorSenseId
          ? {
              OR: [
                { dueAt: { gt: cursorDueAt } },
                { dueAt: cursorDueAt, senseId: { gt: cursorSenseId } },
              ],
            }
          : {}),
      };

      const rows = await tx.userWordProgress.findMany({
        where: batchWhere,
        orderBy: [{ dueAt: 'asc' }, { senseId: 'asc' }],
        take: batchSize,
        select: {
          dueAt: true,
          senseId: true,
          sense: { select: senseSelect },
        },
      });

      if (rows.length === 0) {
        break;
      }
      hasAnyDueWords = true;

      for (const row of rows) {
        const candidate = this.mapSenseRowToCandidate(row.sense);
        const termKey = candidate.normalizedTerm.trim().toLowerCase();
        const meaningKey = getPrimaryMeaningLabel(candidate).toLowerCase();
        if (!termKey || !meaningKey || usedTerms.has(termKey) || usedMeanings.has(meaningKey)) {
          continue;
        }
        usedTerms.add(termKey);
        usedMeanings.add(meaningKey);
        selected.push(candidate);
        if (selected.length >= limit) {
          break;
        }
      }

      if (rows.length < batchSize) {
        break;
      }
      const last = rows[rows.length - 1];
      if (!last.dueAt) {
        break;
      }
      cursorDueAt = last.dueAt;
      cursorSenseId = last.senseId;
    }

    return {
      hasAnyDueWords,
      candidates: selected,
      selectedSenses: selected,
    };
  }

  private mapSenseRowToCandidate(sense: {
    id: string;
    entryId: string;
    partOfSpeech: string | null;
    meaningVi: string | null;
    definitionEn: string | null;
    synonyms: string[];
    antonyms: string[];
    entry: {
      term: string;
      normalizedTerm: string;
      language: string;
      ipa: string | null;
      audioUrl: string | null;
    };
    examples: Array<{ sentenceEn: string; translationVi: string | null }>;
  }): LearningSenseCandidate {
    return {
      senseId: sense.id,
      entryId: sense.entryId,
      term: sense.entry.term,
      normalizedTerm: sense.entry.normalizedTerm,
      language: sense.entry.language,
      ipa: sense.entry.ipa,
      audioUrl: sense.entry.audioUrl,
      partOfSpeech: sense.partOfSpeech,
      meaningVi: sense.meaningVi,
      definitionEn: sense.definitionEn,
      synonyms: sense.synonyms,
      antonyms: sense.antonyms,
      examples: sense.examples,
    };
  }

  private async buildDistractorPool(
    tx: Prisma.TransactionClient,
    sessionCandidates: readonly LearningSenseCandidate[],
    selectedSenses: readonly LearningSenseCandidate[],
  ): Promise<LearningDistractorCandidate[]> {
    const pool: LearningDistractorCandidate[] = sessionCandidates.map((c) => ({
      senseId: c.senseId,
      term: c.term,
      normalizedTerm: c.normalizedTerm,
      meaningVi: c.meaningVi,
      definitionEn: c.definitionEn,
    }));

    // Top up from GLOBAL vocabulary if the deck/due queue has fewer than 8 distinct candidates.
    if (pool.length < 8) {
      const existingSenseIds = new Set(pool.map((p) => p.senseId));
      const languages = [...new Set(selectedSenses.map((s) => s.language))];
      const globalExtras = await tx.vocabularySense.findMany({
        where: {
          archivedAt: null,
          id: { notIn: [...existingSenseIds] },
          entry: {
            visibility: 'GLOBAL',
            ownerUserId: null,
            archivedAt: null,
            ...(languages.length > 0 ? { language: { in: languages } } : {}),
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 24,
        select: {
          id: true,
          meaningVi: true,
          definitionEn: true,
          entry: { select: { term: true, normalizedTerm: true } },
        },
      });

      for (const extra of globalExtras) {
        pool.push({
          senseId: extra.id,
          term: extra.entry.term,
          normalizedTerm: extra.entry.normalizedTerm,
          meaningVi: extra.meaningVi,
          definitionEn: extra.definitionEn,
        });
      }
    }

    return pool;
  }

  /**
   * Evaluates and awards newly qualified achievements strictly inside the completion transaction
   * (while `user_stats FOR UPDATE` is already held).
   * - Uses `INSERT ... ON CONFLICT (user_id, achievement_id) DO NOTHING RETURNING achievement_id`.
   * - Awards `xp_events (source = 'ACHIEVEMENT')` ONLY when newly inserted AND `xpReward > 0`.
   */
  private async unlockEligibleAchievementsInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    effectiveAt: Date,
  ): Promise<{
    newAchievements: UnlockedAchievementDto[];
    achievementXpGranted: number;
  }> {
    const unearned = await tx.achievement.findMany({
      where: {
        isActive: true,
        earnedBy: { none: { userId } },
      },
      orderBy: [{ code: 'asc' }],
      select: {
        id: true,
        code: true,
        title: true,
        ruleKind: true,
        ruleConfig: true,
        xpReward: true,
      },
    });

    if (unearned.length === 0) {
      return { newAchievements: [], achievementXpGranted: 0 };
    }

    const stats = await tx.userStats.findUniqueOrThrow({
      where: { userId },
      select: {
        xpTotal: true,
        completedSessions: true,
        currentStreak: true,
        longestStreak: true,
      },
    });

    const ruleKinds = new Set(unearned.map((a) => a.ruleKind));
    const totalReviews = ruleKinds.has('REVIEW_COUNT')
      ? await tx.reviewLog.count({ where: { userId } })
      : 0;
    const masteredWords = ruleKinds.has('MASTERED_WORDS')
      ? await tx.userWordProgress.count({
          where: {
            userId,
            state: 'MASTERED',
            sense: buildReadableProgressSenseWhere(userId),
          },
        })
      : 0;
    const completedDecks = ruleKinds.has('DECKS_COMPLETED')
      ? await this.countCompletedDecksInTx(tx, userId)
      : 0;

    const metrics: AchievementUserMetrics = {
      completedSessions: stats.completedSessions,
      currentStreak: stats.currentStreak,
      longestStreak: stats.longestStreak,
      completedDecks,
      totalReviews,
      masteredWords,
    };

    const newAchievements: UnlockedAchievementDto[] = [];
    let achievementXpGranted = 0;
    let runningXpTotal = stats.xpTotal;

    for (const achievement of unearned) {
      if (!isAchievementRuleSatisfied(achievement, metrics)) {
        continue;
      }

      const inserted = await tx.$queryRaw<Array<{ achievement_id: string }>>`
        INSERT INTO user_achievements (user_id, achievement_id, awarded_at)
        VALUES (${userId}::uuid, ${achievement.id}::uuid, ${effectiveAt})
        ON CONFLICT (user_id, achievement_id) DO NOTHING
        RETURNING achievement_id
      `;

      if (inserted.length === 0) {
        continue;
      }

      newAchievements.push({
        code: achievement.code,
        title: achievement.title,
        xpReward: achievement.xpReward,
      });

      if (achievement.xpReward > 0) {
        const safeDelta = Math.min(achievement.xpReward, Math.max(0, INT4_MAX - runningXpTotal));
        if (safeDelta > 0) {
          await tx.xpEvent.create({
            data: {
              userId,
              source: 'ACHIEVEMENT',
              achievementId: achievement.id,
              studySessionId: null,
              delta: safeDelta,
              description: achievement.title,
              occurredAt: effectiveAt,
            },
          });

          runningXpTotal += safeDelta;
          await tx.userStats.update({
            where: { userId },
            data: {
              xpTotal: runningXpTotal,
              updatedAt: effectiveAt,
            },
          });
          achievementXpGranted += safeDelta;
        }
      }
    }

    return { newAchievements, achievementXpGranted };
  }

  /**
   * Counts distinct readable active decks (user's own private decks or active decks studied by user)
   * that have >= 1 active item and 100% of active items at `REVIEW` or `MASTERED`
   * (consistent with `RoadmapsModule` deck completion criteria).
   */
  private async countCompletedDecksInTx(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ completed_decks: number }>>`
      SELECT COUNT(*)::int AS completed_decks
      FROM (
        SELECT d.id
        FROM decks d
        LEFT JOIN users d_owner ON d_owner.id = d.owner_user_id
        JOIN deck_items di ON di.deck_id = d.id
        JOIN vocabulary_senses vs ON vs.id = di.sense_id AND vs.archived_at IS NULL
        JOIN vocabulary_entries ve ON ve.id = vs.entry_id AND ve.archived_at IS NULL
        LEFT JOIN user_word_progress uwp
          ON uwp.user_id = ${userId}::uuid AND uwp.sense_id = vs.id
        WHERE d.archived_at IS NULL
          AND d.moderation_status = 'ACTIVE'
          AND (
            (d.owner_user_id = ${userId}::uuid AND d.is_publication_snapshot = false)
            OR (
              d.visibility = 'PUBLIC'
              AND (d.kind = 'OFFICIAL' OR d_owner.status = 'ACTIVE')
              AND EXISTS (
                SELECT 1
                FROM study_sessions ss
                WHERE ss.user_id = ${userId}::uuid AND ss.deck_id = d.id
              )
            )
          )
        GROUP BY d.id
        HAVING COUNT(vs.id) > 0
           AND COUNT(vs.id) = COUNT(*) FILTER (WHERE uwp.state IN ('REVIEW', 'MASTERED'))
      ) qualified_decks
    `;
    return rows[0]?.completed_decks ?? 0;
  }

  private mapSessionSummary(row: {
    id: string;
    source: StudySource;
    mode: StudyMode;
    status: SessionStatus;
    deckId: string | null;
    pathId: string | null;
    deckTitleSnapshot: string | null;
    itemCount: number;
    correctCount: number | null;
    elapsedMs: number | null;
    startedAt: Date;
    completedAt: Date | null;
    deck: {
      title: string;
      kind: 'OFFICIAL' | 'USER';
      visibility: 'PUBLIC' | 'PRIVATE';
      moderationStatus: ModerationStatus;
      owner: { status: string };
    } | null;
    xpEvent: { delta: number } | null;
    items: Array<{ answer: { id: string } | null }>;
  }): StudySessionSummaryDto {
    const answeredCount = row.items.filter((item) => item.answer !== null).length;
    const accuracyPercent =
      row.correctCount !== null && row.itemCount > 0
        ? Math.round((row.correctCount / row.itemCount) * 100)
        : null;

    return {
      id: row.id,
      source: row.source,
      mode: row.mode,
      status: row.status,
      updatesSrs: isSessionEligibleForSrs(row.source, row.mode),
      deckId: row.deckId,
      pathId: row.pathId,
      deckTitle: this.resolveVisibleDeckTitle(row.deck, row.deckTitleSnapshot),
      itemCount: row.itemCount,
      answeredCount,
      correctCount: row.correctCount,
      accuracyPercent,
      elapsedMs: row.elapsedMs,
      xpGranted: row.xpEvent?.delta ?? 0,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
    };
  }

  private isDeckModeratedOrOwnerInactive(
    deck: {
      kind: 'OFFICIAL' | 'USER';
      visibility: 'PUBLIC' | 'PRIVATE';
      moderationStatus: ModerationStatus;
      owner: { status: string };
    } | null,
  ): boolean {
    if (!deck) {
      return false;
    }
    if (deck.moderationStatus !== 'ACTIVE') {
      return true;
    }
    if (
      deck.visibility === 'PUBLIC' &&
      deck.kind !== 'OFFICIAL' &&
      deck.owner.status !== 'ACTIVE'
    ) {
      return true;
    }
    return false;
  }

  private resolveVisibleDeckTitle(
    deck: {
      title: string;
      kind: 'OFFICIAL' | 'USER';
      visibility: 'PUBLIC' | 'PRIVATE';
      moderationStatus: ModerationStatus;
      owner: { status: string };
    } | null,
    deckTitleSnapshot: string | null,
  ): string | null {
    if (deck) {
      if (this.isDeckModeratedOrOwnerInactive(deck)) {
        return MODERATED_DECK_FALLBACK_TITLE;
      }
      return deck.title;
    }
    return deckTitleSnapshot;
  }

  private asJsonRecord(value: Prisma.JsonValue): Record<string, unknown> {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return {};
  }

  private asNullableJsonRecord(value: Prisma.JsonValue | null): Record<string, unknown> | null {
    if (value === null || value === undefined) {
      return null;
    }
    return this.asJsonRecord(value);
  }
}
