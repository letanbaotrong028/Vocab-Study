import type { Prisma } from '../../../generated/prisma/client';

export const ACTIVE_PUBLIC_DECK_WHERE: Prisma.DeckWhereInput = {
  visibility: 'PUBLIC',
  moderationStatus: 'ACTIVE',
  archivedAt: null,
  owner: { status: 'ACTIVE' },
};

/**
 * Shared visibility filter for SRS progress queries (`GET /srs/due`, `GET /srs/summary`,
 * and `GET /users/me/dashboard` `dueCountToday`).
 *
 * Rules:
 * - Excludes archived senses/entries.
 * - Never exposes another user's `PRIVATE` vocabulary.
 * - Excludes `PUBLIC` senses whose author is not `ACTIVE` (`SUSPENDED` / `DELETED`).
 * - Excludes `PUBLIC` senses belonging to any moderated (`HIDDEN` / `REMOVED`) deck
 *   unless another active public publication still references the same sense.
 * - Preserves normal deprecated/republished `ACTIVE` public snapshot senses so learners
 *   do not lose their SRS review schedule when an author publishes a newer version.
 */
export function buildReadableProgressSenseWhere(userId: string): Prisma.VocabularySenseWhereInput {
  return {
    archivedAt: null,
    entry: { archivedAt: null },
    NOT: [
      { entry: { visibility: 'PRIVATE', ownerUserId: { not: userId } } },
      { entry: { visibility: 'PUBLIC', owner: { status: { not: 'ACTIVE' } } } },
      {
        entry: { visibility: 'PUBLIC' },
        deckItems: { some: { deck: { moderationStatus: { in: ['HIDDEN', 'REMOVED'] } } } },
        NOT: { deckItems: { some: { deck: ACTIVE_PUBLIC_DECK_WHERE } } },
      },
    ],
  };
}
