# VocabStudy Database v1.6 - 3 additional fixes

Target stack: **PostgreSQL, Prisma 7, NestJS**. The core model count remains
**28**. No Coin/Shop.

## Changes since v1.5

1. **Publishing after editing a word:** New `vocabstudy_republish_deck_copy`
   SQL function archives the old published deck and creates a new version,
   with request-key idempotence (`Deck.publicationRequestKey`). Cloned senses
   are reused **only if actual meaning and ordered examples match**; new
   content creates a new `VocabularySense` with unchanged `originSenseId`.
   Consequently the former partial unique index on `(entry_id,
   origin_sense_id)` is removed; Prisma's normal nonunique index is retained.
2. **Safe transfer of OFFICIAL decks:** only `GLOBAL` vocabulary can be linked
   to an OFFICIAL deck. Triggers enforce this on adding items and changing a
   deck's kind. Transfer validates old content; changing admin owner will not
   archive GLOBAL words when the previous admin is anonymized.
3. **Two sessions completing close together:** after locking the per-user
   `user_stats` row, capture `clock_timestamp()` once and use it for
   completion, XP, streak day and first/last daily activity timestamps.
   `GREATEST/LEAST` prevent backward-moving daily activity times.

## Files

- `apps/api/prisma/schema.prisma` - 28 Prisma models, `publicationRequestKey` added to Deck.
- `apps/api/prisma/manual_constraints.sql` - custom indexes, CHECK constraints, triggers and
  SQL workflow functions. **Not automatically applied by Prisma.**
- `docs/architecture/SERVICE_RULES.md` - mandatory NestJS behavior and limitations.
- `apps/api/prisma/tests/integrity_smoke.sql` - rollback-on-success SQL tests of publication,
  revisions, GLOBAL-only OFFICIAL content, and old-admin anonymization.
- `apps/api/prisma/tests/completion_concurrency.mjs` - Node.js/pg two-connection tests for
  duplicate completions, concurrent different sessions, and a lock wait.

## Fresh / disposable PostgreSQL only (first-time setup)

1. Configure `DATABASE_URL` in `apps/api/.env` (loaded by `apps/api/prisma.config.ts`). Never commit real credentials.
2. Run `npm run db:validate` and `npm run db:generate`.
3. Run `npx prisma migrate dev --create-only --name init` inside `apps/api`.
4. **Append all of `apps/api/prisma/manual_constraints.sql` to the generated `migration.sql`
   BEFORE applying the migration.** The Prisma-generated DDL goes first.
5. Run `npx prisma migrate dev` and `npx prisma migrate status`.
6. Run `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/tests/integrity_smoke.sql`.
7. Run `VOCABSTUDY_ALLOW_CONCURRENCY_TEST=yes node prisma/tests/completion_concurrency.mjs`
   against a **throwaway** database, never production.
8. Re-run migration status and inspect diff/drift before declaring it ready.

