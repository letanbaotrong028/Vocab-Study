import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Prisma } from '../../../generated/prisma/client';
import type { ChallengePurpose, Theme, UserRole } from '../../../generated/prisma/enums';
import type { JwtAccessPayload } from '../../common/interfaces/auth-user.interface';
import {
  generateNumericOtp,
  generateOpaqueRefreshToken,
  hashOtp,
  hashPassword,
  hashRefreshToken,
  normalizeEmail,
  verifyOtpHash,
  verifyPassword,
} from '../../common/utils/crypto.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AUTH_MESSAGES } from './auth.constants';
import { AuthMailService } from './auth-mail.service';
import type {
  AuthResponseDto,
  AuthUserSummaryDto,
  MessageResponseDto,
  RefreshResponseDto,
  RegisterResponseDto,
} from './dto/auth-response.dto';
import type { EmailOnlyDto } from './dto/email-only.dto';
import type { GoogleLoginDto } from './dto/google-login.dto';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { ResetPasswordDto } from './dto/reset-password.dto';
import type { VerifyEmailDto } from './dto/verify-email.dto';
import { GoogleOAuthService } from './google-oauth.service';
import { evaluateOtpIssuancePolicy } from './otp-rate-limit.util';

export interface RequestSessionMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface AuthSessionBundle {
  response: AuthResponseDto;
  rawRefreshToken: string;
}

