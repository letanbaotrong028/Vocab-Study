import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

/**
 * Protects cookie-authenticated endpoints (/auth/refresh, /auth/logout, /auth/logout-all)
 * against cross-site request forgery by validating Origin / Referer against allowed origins.
 */
@Injectable()
export class CsrfOriginGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const allowedOrigins = this.buildAllowedOrigins(request);

    const originHeader = request.headers.origin;
    const refererHeader = request.headers.referer;
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');

    const candidateOrigin = this.extractOrigin(originHeader) ?? this.extractOrigin(refererHeader);

    if (!candidateOrigin) {
      // In production, browser cookie-based state-changing requests must send Origin or Referer.
      if (nodeEnv === 'production') {
        throw new ForbiddenException('Missing Origin or Referer header');
      }
      return true;
    }

    if (!allowedOrigins.has(candidateOrigin)) {
      throw new ForbiddenException('Request origin is not allowed');
    }

    return true;
  }

  private buildAllowedOrigins(request: Request): Set<string> {
    const corsOriginRaw = this.configService.get<string>('CORS_ORIGIN', 'http://localhost:3000');
    const allowed = new Set(
      corsOriginRaw
        .split(',')
        .map((origin) => origin.trim().replace(/\/$/, ''))
        .filter(Boolean),
    );

    // Allow same-origin requests (e.g., Swagger UI hosted on the API origin itself).
    const host = request.headers.host;
    if (host) {
      const forwardedProto = request.headers['x-forwarded-proto'];
      const proto =
        typeof forwardedProto === 'string'
          ? forwardedProto.split(',')[0].trim()
          : request.protocol || 'http';
      allowed.add(`${proto}://${host}`);
      if (this.configService.get<string>('NODE_ENV', 'development') !== 'production') {
        allowed.add(`http://${host}`);
      }
    }

    return allowed;
  }

  private extractOrigin(headerValue: string | string[] | undefined): string | null {
    const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    if (!raw || typeof raw !== 'string') {
      return null;
    }
    try {
      return new URL(raw).origin;
    } catch {
      return null;
    }
  }
}
