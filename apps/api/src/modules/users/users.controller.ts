import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { REFRESH_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_PATH } from '../auth/auth.constants';
import { AnonymizeAccountDto } from './dto/anonymize-account.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  ChangePasswordResponseDto,
  RequestAnonymizeOtpResponseDto,
  UserDashboardResponseDto,
  UserPreferencesResponseDto,
  UserProfileResponseDto,
} from './dto/user-response.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth('bearer')
@UseGuards(ThrottlerGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Lấy hồ sơ cá nhân, cài đặt, thống kê XP/Level/Streak và số từ đã học' })
  @ApiOkResponse({ type: UserProfileResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  getProfile(@CurrentUser('id') userId: string): Promise<UserProfileResponseDto> {
    return this.usersService.getProfile(userId);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Cập nhật tên hiển thị (displayName) hoặc ảnh đại diện (avatarUrl)',
  })
  @ApiOkResponse({ type: UserProfileResponseDto })
  @ApiBadRequestResponse({ description: 'Dữ liệu cập nhật không hợp lệ' })
  @ApiUnprocessableEntityResponse({
    description: 'avatarUrl chưa được xác nhận qua /media/confirm hoặc không thuộc host được phép',
  })
  updateProfile(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ): Promise<UserProfileResponseDto> {
    return this.usersService.updateProfile(userId, dto);
  }

  @Patch('me/preferences')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Cập nhật theme (LIGHT, CREAM, NAVY, DARK) và ẩn/hiện bảng xếp hạng (timezone khóa Asia/Ho_Chi_Minh ở MVP)',
  })
  @ApiOkResponse({ type: UserPreferencesResponseDto })
  @ApiBadRequestResponse({ description: 'Trường không hợp lệ (truyền timezone bị từ chối ở MVP)' })
  updatePreferences(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdatePreferencesDto,
  ): Promise<UserPreferencesResponseDto> {
    return this.usersService.updatePreferences(userId, dto);
  }

  @Post('me/change-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Đổi mật khẩu (hoặc đặt mật khẩu lần đầu cho user Google) và thu hồi mọi phiên khác',
  })
  @ApiOkResponse({ type: ChangePasswordResponseDto })
  @ApiBadRequestResponse({ description: 'Thiếu mật khẩu hiện tại hoặc mật khẩu mới không hợp lệ' })
  @ApiUnauthorizedResponse({ description: 'Mật khẩu hiện tại không chính xác' })
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<ChangePasswordResponseDto> {
    return this.usersService.changePassword(user, dto);
  }

  @Post('me/anonymize/request-otp')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Gửi mã OTP 6 số xác thực lại danh tính để xóa/ẩn danh tài khoản (cho user Google)',
  })
  @ApiOkResponse({ type: RequestAnonymizeOtpResponseDto })
  @ApiTooManyRequestsResponse({ description: 'Gửi quá nhiều yêu cầu, vui lòng thử lại sau' })
  requestAnonymizeOtp(@CurrentUser() user: AuthUser): Promise<RequestAnonymizeOtpResponseDto> {
    return this.usersService.requestAnonymizeOtp(user);
  }

  @Post('me/anonymize')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(CsrfOriginGuard, JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Xóa/ẩn danh tài khoản vĩnh viễn (bắt buộc re-auth + confirmationText="DELETE", gọi vocabstudy_anonymize_user)',
  })
  @ApiNoContentResponse({
    description: 'Đã ẩn danh tài khoản, thu hồi toàn bộ phiên và xóa cookie',
  })
  @ApiBadRequestResponse({ description: 'Thiếu confirmationText="DELETE" hoặc thông tin re-auth' })
  @ApiUnauthorizedResponse({
    description: 'Mật khẩu / Google ID token (iat <= 5 phút) / OTP xác thực lại không hợp lệ',
  })
  @ApiForbiddenResponse({ description: 'Origin không hợp lệ (chặn CSRF)' })
  @ApiUnprocessableEntityResponse({
    description: 'Tài khoản vẫn còn sở hữu bộ từ OFFICIAL — cần chuyển quyền sở hữu trước',
  })
  async anonymizeAccount(
    @CurrentUser() user: AuthUser,
    @Body() dto: AnonymizeAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.usersService.anonymizeAccount(user, dto);
    this.clearRefreshCookie(res);
  }

  @Get('me/dashboard')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'Dữ liệu Trang chủ cá nhân thật (từ cần ôn hôm nay, từ đã học, streak, tiến độ tuần, bộ từ gần đây, phiên đang dở)',
  })
  @ApiOkResponse({ type: UserDashboardResponseDto })
  getDashboard(@CurrentUser('id') userId: string): Promise<UserDashboardResponseDto> {
    return this.usersService.getDashboard(userId);
  }

  private clearRefreshCookie(res: Response): void {
    const isProduction = this.configService.get<string>('NODE_ENV', 'development') === 'production';
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      path: REFRESH_TOKEN_COOKIE_PATH,
    });
  }
}
