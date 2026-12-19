import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedRequest, JwtAccessPayload } from '../interfaces/auth-user.interface';

/**
 * Allows anonymous guest access when no Authorization header is sent.
 * When a Bearer token IS sent, verifies signature + live auth_sessions + ACTIVE status
 * identically to JwtAuthGuard (rejects tampered/revoked tokens with 401 instead of silently downgrading).
 */
@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.trim()) {
      return true;
    }

    const [scheme, token] = authHeader.trim().split(/\s+/);
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new UnauthorizedException('Malformed Authorization header');
    }

    let payload: JwtAccessPayload;
    try {
      const secret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
      payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token, { secret });
    } catch {
      throw new UnauthorizedException('Access token is invalid or expired');
    }

    if (!payload.sub || !payload.sid) {
      throw new UnauthorizedException('Access token payload is invalid');
    }

    const session = await this.prisma.authSession.findUnique({
      where: { id: payload.sid },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt !== null ||
      session.expiresAt <= new Date()
    ) {
      throw new UnauthorizedException('Session has been revoked or expired');
    }

    if (session.user.status === 'PENDING_VERIFICATION') {
      throw new ForbiddenException('Email verification is required');
    }

    if (session.user.status === 'SUSPENDED') {
      throw new ForbiddenException('Account is suspended');
    }

    if (session.user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is no longer active');
    }

    request.user = {
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.displayName,
      avatarUrl: session.user.avatarUrl,
      role: session.user.role,
      status: session.user.status,
      sessionId: session.id,
    };

    return true;
  }
}
