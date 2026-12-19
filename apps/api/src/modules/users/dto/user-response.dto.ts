import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DeckKind,
  DeckVisibility,
  StudyMode,
  StudySource,
  Theme,
  UserRole,
} from '../../../../generated/prisma/enums';

export class UserPreferencesResponseDto {
  @ApiProperty({ enum: Theme, example: Theme.LIGHT })
  theme!: Theme;

  @ApiProperty({ example: 'Asia/Ho_Chi_Minh' })
  timezone!: string;

  @ApiProperty({ example: true })
  leaderboardVisible!: boolean;
}

export class UserStatsResponseDto {
  @ApiProperty({ example: 340 })
  xpTotal!: number;

  @ApiProperty({ example: 3 })
  level!: number;

  @ApiProperty({ example: 260 })
  xpToNextLevel!: number;

  @ApiProperty({ example: 5 })
  currentStreak!: number;

  @ApiProperty({ example: 12 })
  longestStreak!: number;

  @ApiProperty({ example: 18 })
  completedSessions!: number;

  @ApiProperty({ example: 64 })
  learnedWordsCount!: number;

  @ApiProperty({ example: 21 })
  masteredWordsCount!: number;

  @ApiProperty({ example: 14 })
  studyDaysCount!: number;
}

export class UserProfileResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ example: 'demo@vocabstudy.local' })
  email!: string;

  @ApiProperty({ example: 'Demo Learner' })
  displayName!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: null })
  avatarUrl!: string | null;

  @ApiProperty({ enum: UserRole, example: UserRole.USER })
  role!: UserRole;

  @ApiProperty({ example: true })
  hasPassword!: boolean;

  @ApiProperty({ example: '2026-12-18T06:24:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ type: UserPreferencesResponseDto })
  preferences!: UserPreferencesResponseDto;

  @ApiProperty({ type: UserStatsResponseDto })
  stats!: UserStatsResponseDto;
}

export class ChangePasswordResponseDto {
  @ApiProperty({
    example: 'Đổi mật khẩu thành công. Các phiên đăng nhập trên thiết bị khác đã được đăng xuất.',
  })
  message!: string;

  @ApiProperty({ example: 2 })
  revokedOtherSessionsCount!: number;
}

export class RequestAnonymizeOtpResponseDto {
  @ApiProperty({
    example: 'Mã OTP xác nhận xóa tài khoản đã được gửi tới email của bạn.',
  })
  message!: string;

  @ApiProperty({ example: 600 })
  expiresInSeconds!: number;
}

export class DashboardWeeklyDayDto {
  @ApiProperty({ example: '2026-12-14' })
  date!: string;

  @ApiProperty({ example: 2 })
  qualifyingSessions!: number;

  @ApiProperty({ example: 10 })
  qualifyingReviewCount!: number;

  @ApiProperty({ example: true })
  hasActivity!: boolean;
}

export class DashboardRecentDeckDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ example: 'IELTS Core Band 6.5+' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ enum: DeckKind, example: DeckKind.OFFICIAL })
  kind!: DeckKind;

  @ApiProperty({ enum: DeckVisibility, example: DeckVisibility.PUBLIC })
  visibility!: DeckVisibility;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastStudiedAt!: Date | null;
}

export class DashboardInProgressSessionDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ enum: StudyMode, example: StudyMode.FLASHCARD })
  mode!: StudyMode;

  @ApiProperty({ enum: StudySource, example: StudySource.DECK })
  source!: StudySource;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckTitle!: string | null;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiProperty({ example: 4 })
  answeredCount!: number;

  @ApiProperty({ example: '2026-12-19T08:00:00.000Z' })
  startedAt!: Date;
}

export class UserDashboardResponseDto {
  @ApiProperty({ example: 8 })
  dueCountToday!: number;

  @ApiProperty({ example: 64 })
  learnedWordsCount!: number;

  @ApiProperty({ example: 21 })
  masteredWordsCount!: number;

  @ApiProperty({ example: 5 })
  currentStreak!: number;

  @ApiProperty({ type: [DashboardWeeklyDayDto] })
  weeklyActivity!: DashboardWeeklyDayDto[];

  @ApiProperty({ type: [DashboardRecentDeckDto] })
  recentDecks!: DashboardRecentDeckDto[];

  @ApiPropertyOptional({ type: DashboardInProgressSessionDto, nullable: true })
  inProgressSession!: DashboardInProgressSessionDto | null;
}
