import { Prisma } from '../../../generated/prisma/client';

/**
 * Extracts the human-readable PostgreSQL exception text from Prisma 7 + pg adapter errors
 * (e.g. PL/pgSQL `RAISE EXCEPTION '...'` messages inside triggers or SQL workflow functions).
 */
export function extractPgErrorText(error: unknown): string {
  const parts: string[] = [];

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.message) {
      parts.push(error.message);
    }
    if (error.meta) {
      try {
        parts.push(JSON.stringify(error.meta));
      } catch {
        // ignore serialization error
      }
    }
  } else if (error instanceof Error) {
    parts.push(error.message);
    const cause = (error as Error & { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message) {
      parts.push(cause.message);
    }
  } else if (typeof error === 'string') {
    parts.push(error);
  }

  return parts.join(' ');
}
