import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { hashPassword, verifyPassword } from '../../common/utils/crypto.util';
import { getLevelProgress } from '../../common/utils/level.util';
import {
  computeEffectiveCurrentStreak,
  formatPgDateToIso,
  getVietnamCurrentWeekDates,
  isoDateToUtcDate,
} from '../../common/utils/streak.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { GoogleOAuthService } from '../auth/google-oauth.service';
import { MediaService } from '../media/media.service';
import { buildReadableProgressSenseWhere } from '../srs/srs-visibility.util';
import type { AnonymizeAccountDto } from './dto/anonymize-account.dto';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { UpdatePreferencesDto } from './dto/update-preferences.dto';
import type { UpdateProfileDto } from './dto/update-profile.dto';
import type {
  ChangePasswordResponseDto,
  DashboardInProgressSessionDto,
  DashboardRecentDeckDto,
  DashboardWeeklyDayDto,
  RequestAnonymizeOtpResponseDto,
  UserDashboardResponseDto,
  UserPreferencesResponseDto,
  UserProfileResponseDto,
} from './dto/user-response.dto';

const GOOGLE_REAUTH_MAX_AGE_SECONDS = 300;
const MVP_LOCKED_TIMEZONE = 'Asia/Ho_Chi_Minh';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaService: MediaService,
    private readonly authService: AuthService,
    private readonly googleOAuthService: GoogleOAuthService,
  ) {}

  async getProfile(userId: string): Promise<UserProfileResponseDto> {
    const [user, learnedWordsCount, masteredWordsCount, studyDaysCount] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          displayName: true,
          avatarUrl: true,
          role: true,
          passwordHash: true,
          createdAt: true,
          preferences: {
            select: {
              theme: true,
              timezone: true,
              leaderboardVisible: true,
            },
          },
          stats: {
            select: {
              xpTotal: true,
              currentStreak: true,
              longestStreak: true,
              lastQualifiedDate: true,
              completedSessions: true,
            },
          },
        },
      }),
      this.prisma.userWordProgress.count({
        where: { userId, state: { not: 'NEW' } },
      }),
      this.prisma.userWordProgress.count({
        where: { userId, state: 'MASTERED' },
      }),
      this.prisma.userDailyActivity.count({
        where: { userId },
      }),
    ]);

    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    const xpTotal = user.stats?.xpTotal ?? 0;
    const levelProgress = getLevelProgress(xpTotal);
    const liveCurrentStreak = computeEffectiveCurrentStreak(
      user.stats?.currentStreak ?? 0,
      user.stats?.lastQualifiedDate ?? null,
    );

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      role: user.role,
      hasPassword: user.passwordHash !== null,
      createdAt: user.createdAt,
      preferences: {
        theme: user.preferences?.theme ?? 'LIGHT',
        timezone: user.preferences?.timezone ?? MVP_LOCKED_TIMEZONE,
        leaderboardVisible: user.preferences?.leaderboardVisible ?? true,
      },
      stats: {
        xpTotal: levelProgress.xpTotal,
        level: levelProgress.level,
        xpToNextLevel: levelProgress.xpToNextLevel,
        currentStreak: liveCurrentStreak,
        longestStreak: user.stats?.longestStreak ?? 0,
        completedSessions: user.stats?.completedSessions ?? 0,
        learnedWordsCount,
        masteredWordsCount,
        studyDaysCount,
      },
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<UserProfileResponseDto> {
    if (dto.displayName === undefined && dto.avatarUrl === undefined) {
      throw new BadRequestException('Cần cung cấp displayName hoặc avatarUrl để cập nhật');
    }

    const updateData: Prisma.UserUpdateInput = {};

    if (dto.displayName !== undefined) {
      updateData.displayName = dto.displayName.trim();
    }

    if (dto.avatarUrl !== undefined) {
      if (dto.avatarUrl === null) {
        updateData.avatarUrl = null;
      } else {
        updateData.avatarUrl = await this.mediaService.validateAvatarUrlForUser(
          userId,
          dto.avatarUrl,
        );
      }
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: { id: true },
    });

    return this.getProfile(userId);
  }

  async updatePreferences(
    userId: string,
    dto: UpdatePreferencesDto,
  ): Promise<UserPreferencesResponseDto> {
    if (dto.theme === undefined && dto.leaderboardVisible === undefined) {
      throw new BadRequestException('Cần cung cấp theme hoặc leaderboardVisible để cập nhật');
    }

    const updateData: Prisma.UserPreferenceUpdateInput = {};
    if (dto.theme !== undefined) {
      updateData.theme = dto.theme;
    }
    if (dto.leaderboardVisible !== undefined) {
      updateData.leaderboardVisible = dto.leaderboardVisible;
    }

    const saved = await this.prisma.userPreference.upsert({
      where: { userId },
      update: updateData,
      create: {
        userId,
        theme: dto.theme ?? 'LIGHT',
        timezone: MVP_LOCKED_TIMEZONE,
        leaderboardVisible: dto.leaderboardVisible ?? true,
      },
      select: {
        theme: true,
        timezone: true,
        leaderboardVisible: true,
      },
    });

    return saved;
  }

  async changePassword(
    actor: AuthUser,
    dto: ChangePasswordDto,
  ): Promise<ChangePasswordResponseDto> {
    const newPasswordHash = hashPassword(dto.newPassword);

    const revokedOtherSessionsCount = await this.prisma.$transaction(async (tx) => {
      const lockKey = `user-password|${actor.id}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const user = await tx.user.findUnique({
        where: { id: actor.id },
        select: { id: true, passwordHash: true, status: true },
      });

      if (!user || user.status !== 'ACTIVE') {
        throw new UnauthorizedException('Tài khoản hiện không khả dụng');
      }

      if (user.passwordHash !== null) {
        if (!dto.currentPassword) {
          throw new BadRequestException('Vui lòng nhập mật khẩu hiện tại');
        }
        if (!verifyPassword(dto.currentPassword, user.passwordHash)) {
          throw new UnauthorizedException('Mật khẩu hiện tại không chính xác');
        }
        if (verifyPassword(dto.newPassword, user.passwordHash)) {
          throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại');
        }
      }

      const now = new Date();
      await tx.user.update({
        where: { id: actor.id },
        data: { passwordHash: newPasswordHash },
      });

      // Invalidate any pending RESET_PASSWORD challenges and revoke all OTHER active sessions.
      await tx.authChallenge.updateMany({
        where: { userId: actor.id, purpose: 'RESET_PASSWORD', consumedAt: null },
        data: { consumedAt: now },
      });

      const revoked = await tx.authSession.updateMany({
        where: {
          userId: actor.id,
          revokedAt: null,
          id: { not: actor.sessionId },
        },
        data: { revokedAt: now },
      });

      return revoked.count;
    });

    return {
      message: 'Đổi mật khẩu thành công. Các phiên đăng nhập trên thiết bị khác đã được đăng xuất.',
      revokedOtherSessionsCount,
    };
  }

  async requestAnonymizeOtp(actor: AuthUser): Promise<RequestAnonymizeOtpResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { id: true, email: true, passwordHash: true, status: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Tài khoản hiện không khả dụng');
    }
    if (user.passwordHash !== null) {
      throw new BadRequestException(
        'Tài khoản đã có mật khẩu; vui lòng xác thực trực tiếp bằng currentPassword khi xóa tài khoản',
      );
    }

    const expiresInSeconds = await this.authService.issueAccountDeletionOtp(user.id, user.email);
    return {
      message: 'Mã OTP xác nhận xóa tài khoản đã được gửi tới email của bạn.',
      expiresInSeconds,
    };
  }

  async anonymizeAccount(actor: AuthUser, dto: AnonymizeAccountDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        status: true,
        oauthAccounts: {
          where: { provider: 'GOOGLE' },
          select: { providerSubject: true },
        },
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Tài khoản hiện không khả dụng');
    }

    // Fail early before consuming OTP or mutating anything if the account still owns OFFICIAL decks.
    const officialDecksCount = await this.prisma.deck.count({
      where: { ownerUserId: actor.id, kind: 'OFFICIAL' },
    });
    if (officialDecksCount > 0) {
      throw new UnprocessableEntityException(
        'Không thể xóa tài khoản khi vẫn còn sở hữu bộ từ OFFICIAL. Vui lòng chuyển quyền sở hữu trước.',
      );
    }

    const runAnonymizeInTx = async (tx: Prisma.TransactionClient): Promise<string[]> => {
      const lockedUsers = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT status::text AS status
        FROM users
        WHERE id = ${actor.id}::uuid
        FOR UPDATE
      `;
      if (lockedUsers.length === 0 || lockedUsers[0].status !== 'ACTIVE') {
        throw new UnauthorizedException('Tài khoản đã bị xóa hoặc không còn hoạt động');
      }

      const stillOwnsOfficial = await tx.deck.count({
        where: { ownerUserId: actor.id, kind: 'OFFICIAL' },
      });
      if (stillOwnsOfficial > 0) {
        throw new UnprocessableEntityException(
          'Không thể xóa tài khoản khi vẫn còn sở hữu bộ từ OFFICIAL. Vui lòng chuyển quyền sở hữu trước.',
        );
      }

      const ownedMedia = await tx.mediaAsset.findMany({
        where: { ownerUserId: actor.id, status: { not: 'DELETED' } },
        select: { id: true, objectKey: true },
      });

      if (ownedMedia.length > 0) {
        await tx.mediaAsset.updateMany({
          where: { id: { in: ownedMedia.map((m) => m.id) } },
          data: { status: 'DELETED', publicUrl: null },
        });
      }

      await tx.$executeRaw`SELECT vocabstudy_anonymize_user(${actor.id}::uuid)`;
      return ownedMedia.map((m) => m.objectKey);
    };

    let objectKeysToDelete: string[];

    if (user.passwordHash !== null) {
      if (!dto.currentPassword) {
        throw new BadRequestException('Vui lòng nhập mật khẩu hiện tại để xác thực xóa tài khoản');
      }
      if (!verifyPassword(dto.currentPassword, user.passwordHash)) {
        throw new UnauthorizedException('Mật khẩu hiện tại không chính xác');
      }

      objectKeysToDelete = await this.prisma.$transaction((tx) => runAnonymizeInTx(tx));
    } else {
      // Google-only account without password: must re-auth with fresh Google ID token (iat <= 5m) OR DELETE_ACCOUNT OTP.
      if (!dto.reauthGoogleIdToken && !dto.reauthOtp) {
        throw new BadRequestException(
          'Tài khoản Google cần xác thực lại bằng reauthGoogleIdToken (mới <= 5 phút) hoặc reauthOtp',
        );
      }

      if (dto.reauthGoogleIdToken) {
        const identity = await this.googleOAuthService.verifyIdToken(dto.reauthGoogleIdToken);
        const linkedGoogle = user.oauthAccounts[0];

        if (
          identity.email !== user.email ||
          (linkedGoogle && identity.sub !== linkedGoogle.providerSubject)
        ) {
          throw new UnauthorizedException(
            'Tài khoản Google xác thực lại không khớp phiên hiện tại',
          );
        }

        const nowSec = Math.floor(Date.now() / 1000);
        if (!identity.iat || nowSec - identity.iat > GOOGLE_REAUTH_MAX_AGE_SECONDS) {
          throw new UnauthorizedException(
            'Google ID token đã cũ (quá 5 phút), vui lòng đăng nhập lại Google để xác thực',
          );
        }

        objectKeysToDelete = await this.prisma.$transaction((tx) => runAnonymizeInTx(tx));
      } else {
        objectKeysToDelete = await this.authService.executeWithVerifiedOtp(
          user.email,
          'DELETE_ACCOUNT',
          dto.reauthOtp!,
          (tx) => runAnonymizeInTx(tx),
        );
      }
    }

    if (objectKeysToDelete.length > 0) {
      await this.mediaService.deleteStoredObjectsBestEffort(objectKeysToDelete);
    }
  }

  async getDashboard(userId: string): Promise<UserDashboardResponseDto> {
    const now = new Date();
    const weekDates = getVietnamCurrentWeekDates(now);
    const weekStart = isoDateToUtcDate(weekDates[0]);
    const weekEnd = isoDateToUtcDate(weekDates[weekDates.length - 1]);

    const [
      dueCountToday,
      learnedWordsCount,
      masteredWordsCount,
      stats,
      weeklyRows,
      recentSessions,
      ownRecentDecks,
      activeSession,
    ] = await Promise.all([
      this.prisma.userWordProgress.count({
        where: {
          userId,
          dueAt: { lte: now },
          sense: buildReadableProgressSenseWhere(userId),
        },
      }),
      this.prisma.userWordProgress.count({
        where: { userId, state: { not: 'NEW' } },
      }),
      this.prisma.userWordProgress.count({
        where: { userId, state: 'MASTERED' },
      }),
      this.prisma.userStats.findUnique({
        where: { userId },
        select: { currentStreak: true, lastQualifiedDate: true },
      }),
      this.prisma.userDailyActivity.findMany({
        where: {
          userId,
          activityDate: {
            gte: weekStart,
            lte: weekEnd,
          },
        },
        select: {
          activityDate: true,
          qualifyingSessions: true,
          qualifyingReviewCount: true,
        },
      }),
      this.prisma.studySession.findMany({
        where: {
          userId,
          deckId: { not: null },
        },
        orderBy: { startedAt: 'desc' },
        take: 15,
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
              _count: { select: { items: true } },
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
        take: 5,
        select: {
          id: true,
          title: true,
          description: true,
          coverUrl: true,
          kind: true,
          visibility: true,
          _count: { select: { items: true } },
        },
      }),
      this.prisma.studySession.findFirst({
        where: {
          userId,
          status: 'IN_PROGRESS',
        },
        orderBy: { startedAt: 'desc' },
        select: {
          id: true,
          mode: true,
          source: true,
          deckId: true,
          deckTitleSnapshot: true,
          itemCount: true,
          startedAt: true,
          deck: {
            select: { title: true, moderationStatus: true },
          },
          items: {
            select: {
              answer: { select: { id: true } },
            },
          },
        },
      }),
    ]);

    const currentStreak = computeEffectiveCurrentStreak(
      stats?.currentStreak ?? 0,
      stats?.lastQualifiedDate ?? null,
      now,
    );

    const activityByDate = new Map(
      weeklyRows.map((row) => [formatPgDateToIso(row.activityDate), row]),
    );
    const weeklyActivity: DashboardWeeklyDayDto[] = weekDates.map((date) => {
      const row = activityByDate.get(date);
      const qualifyingSessions = row?.qualifyingSessions ?? 0;
      const qualifyingReviewCount = row?.qualifyingReviewCount ?? 0;
      return {
        date,
        qualifyingSessions,
        qualifyingReviewCount,
        hasActivity: qualifyingSessions > 0 || qualifyingReviewCount > 0,
      };
    });

    const recentDecks: DashboardRecentDeckDto[] = [];
    const seenDeckIds = new Set<string>();

    for (const session of recentSessions) {
      const deck = session.deck;
      if (!deck || seenDeckIds.has(deck.id)) {
        continue;
      }
      const isAccessible =
        deck.archivedAt === null &&
        deck.moderationStatus === 'ACTIVE' &&
        (deck.ownerUserId === userId ||
          (deck.visibility === 'PUBLIC' && deck.owner.status === 'ACTIVE'));
      if (!isAccessible) {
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
        lastStudiedAt: session.startedAt,
      });

      if (recentDecks.length >= 5) {
        break;
      }
    }

    if (recentDecks.length < 5) {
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
        if (recentDecks.length >= 5) {
          break;
        }
      }
    }

    let inProgressSession: DashboardInProgressSessionDto | null = null;
    if (activeSession) {
      const answeredCount = activeSession.items.filter((item) => item.answer !== null).length;
      inProgressSession = {
        id: activeSession.id,
        mode: activeSession.mode,
        source: activeSession.source,
        deckId: activeSession.deckId,
        deckTitle:
          activeSession.deck?.moderationStatus && activeSession.deck.moderationStatus !== 'ACTIVE'
            ? 'Bộ từ không còn khả dụng'
            : (activeSession.deck?.title ?? activeSession.deckTitleSnapshot ?? null),
        itemCount: activeSession.itemCount,
        answeredCount,
        startedAt: activeSession.startedAt,
      };
    }

    return {
      dueCountToday,
      learnedWordsCount,
      masteredWordsCount,
      currentStreak,
      weeklyActivity,
      recentDecks,
      inProgressSession,
    };
  }
}
