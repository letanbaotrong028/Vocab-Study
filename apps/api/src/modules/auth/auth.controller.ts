import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { extractClientIp } from '../../common/utils/crypto.util';
import { REFRESH_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_PATH } from './auth.constants';
import { AuthService, type RequestSessionMeta } from './auth.service';
import {
  AuthResponseDto,
  CurrentAuthSessionDto,
  MessageResponseDto,
  RefreshResponseDto,
  RegisterResponseDto,
} from './dto/auth-response.dto';
import { EmailOnlyDto } from './dto/email-only.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';

@ApiTags('Auth')
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Đăng ký tài khoản mới và gửi mã OTP xác minh email (6 số)' })
  @ApiCreatedResponse({ type: RegisterResponseDto })
  @ApiBadRequestResponse({ description: 'Dữ liệu đầu vào không hợp lệ' })
  @ApiConflictResponse({ description: 'Email đã được đăng ký' })
  @ApiTooManyRequestsResponse({ description: 'Gửi quá nhiều yêu cầu, vui lòng thử lại sau' })
  register(@Body() dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.authService.register(dto);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Xác minh email bằng OTP 6 số, kích hoạt tài khoản và cấp phiên đăng nhập',
  })
  @ApiOkResponse({
    type: AuthResponseDto,
    description: 'Trả Access Token trong JSON và gắn Refresh Token qua Set-Cookie HttpOnly',
  })
  @ApiBadRequestResponse({ description: 'Mã OTP sai, hết hạn hoặc đã sử dụng' })
  @ApiTooManyRequestsResponse({ description: 'Nhập sai OTP quá số lần cho phép' })
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    const bundle = await this.authService.verifyEmail(dto, this.extractMeta(req));
    this.setRefreshCookie(res, bundle.rawRefreshToken);
    return bundle.response;
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Gửi lại mã OTP xác minh email (chống dò email, cooldown 60s)' })
  @ApiOkResponse({ type: MessageResponseDto })
  resendVerification(@Body() dto: EmailOnlyDto): Promise<MessageResponseDto> {
    return this.authService.resendVerification(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Đăng nhập bằng Email & Mật khẩu' })
  @ApiOkResponse({
    type: AuthResponseDto,
    description: 'Trả Access Token trong JSON và gắn Refresh Token qua Set-Cookie HttpOnly',
  })
  @ApiUnauthorizedResponse({ description: 'Email hoặc mật khẩu không chính xác' })
  @ApiForbiddenResponse({ description: 'Email chưa xác minh hoặc tài khoản bị khóa' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    const bundle = await this.authService.login(dto, this.extractMeta(req));
    this.setRefreshCookie(res, bundle.rawRefreshToken);
    return bundle.response;
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Đăng nhập / liên kết tài khoản bằng Google ID Token' })
  @ApiOkResponse({
    type: AuthResponseDto,
    description: 'Trả Access Token trong JSON và gắn Refresh Token qua Set-Cookie HttpOnly',
  })
  @ApiUnauthorizedResponse({ description: 'Google ID token không hợp lệ hoặc email chưa xác minh' })
  @ApiForbiddenResponse({ description: 'Tài khoản bị khóa hoặc đã xóa' })
  async googleLogin(
    @Body() dto: GoogleLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    const bundle = await this.authService.googleLogin(dto, this.extractMeta(req));
    this.setRefreshCookie(res, bundle.rawRefreshToken);
    return bundle.response;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfOriginGuard)
  @ApiCookieAuth('vocabstudy_refresh_token')
  @ApiOperation({
    summary: 'Xoay vòng Refresh Token (HttpOnly Cookie) và cấp Access Token mới',
  })
  @ApiOkResponse({ type: RefreshResponseDto })
  @ApiUnauthorizedResponse({ description: 'Cookie không hợp lệ, hết hạn hoặc bị tái sử dụng' })
  @ApiForbiddenResponse({ description: 'Origin không hợp lệ (chặn CSRF)' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RefreshResponseDto> {
    const rawRefreshToken = this.readRefreshCookie(req);
    try {
      const bundle = await this.authService.refresh(rawRefreshToken, this.extractMeta(req));
      this.setRefreshCookie(res, bundle.rawRefreshToken);
      return bundle.response;
    } catch (error) {
      this.clearRefreshCookie(res);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(CsrfOriginGuard)
  @ApiCookieAuth('vocabstudy_refresh_token')
  @ApiOperation({ summary: 'Đăng xuất phiên hiện tại và xóa HttpOnly Refresh Token cookie' })
  @ApiNoContentResponse({ description: 'Đăng xuất thành công' })
  @ApiForbiddenResponse({ description: 'Origin không hợp lệ (chặn CSRF)' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const rawRefreshToken = this.readRefreshCookie(req);
    await this.authService.logout(rawRefreshToken);
    this.clearRefreshCookie(res);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(CsrfOriginGuard, JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Đăng xuất toàn bộ thiết bị (thu hồi mọi phiên đang hoạt động)' })
  @ApiNoContentResponse({ description: 'Đã thu hồi toàn bộ phiên đăng nhập' })
  @ApiUnauthorizedResponse({ description: 'Thiếu hoặc sai Access Token' })
  @ApiForbiddenResponse({ description: 'Origin không hợp lệ (chặn CSRF)' })
  async logoutAll(
    @CurrentUser('id') userId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logoutAll(userId);
    this.clearRefreshCookie(res);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Yêu cầu gửi mã OTP đặt lại mật khẩu (chống dò email)' })
  @ApiOkResponse({ type: MessageResponseDto })
  forgotPassword(@Body() dto: EmailOnlyDto): Promise<MessageResponseDto> {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Đặt lại mật khẩu bằng OTP và thu hồi toàn bộ phiên cũ' })
  @ApiOkResponse({ type: MessageResponseDto })
  @ApiBadRequestResponse({ description: 'Mã OTP không hợp lệ hoặc đã hết hạn' })
  @ApiTooManyRequestsResponse({ description: 'Nhập sai OTP quá số lần cho phép' })
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MessageResponseDto> {
    const result = await this.authService.resetPassword(dto);
    this.clearRefreshCookie(res);
    return result;
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Kiểm tra phiên hiện tại bằng Bearer Access Token' })
  @ApiOkResponse({ type: CurrentAuthSessionDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  me(@CurrentUser() user: AuthUser): CurrentAuthSessionDto {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      role: user.role,
      status: user.status,
    };
  }

  private extractMeta(req: Request): RequestSessionMeta {
    const ua = req.headers['user-agent'];
    return {
      ipAddress: extractClientIp(req),
      userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null,
    };
  }

  private readRefreshCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const raw = cookies?.[REFRESH_TOKEN_COOKIE_NAME];
    return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
  }

  private getBaseCookieOptions(): CookieOptions {
    const isProduction = this.configService.get<string>('NODE_ENV', 'development') === 'production';
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      path: REFRESH_TOKEN_COOKIE_PATH,
    };
  }

  private setRefreshCookie(res: Response, rawRefreshToken: string): void {
    const ttlDays = this.configService.get<number>('REFRESH_TOKEN_TTL_DAYS', 30);
    res.cookie(REFRESH_TOKEN_COOKIE_NAME, rawRefreshToken, {
      ...this.getBaseCookieOptions(),
      maxAge: ttlDays * 24 * 60 * 60 * 1000,
    });
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, this.getBaseCookieOptions());
  }
}
