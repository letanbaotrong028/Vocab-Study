import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedRequest } from '../interfaces/auth-user.interface';
import { CsrfOriginGuard } from './csrf-origin.guard';
import { JwtAuthGuard } from './jwt-auth.guard';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';
import { RolesGuard } from './roles.guard';

function createHttpContext(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    getHandler: () => (() => undefined) as never,
    getClass: () => class {} as never,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('Auth Guards (Unit)', () => {
  describe('JwtAuthGuard', () => {
    let reflector: jest.Mocked<Reflector>;
    let jwtService: jest.Mocked<JwtService>;
    let configService: jest.Mocked<ConfigService>;
    let prisma: { authSession: { findUnique: jest.Mock } };
    let guard: JwtAuthGuard;

    beforeEach(() => {
      reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) } as never;
      jwtService = { verifyAsync: jest.fn() } as never;
      configService = {
        getOrThrow: jest.fn().mockReturnValue('secret-32-chars-minimum-value!!'),
      } as never;
      prisma = { authSession: { findUnique: jest.fn() } };
      guard = new JwtAuthGuard(
        reflector,
        jwtService,
        configService,
        prisma as unknown as PrismaService,
      );
    });

    it('allows @Public() routes without Authorization header', async () => {
      reflector.getAllAndOverride.mockReturnValue(true);
      await expect(guard.canActivate(createHttpContext({ headers: {} }))).resolves.toBe(true);
    });

    it('rejects missing Bearer token with 401', async () => {
      await expect(guard.canActivate(createHttpContext({ headers: {} }))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rejects revoked sessions immediately with 401', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'u1',
        email: 'a@b.com',
        role: 'USER',
        sid: 's1',
      });
      prisma.authSession.findUnique.mockResolvedValue({
        id: 's1',
        userId: 'u1',
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'u1',
          email: 'a@b.com',
          displayName: 'A',
          avatarUrl: null,
          role: 'USER',
          status: 'ACTIVE',
        },
      });

      await expect(
        guard.canActivate(createHttpContext({ headers: { authorization: 'Bearer valid-jwt' } })),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects SUSPENDED accounts with 403', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'u1',
        email: 'a@b.com',
        role: 'USER',
        sid: 's1',
      });
      prisma.authSession.findUnique.mockResolvedValue({
        id: 's1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'u1',
          email: 'a@b.com',
          displayName: 'A',
          avatarUrl: null,
          role: 'USER',
          status: 'SUSPENDED',
        },
      });

      await expect(
        guard.canActivate(createHttpContext({ headers: { authorization: 'Bearer valid-jwt' } })),
      ).rejects.toThrow(ForbiddenException);
    });

    it('attaches request.user when JWT and session are active', async () => {
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'u1',
        email: 'a@b.com',
        role: 'ADMIN',
        sid: 's1',
      });
      prisma.authSession.findUnique.mockResolvedValue({
        id: 's1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'u1',
          email: 'a@b.com',
          displayName: 'Admin',
          avatarUrl: null,
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      });

      const req: Partial<AuthenticatedRequest> = {
        headers: { authorization: 'Bearer valid-jwt' },
      };
      await expect(guard.canActivate(createHttpContext(req))).resolves.toBe(true);
      expect(req.user).toEqual(
        expect.objectContaining({
          id: 'u1',
          email: 'a@b.com',
          role: 'ADMIN',
          sessionId: 's1',
        }),
      );
    });
  });

  describe('RolesGuard', () => {
    it('blocks USER on ADMIN-only endpoint with 403 and allows ADMIN', () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue(['ADMIN']),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);

      expect(() =>
        guard.canActivate(
          createHttpContext({
            user: {
              id: 'u1',
              email: 'u@test.com',
              displayName: 'U',
              avatarUrl: null,
              role: 'USER',
              status: 'ACTIVE',
              sessionId: 's1',
            },
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(
        guard.canActivate(
          createHttpContext({
            user: {
              id: 'a1',
              email: 'a@test.com',
              displayName: 'A',
              avatarUrl: null,
              role: 'ADMIN',
              status: 'ACTIVE',
              sessionId: 's2',
            },
          }),
        ),
      ).toBe(true);
    });
  });

  describe('CsrfOriginGuard', () => {
    function buildGuard(env: Record<string, string>) {
      const config = {
        get: jest.fn((key: string, fallback?: string) => env[key] ?? fallback),
      } as unknown as ConfigService;
      return new CsrfOriginGuard(config);
    }

    it('allows whitelisted frontend origin and same-origin Swagger host', () => {
      const guard = buildGuard({ CORS_ORIGIN: 'http://localhost:3000', NODE_ENV: 'development' });

      expect(
        guard.canActivate(
          createHttpContext({
            headers: { origin: 'http://localhost:3000', host: 'localhost:3001' },
            protocol: 'http',
          }),
        ),
      ).toBe(true);

      expect(
        guard.canActivate(
          createHttpContext({
            headers: { origin: 'http://localhost:3001', host: 'localhost:3001' },
            protocol: 'http',
          }),
        ),
      ).toBe(true);
    });

    it('blocks untrusted origin with 403 and requires Origin/Referer in production', () => {
      const guard = buildGuard({ CORS_ORIGIN: 'https://vocabstudy.vn', NODE_ENV: 'production' });

      expect(() =>
        guard.canActivate(
          createHttpContext({
            headers: { origin: 'https://evil.example', host: 'api.vocabstudy.vn' },
            protocol: 'https',
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        guard.canActivate(
          createHttpContext({
            headers: { host: 'api.vocabstudy.vn' },
            protocol: 'https',
          }),
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('OptionalJwtAuthGuard', () => {
    it('allows guest without Authorization header, attaches user when valid, and throws 401 on invalid token', async () => {
      const jwtService = { verifyAsync: jest.fn() } as unknown as jest.Mocked<JwtService>;
      const configService = {
        getOrThrow: jest.fn().mockReturnValue('test-secret-at-least-32-chars-long'),
      } as unknown as jest.Mocked<ConfigService>;
      const prisma = { authSession: { findUnique: jest.fn() } };
      const guard = new OptionalJwtAuthGuard(
        jwtService,
        configService,
        prisma as unknown as PrismaService,
      );

      // Guest (no Authorization header) -> allowed, req.user stays undefined
      const guestReq: Partial<AuthenticatedRequest> = { headers: {} };
      await expect(guard.canActivate(createHttpContext(guestReq))).resolves.toBe(true);
      expect(guestReq.user).toBeUndefined();

      // Invalid Bearer token -> 401
      jwtService.verifyAsync.mockRejectedValueOnce(new Error('invalid'));
      await expect(
        guard.canActivate(createHttpContext({ headers: { authorization: 'Bearer bad' } })),
      ).rejects.toThrow(UnauthorizedException);

      // Valid Bearer token with active session -> attaches req.user
      jwtService.verifyAsync.mockResolvedValueOnce({
        sub: 'u1',
        email: 'learner@test.com',
        role: 'USER',
        sid: 's1',
      });
      prisma.authSession.findUnique.mockResolvedValueOnce({
        id: 's1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'u1',
          email: 'learner@test.com',
          displayName: 'Learner',
          avatarUrl: null,
          role: 'USER',
          status: 'ACTIVE',
        },
      });

      const authedReq: Partial<AuthenticatedRequest> = {
        headers: { authorization: 'Bearer good-jwt' },
      };
      await expect(guard.canActivate(createHttpContext(authedReq))).resolves.toBe(true);
      expect(authedReq.user?.id).toBe('u1');
    });
  });
});
