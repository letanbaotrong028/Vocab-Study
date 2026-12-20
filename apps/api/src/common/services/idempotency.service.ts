import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { computeIdempotencyRequestHash } from '../utils/idempotency.util';

export interface IdempotentWorkResult<T> {
  resourceId: string | null;
  responseStatus: number;
  body: T;
}

export interface IdempotentExecutionResult<T> {
  replayed: boolean;
  statusCode: number;
  body: T;
}

const DEFAULT_IDEMPOTENCY_TTL_HOURS = 24;

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Executes a state-changing operation atomically inside ONE PostgreSQL transaction with:
   * 1. Transaction-scoped advisory lock per (userId, action, idempotencyKey) to serialize double-clicks.
   * 2. Same key + same canonical requestHash -> returns stored response with HTTP 200 (idempotent replay).
   * 3. Same key + different requestHash -> throws 409 Conflict (never silently returns stale result).
   */
  async execute<T>(params: {
    userId: string;
    action: string;
    idempotencyKey: string;
    requestPayload: unknown;
    ttlHours?: number;
    work: (tx: Prisma.TransactionClient) => Promise<IdempotentWorkResult<T>>;
  }): Promise<IdempotentExecutionResult<T>> {
    const requestHash = computeIdempotencyRequestHash(params.requestPayload);
    const ttlHours = params.ttlHours ?? DEFAULT_IDEMPOTENCY_TTL_HOURS;

    return this.prisma.$transaction(
      async (tx) => {
        const lockKey = `idempotency|${params.userId}|${params.action}|${params.idempotencyKey}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

        const now = new Date();
        const existing = await tx.idempotencyRecord.findUnique({
          where: {
            userId_action_idempotencyKey: {
              userId: params.userId,
              action: params.action,
              idempotencyKey: params.idempotencyKey,
            },
          },
          select: {
            id: true,
            requestHash: true,
            responseBody: true,
            expiresAt: true,
          },
        });

        if (existing) {
          if (existing.expiresAt > now) {
            if (existing.requestHash !== requestHash) {
              throw new ConflictException(
                'Idempotency-Key đã được sử dụng với dữ liệu yêu cầu khác',
              );
            }
            return {
              replayed: true,
              statusCode: 200,
              body: existing.responseBody as T,
            };
          }

          // Expired record: remove before re-executing cleanly.
          await tx.idempotencyRecord.delete({ where: { id: existing.id } });
        }

        const result = await params.work(tx);
        const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);

        await tx.idempotencyRecord.create({
          data: {
            userId: params.userId,
            action: params.action,
            idempotencyKey: params.idempotencyKey,
            requestHash,
            responseStatus: result.responseStatus,
            resourceId: result.resourceId,
            responseBody: result.body as Prisma.InputJsonValue,
            expiresAt,
          },
        });

        return {
          replayed: false,
          statusCode: result.responseStatus,
          body: result.body,
        };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }
}
