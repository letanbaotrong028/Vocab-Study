import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { calculateLevel, getLevelProgress } from '../../common/utils/level.util';
import {
  computeEffectiveCurrentStreak,
  formatPgDateToIso,
  isoDateToUtcDate,
} from '../../common/utils/streak.util';
import { PrismaService } from '../../prisma/prisma.service';
import {
  LEADERBOARD_MAX_PAGE,
  type LeaderboardQueryDto,
  type StreakQueryDto,
} from './dto/gamification-query.dto';
import type {
  AchievementItemDto,
  GamificationAchievementsResponseDto,
  GamificationLeaderboardResponseDto,
  GamificationLevelResponseDto,
  GamificationStreakResponseDto,
  LeaderboardItemDto,
  LeaderboardMyRankDto,
  StreakCalendarDayDto,
} from './dto/gamification-response.dto';
import {
  computeLevelProgressPercent,
  GAMIFICATION_TIMEZONE,
  getVietnamLeaderboardWindow,
  getVietnamRollingDateStrings,
  STREAK_DEFAULT_DAYS,
} from './gamification-period.util';

interface RawLeaderboardRow {
  rank: number;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  xp: number;
  xp_total: number;
}

interface RawViewerRankedRow {
  rank: number;
  xp: number;
  xp_total: number;
}

interface RawViewerPrivateRow {
  leaderboard_visible: boolean;
  xp_total: number;
  period_xp: number;
}

interface RawLeaderboardSnapshotRow {
  total: number;
  items: RawLeaderboardRow[] | null;
  viewer_ranked: RawViewerRankedRow | null;
  viewer_private: RawViewerPrivateRow | null;
}

const LEADERBOARD_MAX_LIMIT = 50;
const LEADERBOARD_MAX_OFFSET = (LEADERBOARD_MAX_PAGE - 1) * LEADERBOARD_MAX_LIMIT;

@Injectable()
export class GamificationService {
  constructor(private readonly prisma: PrismaService) {}

