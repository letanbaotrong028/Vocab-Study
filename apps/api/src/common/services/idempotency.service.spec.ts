import { ConflictException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { computeIdempotencyRequestHash } from '../utils/idempotency.util';
import { IdempotencyService } from './idempotency.service';

describe('IdempotencyService', () => {
  function createMockPrisma(
    existingRecord: {
      id: string;
      requestHash: string;
      responseBody: unknown;
      expiresAt: Date;
    } | null,
  ) {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      idempotencyRecord: {
        findUnique: jest.fn().mockResolvedValue(existingRecord),
        delete: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    } as unknown as PrismaService;

    return { prisma, tx };
  }

  it('executes work, acquires advisory lock, stores canonical requestHash, and returns 201 on first call', async () => {
    const { prisma, tx } = createMockPrisma(null);
    const service = new IdempotencyService(prisma);

    const payload = { action: 'CLONE_DECK', deckId: 'deck-1', title: 'IELTS', folderId: null };
    const work = jest.fn().mockResolvedValue({
      resourceId: 'cloned-1',
      responseStatus: 201,
      body: { clonedDeckId: 'cloned-1', title: 'IELTS' },
    });

    const result = await service.execute({
      userId: 'user-1',
      action: 'CLONE_DECK',
      idempotencyKey: 'key-001',
      requestPayload: payload,
      work,
    });

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(work).toHaveBeenCalledTimes(1);
    expect(tx.idempotencyRecord.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          action: 'CLONE_DECK',
          idempotencyKey: 'key-001',
          requestHash: computeIdempotencyRequestHash(payload),
          responseStatus: 201,
          resourceId: 'cloned-1',
        }),
      }),
    );
    expect(result).toEqual({
      replayed: false,
      statusCode: 201,
      body: { clonedDeckId: 'cloned-1', title: 'IELTS' },
    });
  });

  it('replays stored response with HTTP 200 without re-running work when key and requestHash match', async () => {
    const payload = { action: 'CLONE_DECK', deckId: 'deck-1', title: 'IELTS', folderId: null };
    const storedBody = { clonedDeckId: 'cloned-1', title: 'IELTS' };
    const { prisma } = createMockPrisma({
      id: 'rec-1',
      requestHash: computeIdempotencyRequestHash(payload),
      responseBody: storedBody,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const service = new IdempotencyService(prisma);
    const work = jest.fn();

    const result = await service.execute({
      userId: 'user-1',
      action: 'CLONE_DECK',
      idempotencyKey: 'key-001',
      requestPayload: { folderId: null, title: 'IELTS', deckId: 'deck-1', action: 'CLONE_DECK' },
      work,
    });

    expect(work).not.toHaveBeenCalled();
    expect(result).toEqual({
      replayed: true,
      statusCode: 200,
      body: storedBody,
    });
  });

  it('throws 409 Conflict when same Idempotency-Key is reused with a different payload', async () => {
    const originalPayload = {
      action: 'CLONE_DECK',
      deckId: 'deck-1',
      title: 'IELTS',
      folderId: null,
    };
    const { prisma } = createMockPrisma({
      id: 'rec-1',
      requestHash: computeIdempotencyRequestHash(originalPayload),
      responseBody: { clonedDeckId: 'cloned-1' },
      expiresAt: new Date(Date.now() + 60_000),
    });

    const service = new IdempotencyService(prisma);
    const work = jest.fn();

    await expect(
      service.execute({
        userId: 'user-1',
        action: 'CLONE_DECK',
        idempotencyKey: 'key-001',
        requestPayload: {
          action: 'CLONE_DECK',
          deckId: 'deck-1',
          title: 'TOEIC',
          folderId: null,
        },
        work,
      }),
    ).rejects.toThrow(ConflictException);

    expect(work).not.toHaveBeenCalled();
  });

  it('deletes expired record and executes work cleanly', async () => {
    const { prisma, tx } = createMockPrisma({
      id: 'rec-expired',
      requestHash: '0'.repeat(64),
      responseBody: { old: true },
      expiresAt: new Date(Date.now() - 10_000),
    });

    const service = new IdempotencyService(prisma);
    const work = jest.fn().mockResolvedValue({
      resourceId: 'new-1',
      responseStatus: 201,
      body: { clonedDeckId: 'new-1' },
    });

    const result = await service.execute({
      userId: 'user-1',
      action: 'CLONE_DECK',
      idempotencyKey: 'key-expired',
      requestPayload: { action: 'CLONE_DECK', deckId: 'deck-2', title: null, folderId: null },
      work,
    });

    expect(tx.idempotencyRecord.delete).toHaveBeenCalledWith({ where: { id: 'rec-expired' } });
    expect(work).toHaveBeenCalledTimes(1);
    expect(result.replayed).toBe(false);
    expect(result.statusCode).toBe(201);
  });
});
