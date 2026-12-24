import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  GAMIFICATION_TIMEZONE,
  LEADERBOARD_PERIODS,
  type LeaderboardPeriod,
} from '../gamification-period.util';

export class StreakCalendarDayDto {
  @ApiProperty({ example: '2026-12-24' })
  date!: string;

  @ApiProperty({ example: 2 })
  qualifyingSessions!: number;

  @ApiProperty({ example: 18 })
  qualifyingReviewCount!: number;

  @ApiProperty({ example: true })
  hasActivity!: boolean;
}

export class GamificationStreakResponseDto {
  @ApiProperty({ example: 5 })
  currentStreak!: number;

  @ApiProperty({ example: 12 })
  longestStreak!: number;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-12-24' })
  lastQualifiedDate!: string | null;

  @ApiProperty({ example: GAMIFICATION_TIMEZONE })
  timezone!: string;

  @ApiProperty({ example: true })
  qualifiedToday!: boolean;

  @ApiProperty({
    example: 18,
    description: 'Tổng số ngày có hoạt động học hợp lệ từ trước đến nay',
  })
  totalStudyDays!: number;

  @ApiProperty({ type: [StreakCalendarDayDto] })
  calendar!: StreakCalendarDayDto[];
}

export class GamificationLevelResponseDto {
  @ApiProperty({ example: 320 })
  xpTotal!: number;

  @ApiProperty({ example: 3 })
  level!: number;

  @ApiProperty({ example: 300 })
  currentLevelXp!: number;

  @ApiProperty({ example: 600 })
  nextLevelXp!: number;

  @ApiProperty({ example: 280 })
  xpToNextLevel!: number;

  @ApiProperty({ example: 7, description: 'Phần trăm tiến độ trong cấp độ hiện tại (0–100)' })
  progressPercent!: number;
}

export class AchievementItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'FIRST_STUDY_DAY' })
  code!: string;

  @ApiProperty({ example: 'Ngày học đầu tiên' })
  title!: string;

  @ApiProperty({ example: 'Hoàn thành phiên học hợp lệ đầu tiên trên VocabStudy.' })
  description!: string;

  @ApiProperty({ example: 'COMPLETED_SESSIONS' })
  ruleKind!: string;

  @ApiProperty({ type: Object, example: { minSessions: 1 } })
  ruleConfig!: Record<string, unknown>;

  @ApiProperty({ example: 20 })
  xpReward!: number;

  @ApiProperty({ example: true })
  unlocked!: boolean;

  @ApiPropertyOptional({ type: Date, nullable: true })
  awardedAt!: Date | null;
}

export class GamificationAchievementsResponseDto {
  @ApiProperty({ example: 1 })
  unlockedCount!: number;

  @ApiProperty({ example: 5 })
  totalCount!: number;

  @ApiProperty({ type: [AchievementItemDto] })
  items!: AchievementItemDto[];
}

export class LeaderboardItemDto {
  @ApiProperty({ example: 1 })
  rank!: number;

  @ApiProperty()
  userId!: string;

  @ApiProperty({ example: 'Minh Anh' })
  displayName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ example: 940 })
  xp!: number;

  @ApiProperty({ example: 4 })
  level!: number;
}

export class LeaderboardMyRankDto {
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 12,
    description: 'null nếu người dùng ẩn khỏi bảng xếp hạng hoặc chưa có XP trong kỳ',
  })
  rank!: number | null;

  @ApiProperty({ example: 320 })
  xp!: number;

  @ApiProperty({ example: 3 })
  level!: number;

  @ApiProperty({ example: true })
  leaderboardVisible!: boolean;
}

export class LeaderboardPaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 128 })
  total!: number;

  @ApiProperty({ example: 7 })
  totalPages!: number;
}

export class GamificationLeaderboardResponseDto {
  @ApiProperty({ enum: LEADERBOARD_PERIODS, example: 'weekly' })
  period!: LeaderboardPeriod;

  @ApiProperty({ example: GAMIFICATION_TIMEZONE })
  timezone!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-12-21T00:00:00+07:00' })
  periodStart!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-12-28T00:00:00+07:00' })
  periodEnd!: string | null;

  @ApiProperty({ type: [LeaderboardItemDto] })
  items!: LeaderboardItemDto[];

  @ApiPropertyOptional({
    type: LeaderboardMyRankDto,
    nullable: true,
    description: 'null khi khách (Guest) chưa đăng nhập',
  })
  myRank!: LeaderboardMyRankDto | null;

  @ApiProperty({ type: LeaderboardPaginationMetaDto })
  meta!: LeaderboardPaginationMetaDto;
}
