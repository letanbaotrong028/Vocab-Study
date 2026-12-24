import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  LEADERBOARD_PERIODS,
  STREAK_DEFAULT_DAYS,
  STREAK_MAX_DAYS,
  type LeaderboardPeriod,
} from '../gamification-period.util';

export class StreakQueryDto {
  @ApiPropertyOptional({
    default: STREAK_DEFAULT_DAYS,
    minimum: 1,
    maximum: STREAK_MAX_DAYS,
    description: 'Số ngày lịch gần nhất cần hiển thị theo múi giờ Asia/Ho_Chi_Minh (1–365)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(STREAK_MAX_DAYS)
  days: number = STREAK_DEFAULT_DAYS;
}

export const LEADERBOARD_MAX_PAGE = 10_000;

export class LeaderboardQueryDto {
  @ApiPropertyOptional({
    enum: LEADERBOARD_PERIODS,
    default: 'weekly',
    description: 'Kỳ xếp hạng: weekly (Thứ 2 00:00 ICT), monthly (ngày 1 00:00 ICT), hoặc all_time',
  })
  @IsOptional()
  @IsIn(LEADERBOARD_PERIODS, { message: 'period phải thuộc weekly | monthly | all_time' })
  period: LeaderboardPeriod = 'weekly';

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: LEADERBOARD_MAX_PAGE })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(LEADERBOARD_MAX_PAGE, { message: `page không được vượt quá ${LEADERBOARD_MAX_PAGE}` })
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 20;
}
