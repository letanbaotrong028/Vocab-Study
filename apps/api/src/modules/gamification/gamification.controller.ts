import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { LeaderboardQueryDto, StreakQueryDto } from './dto/gamification-query.dto';
import {
  GamificationAchievementsResponseDto,
  GamificationLeaderboardResponseDto,
  GamificationLevelResponseDto,
  GamificationStreakResponseDto,
} from './dto/gamification-response.dto';
import { GamificationService } from './gamification.service';

@ApiTags('Gamification')
@UseGuards(ThrottlerGuard)
@Controller('gamification')
export class GamificationController {
  constructor(private readonly gamificationService: GamificationService) {}

  @Get('streak')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Chuỗi ngày học (currentStreak, longestStreak, qualifiedToday) và lịch hoạt động gần nhất theo Asia/Ho_Chi_Minh',
  })
  @ApiOkResponse({ type: GamificationStreakResponseDto })
  @ApiBadRequestResponse({ description: 'Tham số days không hợp lệ (1–365)' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  getStreak(
    @CurrentUser('id') userId: string,
    @Query() query: StreakQueryDto,
  ): Promise<GamificationStreakResponseDto> {
    return this.gamificationService.getStreak(userId, query);
  }

  @Get('level')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Cấp độ hiện tại, tổng XP, ngưỡng lên cấp và tiến độ cấp độ của người dùng',
  })
  @ApiOkResponse({ type: GamificationLevelResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  getLevel(@CurrentUser('id') userId: string): Promise<GamificationLevelResponseDto> {
    return this.gamificationService.getLevel(userId);
  }

  @Get('achievements')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Danh sách thành tích đang kích hoạt kèm trạng thái mở khóa và thời điểm nhận thưởng',
  })
  @ApiOkResponse({ type: GamificationAchievementsResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  getAchievements(@CurrentUser('id') userId: string): Promise<GamificationAchievementsResponseDto> {
    return this.gamificationService.getAchievements(userId);
  }

  @Get('leaderboard')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Bảng xếp hạng tuần / tháng / tổng theo Asia/Ho_Chi_Minh (chỉ gồm user ACTIVE & leaderboardVisible = true, tie-breaker userId ASC, kèm myRank nếu đã đăng nhập)',
  })
  @ApiOkResponse({ type: GamificationLeaderboardResponseDto })
  @ApiBadRequestResponse({ description: 'period, page hoặc limit không hợp lệ' })
  @ApiUnauthorizedResponse({ description: 'Bearer token gửi kèm không hợp lệ hoặc đã bị thu hồi' })
  getLeaderboard(
    @CurrentUser() user: AuthUser | undefined,
    @Query() query: LeaderboardQueryDto,
  ): Promise<GamificationLeaderboardResponseDto> {
    return this.gamificationService.getLeaderboard(user?.id, query);
  }
}