  async getStreak(userId: string, query: StreakQueryDto): Promise<GamificationStreakResponseDto> {
    const now = new Date();
    const days = query.days ?? STREAK_DEFAULT_DAYS;
    const calendarDates = getVietnamRollingDateStrings(days, now);
    const todayVn = calendarDates[calendarDates.length - 1];
    const startUtc = isoDateToUtcDate(calendarDates[0]);
    const endUtc = isoDateToUtcDate(todayVn);

    const [stats, activityRows, totalStudyDays] = await Promise.all([
      this.prisma.userStats.findUnique({
        where: { userId },
        select: {
          currentStreak: true,
          longestStreak: true,
          lastQualifiedDate: true,
        },
      }),
      this.prisma.userDailyActivity.findMany({
        where: {
          userId,
          activityDate: {
            gte: startUtc,
            lte: endUtc,
          },
        },
        select: {
          activityDate: true,
          qualifyingSessions: true,
          qualifyingReviewCount: true,
        },
      }),
      this.prisma.userDailyActivity.count({
        where: {
          userId,
          OR: [{ qualifyingSessions: { gt: 0 } }, { qualifyingReviewCount: { gt: 0 } }],
        },
      }),
    ]);

    const activityByDate = new Map(
      activityRows.map((row) => [formatPgDateToIso(row.activityDate), row]),
    );

    const calendar: StreakCalendarDayDto[] = calendarDates.map((date) => {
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

    const lastQualifiedDate = stats?.lastQualifiedDate
      ? formatPgDateToIso(stats.lastQualifiedDate)
      : null;
    const currentStreak = computeEffectiveCurrentStreak(
      stats?.currentStreak ?? 0,
      stats?.lastQualifiedDate ?? null,
      now,
    );
    const todayEntry = calendar[calendar.length - 1];
    const qualifiedToday = lastQualifiedDate === todayVn || Boolean(todayEntry?.hasActivity);

    return {
      currentStreak,
      longestStreak: stats?.longestStreak ?? 0,
      lastQualifiedDate,
      timezone: GAMIFICATION_TIMEZONE,
      qualifiedToday,
      totalStudyDays,
      calendar,
    };
  }

  async getLevel(userId: string): Promise<GamificationLevelResponseDto> {
    const stats = await this.prisma.userStats.findUnique({
      where: { userId },
      select: { xpTotal: true },
    });

    const progress = getLevelProgress(stats?.xpTotal ?? 0);
    return {
      xpTotal: progress.xpTotal,
      level: progress.level,
      currentLevelXp: progress.currentLevelXp,
      nextLevelXp: progress.nextLevelXp,
      xpToNextLevel: progress.xpToNextLevel,
      progressPercent: computeLevelProgressPercent(progress),
    };
  }

  async getAchievements(userId: string): Promise<GamificationAchievementsResponseDto> {
    const achievements = await this.prisma.achievement.findMany({
      where: { isActive: true },
      orderBy: [{ xpReward: 'asc' }, { code: 'asc' }],
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        ruleKind: true,
        ruleConfig: true,
        xpReward: true,
        earnedBy: {
          where: { userId },
          select: { awardedAt: true },
          take: 1,
        },
      },
    });

    let unlockedCount = 0;
    const items: AchievementItemDto[] = achievements.map((achievement) => {
      const awardedAt = achievement.earnedBy[0]?.awardedAt ?? null;
      const unlocked = awardedAt !== null;
      if (unlocked) {
        unlockedCount += 1;
      }

      return {
        id: achievement.id,
        code: achievement.code,
        title: achievement.title,
        description: achievement.description,
        ruleKind: achievement.ruleKind,
        ruleConfig: this.asJsonRecord(achievement.ruleConfig),
        xpReward: achievement.xpReward,
        unlocked,
        awardedAt,
      };
    });

    return {
      unlockedCount,
      totalCount: items.length,
      items,
    };
  }

  async getLeaderboard(
    viewerUserId: string | undefined,
    query: LeaderboardQueryDto,
  ): Promise<GamificationLeaderboardResponseDto> {
    const now = new Date();
    const period = query.period ?? 'weekly';
    const page = Math.min(LEADERBOARD_MAX_PAGE, Math.max(1, Math.floor(query.page ?? 1)));
    const limit = Math.min(LEADERBOARD_MAX_LIMIT, Math.max(1, Math.floor(query.limit ?? 20)));
    const offset = Math.min(LEADERBOARD_MAX_OFFSET, (page - 1) * limit);
    const window = getVietnamLeaderboardWindow(period, now);
    const viewerUuid = viewerUserId ?? null;

    if (period === 'all_time') {
      const snapshotRows = await this.prisma.$queryRaw<Array<RawLeaderboardSnapshotRow>>`
        WITH ranked AS (
          SELECT
            (ROW_NUMBER() OVER (ORDER BY us.xp_total DESC, u.id ASC))::int AS rank,
            u.id AS user_id,
            u.display_name,
            u.avatar_url,
            us.xp_total::int AS xp,
            us.xp_total::int AS xp_total
          FROM user_stats us
          JOIN users u ON u.id = us.user_id
          LEFT JOIN user_preferences up ON up.user_id = u.id
          WHERE u.status = 'ACTIVE'
            AND COALESCE(up.leaderboard_visible, true) = true
            AND us.xp_total > 0
        ),
        paged AS (
          SELECT rank, user_id, display_name, avatar_url, xp, xp_total
          FROM ranked
          ORDER BY rank ASC
          LIMIT ${limit} OFFSET ${offset}
        ),
        viewer_rank AS (
          SELECT rank, xp, xp_total
          FROM ranked
          WHERE ${viewerUuid}::uuid IS NOT NULL AND user_id = ${viewerUuid}::uuid
        ),
        viewer_priv AS (
          SELECT
            COALESCE(up.leaderboard_visible, true) AS leaderboard_visible,
            COALESCE(us.xp_total, 0)::int AS xp_total,
            COALESCE(us.xp_total, 0)::int AS period_xp
          FROM users u
          LEFT JOIN user_preferences up ON up.user_id = u.id
          LEFT JOIN user_stats us ON us.user_id = u.id
          WHERE ${viewerUuid}::uuid IS NOT NULL AND u.id = ${viewerUuid}::uuid
        )
        SELECT
          (SELECT COUNT(*)::int FROM ranked) AS total,
          COALESCE(
            (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.rank ASC) FROM paged p),
            '[]'::jsonb
          ) AS items,
          (SELECT to_jsonb(vr) FROM viewer_rank vr LIMIT 1) AS viewer_ranked,
          (SELECT to_jsonb(vp) FROM viewer_priv vp LIMIT 1) AS viewer_private
      `;

      const snapshot = snapshotRows[0];
      const total = snapshot?.total ?? 0;
      const rawItems = Array.isArray(snapshot?.items) ? snapshot.items : [];

      return {
        period,
        timezone: window.timezone,
        periodStart: null,
        periodEnd: null,
        items: rawItems.map((row) => this.mapLeaderboardRow(row)),
        myRank: this.resolveViewerRank(viewerUuid, snapshot),
        meta: {
          page,
          limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        },
      };
    }

    const periodStart = window.periodStart!;
    const periodEnd = window.periodEnd!;

    // Single-statement MVCC snapshot: aggregates xp_events ONCE and keeps items, total, and myRank 100% consistent.
    const snapshotRows = await this.prisma.$queryRaw<Array<RawLeaderboardSnapshotRow>>`
      WITH period_scores AS (
        SELECT
          xe.user_id,
          LEAST(SUM(xe.delta), 2147483647)::int AS period_xp
        FROM xp_events xe
        JOIN users u ON u.id = xe.user_id
        LEFT JOIN user_preferences up ON up.user_id = u.id
        WHERE xe.occurred_at >= ${periodStart}
          AND xe.occurred_at < ${periodEnd}
          AND u.status = 'ACTIVE'
          AND COALESCE(up.leaderboard_visible, true) = true
        GROUP BY xe.user_id
        HAVING SUM(xe.delta) > 0
      ),
      ranked AS (
        SELECT
          (ROW_NUMBER() OVER (ORDER BY ps.period_xp DESC, ps.user_id ASC))::int AS rank,
          u.id AS user_id,
          u.display_name,
          u.avatar_url,
          ps.period_xp AS xp,
          GREATEST(COALESCE(us.xp_total, 0), ps.period_xp)::int AS xp_total
        FROM period_scores ps
        JOIN users u ON u.id = ps.user_id
        LEFT JOIN user_stats us ON us.user_id = ps.user_id
      ),
      paged AS (
        SELECT rank, user_id, display_name, avatar_url, xp, xp_total
        FROM ranked
        ORDER BY rank ASC
        LIMIT ${limit} OFFSET ${offset}
      ),
      viewer_rank AS (
        SELECT rank, xp, xp_total
        FROM ranked
        WHERE ${viewerUuid}::uuid IS NOT NULL AND user_id = ${viewerUuid}::uuid
      ),
      viewer_priv AS (
        SELECT
          COALESCE(up.leaderboard_visible, true) AS leaderboard_visible,
          COALESCE(us.xp_total, 0)::int AS xp_total,
          COALESCE(
            (
              SELECT LEAST(COALESCE(SUM(xe.delta), 0), 2147483647)::int
              FROM xp_events xe
              WHERE xe.user_id = u.id
                AND xe.occurred_at >= ${periodStart}
                AND xe.occurred_at < ${periodEnd}
            ),
            0
          )::int AS period_xp
        FROM users u
        LEFT JOIN user_preferences up ON up.user_id = u.id
        LEFT JOIN user_stats us ON us.user_id = u.id
        WHERE ${viewerUuid}::uuid IS NOT NULL AND u.id = ${viewerUuid}::uuid
      )
      SELECT
        (SELECT COUNT(*)::int FROM ranked) AS total,
        COALESCE(
          (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.rank ASC) FROM paged p),
          '[]'::jsonb
        ) AS items,
        (SELECT to_jsonb(vr) FROM viewer_rank vr LIMIT 1) AS viewer_ranked,
        (SELECT to_jsonb(vp) FROM viewer_priv vp LIMIT 1) AS viewer_private
    `;

    const snapshot = snapshotRows[0];
    const total = snapshot?.total ?? 0;
    const rawItems = Array.isArray(snapshot?.items) ? snapshot.items : [];

    return {
      period,
      timezone: window.timezone,
      periodStart: window.periodStartIso,
      periodEnd: window.periodEndIso,
      items: rawItems.map((row) => this.mapLeaderboardRow(row)),
      myRank: this.resolveViewerRank(viewerUuid, snapshot),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  private resolveViewerRank(
    viewerUuid: string | null,
    snapshot: RawLeaderboardSnapshotRow | undefined,
  ): LeaderboardMyRankDto | null {
    if (!viewerUuid) {
      return null;
    }

    const ranked = snapshot?.viewer_ranked ?? null;
    if (ranked) {
      return {
        rank: ranked.rank,
        xp: ranked.xp,
        level: calculateLevel(ranked.xp_total),
        leaderboardVisible: true,
      };
    }

    const priv = snapshot?.viewer_private ?? null;
    const periodXp = priv?.period_xp ?? 0;
    const xpTotal = Math.max(priv?.xp_total ?? 0, periodXp);
    return {
      rank: null,
      xp: periodXp,
      level: calculateLevel(xpTotal),
      leaderboardVisible: priv?.leaderboard_visible ?? true,
    };
  }

  private mapLeaderboardRow(row: RawLeaderboardRow): LeaderboardItemDto {
    return {
      rank: row.rank,
      userId: row.user_id,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      xp: row.xp,
      level: calculateLevel(row.xp_total),
    };
  }

  private asJsonRecord(value: Prisma.JsonValue): Record<string, unknown> {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return {};
  }
}