export interface RefreshSessionBundle {
  response: RefreshResponseDto;
  rawRefreshToken: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: AuthMailService,
    private readonly googleOAuthService: GoogleOAuthService,
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    const email = normalizeEmail(dto.email);
    const displayName = dto.displayName.trim();

    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Email này đã được đăng ký');
    }

    const passwordHash = hashPassword(dto.password);
    const otp = generateNumericOtp(6);
    const challengeId = randomUUID();
    const otpTtlMinutes = this.configService.get<number>('OTP_TTL_MINUTES', 10);
    const otpPepper = this.configService.getOrThrow<string>('OTP_PEPPER');
    const expiresAt = new Date(Date.now() + otpTtlMinutes * 60 * 1000);
    const codeDigest = hashOtp(otpPepper, challengeId, email, 'VERIFY_EMAIL', otp);

    let createdUserId: string;
    try {
      createdUserId = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            displayName,
            passwordHash,
            role: 'USER',
            status: 'PENDING_VERIFICATION',
            preferences: {
              create: {
                theme: 'LIGHT',
                timezone: 'Asia/Ho_Chi_Minh',
                leaderboardVisible: true,
              },
            },
            stats: {
              create: {},
            },
          },
          select: { id: true },
        });

        await tx.authChallenge.create({
          data: {
            id: challengeId,
            userId: user.id,
            targetEmail: email,
            purpose: 'VERIFY_EMAIL',
            codeDigest,
            expiresAt,
          },
        });

        return user.id;
      });
    } catch (error) {
      if (this.isPrismaUniqueViolation(error)) {
        throw new ConflictException('Email này đã được đăng ký');
      }
      throw error;
    }

    try {
      await this.mailService.sendOtpEmail({
        to: email,
        otp,
        purpose: 'VERIFY_EMAIL',
        expiresMinutes: otpTtlMinutes,
      });
    } catch (mailError) {
      // Do not leave a half-registered unverified user behind when OTP delivery fails.
      await this.prisma
        .$transaction(async (tx) => {
          await tx.userStats.deleteMany({ where: { userId: createdUserId } });
          await tx.user.deleteMany({
            where: { id: createdUserId, status: 'PENDING_VERIFICATION' },
          });
        })
        .catch(() => undefined);
      throw mailError;
    }

    return {
      message: AUTH_MESSAGES.REGISTER_SUCCESS,
      email,
      expiresInSeconds: otpTtlMinutes * 60,
    };
  }

  async verifyEmail(dto: VerifyEmailDto, meta: RequestSessionMeta): Promise<AuthSessionBundle> {
    const email = normalizeEmail(dto.email);
    const rawRefreshToken = generateOpaqueRefreshToken();
    const refreshDigest = this.computeRefreshDigest(rawRefreshToken);
    const refreshExpiresAt = this.computeRefreshExpiry();

    const activated = await this.executeWithVerifiedOtp(
      email,
      'VERIFY_EMAIL',
      dto.otp,
      async (tx, now) => {
        const user = await tx.user.findUnique({
          where: { email },
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
            role: true,
            status: true,
            preferences: { select: { theme: true } },
          },
        });

        if (!user || user.status !== 'PENDING_VERIFICATION') {
          throw new BadRequestException('Tài khoản không ở trạng thái chờ xác minh');
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            status: 'ACTIVE',
            emailVerifiedAt: now,
          },
        });

        const session = await tx.authSession.create({
          data: {
            userId: user.id,
            refreshTokenDigest: refreshDigest,
            userAgent: meta.userAgent,
            ipAddress: meta.ipAddress,
            expiresAt: refreshExpiresAt,
            lastSeenAt: now,
          },
          select: { id: true },
        });

        return { user, sessionId: session.id };
      },
    );

    return this.buildAuthBundle(activated.user, activated.sessionId, rawRefreshToken);
  }

  async resendVerification(dto: EmailOnlyDto): Promise<MessageResponseDto> {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, status: true },
    });

    if (user && user.status === 'PENDING_VERIFICATION') {
      await this.issueNewOtpIfAllowed(user.id, email, 'VERIFY_EMAIL');
    }

    return { message: AUTH_MESSAGES.RESEND_OTP_GENERIC };
  }

  async login(dto: LoginDto, meta: RequestSessionMeta): Promise<AuthSessionBundle> {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        displayName: true,
        avatarUrl: true,
        passwordHash: true,
        role: true,
        status: true,
        preferences: { select: { theme: true } },
      },
    });

    const isPasswordValid = verifyPassword(dto.password, user?.passwordHash ?? null);
    if (!user || !isPasswordValid) {
      throw new UnauthorizedException(AUTH_MESSAGES.INVALID_CREDENTIALS);
    }

    if (user.status === 'PENDING_VERIFICATION') {
      throw new ForbiddenException('Vui lòng xác minh email trước khi đăng nhập');
    }

    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('Tài khoản hiện không thể đăng nhập');
    }

    const now = new Date();
    const rawRefreshToken = generateOpaqueRefreshToken();
    const session = await this.prisma.authSession.create({
      data: {
        userId: user.id,
        refreshTokenDigest: this.computeRefreshDigest(rawRefreshToken),
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        expiresAt: this.computeRefreshExpiry(),
        lastSeenAt: now,
      },
      select: { id: true },
    });

    return this.buildAuthBundle(user, session.id, rawRefreshToken);
  }

  async googleLogin(dto: GoogleLoginDto, meta: RequestSessionMeta): Promise<AuthSessionBundle> {
    const identity = await this.googleOAuthService.verifyIdToken(dto.idToken);
    const now = new Date();
    const rawRefreshToken = generateOpaqueRefreshToken();
    const refreshDigest = this.computeRefreshDigest(rawRefreshToken);
    const refreshExpiresAt = this.computeRefreshExpiry();

    const result = await this.prisma.$transaction(async (tx) => {
      const existingOAuth = await tx.oAuthAccount.findUnique({
        where: {
          provider_providerSubject: {
            provider: 'GOOGLE',
            providerSubject: identity.sub,
          },
        },
        select: {
          user: {
            select: {
              id: true,
              email: true,
              displayName: true,
              avatarUrl: true,
              role: true,
              status: true,
              preferences: { select: { theme: true } },
            },
          },
        },
      });

      let targetUser = existingOAuth?.user ?? null;

      if (!targetUser) {
        const userByEmail = await tx.user.findUnique({
          where: { email: identity.email },
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
            role: true,
            status: true,
            preferences: { select: { theme: true } },
            oauthAccounts: {
              where: { provider: 'GOOGLE' },
              select: { providerSubject: true },
            },
          },
        });

        if (!userByEmail) {
          targetUser = await tx.user.create({
            data: {
              email: identity.email,
              displayName: identity.displayName,
              avatarUrl: identity.avatarUrl,
              passwordHash: null,
              role: 'USER',
              status: 'ACTIVE',
              emailVerifiedAt: now,
              preferences: {
                create: {
                  theme: 'LIGHT',
                  timezone: 'Asia/Ho_Chi_Minh',
                  leaderboardVisible: true,
                },
              },
              stats: { create: {} },
              oauthAccounts: {
                create: {
                  provider: 'GOOGLE',
                  providerSubject: identity.sub,
                  providerEmail: identity.email,
                },
              },
            },
            select: {
              id: true,
              email: true,
              displayName: true,
              avatarUrl: true,
              role: true,
              status: true,
              preferences: { select: { theme: true } },
            },
          });
        } else if (userByEmail.status === 'PENDING_VERIFICATION') {
          // Anti-pre-hijacking defense (API_SPEC.md Section 3.3):
          // Clear unverified passwordHash and old OTP challenges before activating via verified Google identity.
          await tx.authChallenge.deleteMany({
            where: {
              OR: [{ userId: userByEmail.id }, { targetEmail: identity.email }],
            },
          });

          targetUser = await tx.user.update({
            where: { id: userByEmail.id },
            data: {
              passwordHash: null,
              status: 'ACTIVE',
              emailVerifiedAt: now,
              avatarUrl: userByEmail.avatarUrl ?? identity.avatarUrl,
              oauthAccounts: {
                create: {
                  provider: 'GOOGLE',
                  providerSubject: identity.sub,
                  providerEmail: identity.email,
                },
              },
            },
            select: {
              id: true,
              email: true,
              displayName: true,
              avatarUrl: true,
              role: true,
              status: true,
              preferences: { select: { theme: true } },
            },
          });
        } else if (userByEmail.status === 'ACTIVE') {
          const alreadyLinkedGoogle = userByEmail.oauthAccounts[0];
          if (alreadyLinkedGoogle && alreadyLinkedGoogle.providerSubject !== identity.sub) {
            throw new ConflictException('Email này đã được liên kết với một tài khoản Google khác');
          }
          if (!alreadyLinkedGoogle) {
            await tx.oAuthAccount.create({
              data: {
                userId: userByEmail.id,
                provider: 'GOOGLE',
                providerSubject: identity.sub,
                providerEmail: identity.email,
              },
            });
          }
          targetUser = userByEmail;
        } else {
          throw new ForbiddenException('Tài khoản hiện không khả dụng');
        }
      }

      if (targetUser.status !== 'ACTIVE') {
        throw new ForbiddenException('Tài khoản hiện không khả dụng');
      }

      const session = await tx.authSession.create({
        data: {
          userId: targetUser.id,
          refreshTokenDigest: refreshDigest,
          userAgent: meta.userAgent,
          ipAddress: meta.ipAddress,
          expiresAt: refreshExpiresAt,
          lastSeenAt: now,
        },
        select: { id: true },
      });

      return { user: targetUser, sessionId: session.id };
    });

    return this.buildAuthBundle(result.user, result.sessionId, rawRefreshToken);
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: RequestSessionMeta,
  ): Promise<RefreshSessionBundle> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Thiếu refresh token cookie');
    }

    const digest = this.computeRefreshDigest(rawRefreshToken);
    const initialLookup = await this.prisma.authSession.findUnique({
      where: { refreshTokenDigest: digest },
      select: { id: true, userId: true },
    });

    if (!initialLookup) {
      throw new UnauthorizedException('Refresh token không hợp lệ');
    }

    const nextRawRefreshToken = generateOpaqueRefreshToken();
    const nextRefreshDigest = this.computeRefreshDigest(nextRawRefreshToken);
    const nextExpiresAt = this.computeRefreshExpiry();

    // Serialize all refresh attempts for this user so concurrent replays cannot race.
    // IMPORTANT: Never throw inside the transaction after revoking sessions — return
    // the outcome so the revocation COMMITS first, then throw outside the transaction.
    type RefreshTxOutcome =
      | { kind: 'REUSE_DETECTED'; userId: string }
      | { kind: 'EXPIRED_OR_INACTIVE' }
      | {
          kind: 'ROTATED';
          newSessionId: string;
          user: { id: string; email: string; role: UserRole };
        };

    const outcome: RefreshTxOutcome = await this.prisma.$transaction(async (tx) => {
      const lockKey = `auth-refresh|${initialLookup.userId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const now = new Date();
      const session = await tx.authSession.findUnique({
        where: { id: initialLookup.id },
        select: {
          id: true,
          userId: true,
          revokedAt: true,
          expiresAt: true,
          user: {
            select: {
              id: true,
              email: true,
              role: true,
              status: true,
            },
          },
        },
      });

      if (!session) {
        return { kind: 'EXPIRED_OR_INACTIVE' };
      }

      // Refresh token reuse detection: a previously rotated/revoked token was replayed!
      if (session.revokedAt !== null) {
        await tx.authSession.updateMany({
          where: { userId: session.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return { kind: 'REUSE_DETECTED', userId: session.userId };
      }

      if (session.expiresAt <= now || session.user.status !== 'ACTIVE') {
        await tx.authSession.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: now },
        });
        return { kind: 'EXPIRED_OR_INACTIVE' };
      }

      await tx.authSession.update({
        where: { id: session.id },
        data: { revokedAt: now, lastSeenAt: now },
      });

      const created = await tx.authSession.create({
        data: {
          userId: session.userId,
          refreshTokenDigest: nextRefreshDigest,
          userAgent: meta.userAgent,
          ipAddress: meta.ipAddress,
          expiresAt: nextExpiresAt,
          lastSeenAt: now,
        },
        select: { id: true },
      });

      return {
        kind: 'ROTATED',
        newSessionId: created.id,
        user: {
          id: session.user.id,
          email: session.user.email,
          role: session.user.role,
        },
      };
    });

    if (outcome.kind === 'REUSE_DETECTED') {
      this.logger.warn(
        `Refresh token reuse detected for userId=${outcome.userId}; all active sessions revoked.`,
      );
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ, vui lòng đăng nhập lại');
    }

    if (outcome.kind === 'EXPIRED_OR_INACTIVE') {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hạn hoặc tài khoản không hoạt động');
    }

    const { accessToken, expiresIn } = await this.signAccessToken({
      sub: outcome.user.id,
      email: outcome.user.email,
      role: outcome.user.role,
      sid: outcome.newSessionId,
    });

    return {
      response: { accessToken, expiresIn },
      rawRefreshToken: nextRawRefreshToken,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }
    const digest = this.computeRefreshDigest(rawRefreshToken);
    await this.prisma.authSession.updateMany({
      where: { refreshTokenDigest: digest, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async forgotPassword(dto: EmailOnlyDto): Promise<MessageResponseDto> {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, status: true },
    });

    if (user && user.status === 'ACTIVE') {
      await this.issueNewOtpIfAllowed(user.id, email, 'RESET_PASSWORD');
    }

    return { message: AUTH_MESSAGES.FORGOT_PASSWORD_GENERIC };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<MessageResponseDto> {
    const email = normalizeEmail(dto.email);
    const newPasswordHash = hashPassword(dto.newPassword);

    await this.executeWithVerifiedOtp(email, 'RESET_PASSWORD', dto.otp, async (tx, now) => {
      const user = await tx.user.findUnique({
        where: { email },
        select: { id: true, status: true },
      });
      if (!user || user.status !== 'ACTIVE') {
        throw new BadRequestException('Không thể đặt lại mật khẩu cho tài khoản này');
      }

      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newPasswordHash },
      });

      // Revoke every active session immediately after a password reset.
      await tx.authSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    return { message: AUTH_MESSAGES.RESET_PASSWORD_SUCCESS };
  }

  async issueAccountDeletionOtp(userId: string, email: string): Promise<number> {
    const normalizedEmail = normalizeEmail(email);
    await this.issueNewOtpIfAllowed(userId, normalizedEmail, 'DELETE_ACCOUNT');
    const otpTtlMinutes = this.configService.get<number>('OTP_TTL_MINUTES', 10);
    return otpTtlMinutes * 60;
  }

  private async issueNewOtpIfAllowed(
    userId: string,
    email: string,
    purpose: ChallengePurpose,
  ): Promise<void> {
    const cooldownSeconds = this.configService.get<number>('OTP_RESEND_COOLDOWN_SECONDS', 60);
    const maxSendsPerHour = this.configService.get<number>('OTP_MAX_SENDS_PER_HOUR', 5);
    const maxSendsPerDay = this.configService.get<number>('OTP_MAX_SENDS_PER_DAY', 10);
    const otpTtlMinutes = this.configService.get<number>('OTP_TTL_MINUTES', 10);
    const otpPepper = this.configService.getOrThrow<string>('OTP_PEPPER');

    // Acquire a transaction-scoped advisory lock per (userId, purpose) BEFORE evaluating
    // progressive backoff and hourly/daily quotas so concurrent requests cannot race past limits.
    const issued = await this.prisma.$transaction(async (tx) => {
      const lockKey = `auth-otp|${userId}|${purpose}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const now = new Date();
      const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      const recentChallenges = await tx.authChallenge.findMany({
        where: {
          targetEmail: email,
          purpose,
          createdAt: { gte: oneDayAgo },
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
        take: maxSendsPerDay,
      });

      const sendsInLastDay = recentChallenges.length;
      const sendsInLastHour = recentChallenges.filter((c) => c.createdAt >= oneHourAgo).length;
      const decision = evaluateOtpIssuancePolicy({
        now,
        latestCreatedAt: recentChallenges[0]?.createdAt ?? null,
        sendsInLastHour,
        sendsInLastDay,
        baseCooldownSeconds: cooldownSeconds,
        maxSendsPerHour,
        maxSendsPerDay,
      });

      if (!decision.allowed) {
        if (
          decision.reason === 'HOURLY_QUOTA_EXCEEDED' ||
          decision.reason === 'DAILY_QUOTA_EXCEEDED'
        ) {
          this.logger.warn(
            `OTP issuance suppressed (${decision.reason}) for userId=${userId} purpose=${purpose}`,
          );
        }
        return null;
      }

      const otp = generateNumericOtp(6);
      const challengeId = randomUUID();
      const expiresAt = new Date(now.getTime() + otpTtlMinutes * 60 * 1000);
      const codeDigest = hashOtp(otpPepper, challengeId, email, purpose, otp);

      await tx.authChallenge.updateMany({
        where: { targetEmail: email, purpose, consumedAt: null },
        data: { consumedAt: now },
      });

      await tx.authChallenge.create({
        data: {
          id: challengeId,
          userId,
          targetEmail: email,
          purpose,
          codeDigest,
          expiresAt,
        },
      });

      return { challengeId, otp };
    });

    if (!issued) {
      return;
    }

    try {
      await this.mailService.sendOtpEmail({
        to: email,
        otp: issued.otp,
        purpose,
        expiresMinutes: otpTtlMinutes,
      });
    } catch (mailError) {
      // Remove unsent challenge so user is not blocked by cooldown on retry.
      await this.prisma.authChallenge
        .deleteMany({ where: { id: issued.challengeId } })
        .catch(() => undefined);
      throw mailError;
    }
  }

  async executeWithVerifiedOtp<T>(
    email: string,
    purpose: ChallengePurpose,
    otp: string,
    onValid: (tx: Prisma.TransactionClient, now: Date) => Promise<T>,
  ): Promise<T> {
    const maxAttempts = this.configService.get<number>('OTP_MAX_ATTEMPTS', 5);
    const otpPepper = this.configService.getOrThrow<string>('OTP_PEPPER');

    type LockedChallengeRow = {
      id: string;
      code_digest: string;
      expires_at: Date;
      failed_attempts: number;
    };

    type OtpOutcome =
      | { kind: 'NOT_FOUND' }
      | { kind: 'EXPIRED' }
      | { kind: 'LOCKED' }
      | { kind: 'WRONG_OTP' }
      | { kind: 'VALID'; data: T };

    // Serialize concurrent OTP verification attempts per (email, purpose) and lock the challenge row.
    // IMPORTANT: Never throw inside this transaction after incrementing failed_attempts;
    // return the outcome so PostgreSQL COMMITS the increment first, then throw outside.
    const outcome: OtpOutcome = await this.prisma.$transaction(async (tx) => {
      const lockKey = `auth-otp-verify|${email}|${purpose}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const rows = await tx.$queryRaw<LockedChallengeRow[]>`
        SELECT id, code_digest, expires_at, failed_attempts
        FROM auth_challenges
        WHERE target_email = ${email}
          AND purpose = ${purpose}::"ChallengePurpose"
          AND consumed_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
        FOR UPDATE
      `;

      const challenge = rows[0];
      if (!challenge) {
        return { kind: 'NOT_FOUND' };
      }

      const now = new Date();
      if (challenge.expires_at <= now) {
        return { kind: 'EXPIRED' };
      }

      if (challenge.failed_attempts >= maxAttempts) {
        return { kind: 'LOCKED' };
      }

      const isMatch = verifyOtpHash(
        otpPepper,
        challenge.id,
        email,
        purpose,
        otp,
        challenge.code_digest,
      );
      if (!isMatch) {
        const updatedRows = await tx.$queryRaw<Array<{ failed_attempts: number }>>`
          UPDATE auth_challenges
          SET failed_attempts = failed_attempts + 1
          WHERE id = ${challenge.id}::uuid
            AND consumed_at IS NULL
            AND failed_attempts < ${maxAttempts}
          RETURNING failed_attempts
        `;
        const newAttempts = updatedRows[0]?.failed_attempts ?? maxAttempts;
        return { kind: newAttempts >= maxAttempts ? 'LOCKED' : 'WRONG_OTP' };
      }

      const consumed = await tx.authChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (consumed.count === 0) {
        return { kind: 'NOT_FOUND' };
      }

      const data = await onValid(tx, now);
      return { kind: 'VALID', data };
    });

    switch (outcome.kind) {
      case 'NOT_FOUND':
        throw new BadRequestException('Mã OTP không hợp lệ hoặc đã hết hạn');
      case 'EXPIRED':
        throw new BadRequestException('Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới');
      case 'LOCKED':
        throw new HttpException(
          'Bạn đã nhập sai mã OTP quá số lần cho phép. Vui lòng yêu cầu mã mới',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      case 'WRONG_OTP':
        throw new BadRequestException('Mã OTP không chính xác');
      case 'VALID':
        return outcome.data;
    }
  }

  private async buildAuthBundle(
    user: {
      id: string;
      email: string;
      displayName: string;
      avatarUrl: string | null;
      role: UserRole;
      preferences?: { theme: Theme } | null;
    },
    sessionId: string,
    rawRefreshToken: string,
  ): Promise<AuthSessionBundle> {
    const { accessToken, expiresIn } = await this.signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      sid: sessionId,
    });

    const summary: AuthUserSummaryDto = {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      role: user.role,
      theme: user.preferences?.theme ?? 'LIGHT',
    };

    return {
      response: {
        accessToken,
        expiresIn,
        user: summary,
      },
      rawRefreshToken,
    };
  }

  private async signAccessToken(
    payload: JwtAccessPayload,
  ): Promise<{ accessToken: string; expiresIn: number }> {
    const secret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const expiresIn = this.configService.get<number>('JWT_ACCESS_TTL_SECONDS', 900);
    const accessToken = await this.jwtService.signAsync(payload, {
      secret,
      expiresIn,
    });
    return { accessToken, expiresIn };
  }

  private computeRefreshDigest(rawRefreshToken: string): string {
    const pepper = this.configService.getOrThrow<string>('REFRESH_TOKEN_PEPPER');
    return hashRefreshToken(pepper, rawRefreshToken);
  }

  private computeRefreshExpiry(): Date {
    const days = this.configService.get<number>('REFRESH_TOKEN_TTL_DAYS', 30);
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }

  private isPrismaUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
    );
  }
}
