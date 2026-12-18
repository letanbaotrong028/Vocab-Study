# VocabStudy - Service Rules v1.6 (NestJS)

This version extends v1.5. It is a business contract for the backend, NOT executable code.
The three v1.6 changes are: content-aware republishing, GLOBAL-only OFFICIAL
content, and lock-time-consistent completion of multiple study sessions.

## A. Publish and republish (source PRIVATE deck unchanged)

- For the first publication call `SELECT vocabstudy_publish_deck_copy(sourceDeckId, actorUserId)`.
  It is idempotent while one publication snapshot is active.
- After editing any source sense or example, **republish explicitly**, using
  `SELECT vocabstudy_republish_deck_copy(sourceDeckId, actorUserId, requestKey)`.
  The UI should label the action **"Xuất bản phiên bản mới"**, distinct from
  the initial **"Xuất bản bản sao"**. Generate one UUID-like `requestKey`
  per user intention and reuse that key for network retries/double-clicks.
  Derive `actorUserId` from the authenticated session, NEVER from user input.
- Republish locks the source deck. It archives the previous PUBLIC snapshot,
  creates a new PUBLIC deck, and tags the new one with `publicationRequestKey`.
  Repeating the same request key returns the previously published deck ID.
  A different key deliberately produces a new release.
- `vocabstudy_copy_sense_for_owner` only reuses existing copied senses when
  meaning, part of speech, definition, synonym/antonym arrays, content version
  **and ordered examples** all match. For a changed source, a new sense row
  is inserted, retaining `originSenseId` lineage. The old sense is preserved
  for historical references; its contents are not overwritten.
- The PRIVATE source deck and its `senseId` values do not change. It keeps
  the original owner's SRS, saved words, and study history. A new PUBLIC copy
  has its own sense IDs and does not inherit SRS progress automatically.
- Users bookmarking a prior publication may no longer be able to open it
  publicly after republish. UI must show "bản đã ngừng xuất bản" and offer
  the current version. Public browse queries must exclude archived snapshots.
- For now, `term/IPA/audioUrl` are ENTRY-level metadata that can be shared
  across publication revisions; **the v1.6 immutability guarantee covers
  sense content and examples, not revisions of those entry-level fields**.
  If immutable pronunciations/term spellings are required, first introduce
  publication-scoped entry snapshots in a later schema migration.
- The private source editor must serialize source-content mutations with
  publishing via the same deck-row lock; otherwise an example INSERT could
  race with publishing and yield a mixed snapshot. In particular, before
  editing senses or examples referenced by a private deck, lock the relevant
  deck row (`SELECT ... FOR UPDATE`) inside the same transaction.
- Only users with appropriate content rights may publish. Archive never
  means hard-delete content referenced in learning history.

## B. OFFICIAL decks and administrator transfer

**Database invariant:** An `OFFICIAL` deck may only contain vocabulary senses
whose entry `visibility = GLOBAL` and `ownerUserId IS NULL`.

- Add/remove `DeckItem` is checked by the DB trigger. Converting a populated
  USER deck to OFFICIAL is also checked. A deck with admin-owned PUBLIC/PRIVATE
  words must first be curated into distinct, properly approved GLOBAL entries.
- A GLOBAL entry is system-owned, not tied to the author/admin account;
  approving it for GLOBAL circulation is a privileged moderation action.
- Transfer still calls `vocabstudy_transfer_official_deck(deckId, actorAdminId,
  newAdminId)` from an admin-authorized API. Both admins must be ACTIVE.
  Transfer checks legacy content for non-GLOBAL references before proceeding.
  Direct update of `decks.owner_user_id` remains prohibited.
- Audit logs must retain the old and new owner IDs. After transfer, the old
  admin may be anonymized without removing OFFICIAL vocabulary content.
- A pre-existing DB from v1.5 with non-GLOBAL official deck items needs a
  deliberate migration of those items to approved GLOBAL entries before
  enabling v1.6 triggers or performing transfers.

## C. Completing study sessions, XP and streak

- Call only `vocabstudy_complete_study_session(sessionId, actorUserId,
  elapsedMs, serverCalculatedXp)`. Do not award XP a second time in NestJS.
  Validate signed-in actor and calculate XP from stored answers on backend.
- The SQL function locks `study_sessions` row **then** the user's `user_stats`
  row. After acquiring the per-user lock, it captures exactly one
  `clock_timestamp()` into `v_effective_at`. This same time defines:
  `StudySession.completedAt`, `XpEvent.occurredAt`, the fixed
  Asia/Ho_Chi_Minh XP/day, `UserDailyActivity.activityDate`, first/last
  qualification timestamps, and the streak date.
- **Never use `now()`/`transaction_timestamp()` to decide the day's activity
  after waiting for a row lock.** `now()` points to transaction BEGIN.
- On conflict, `firstQualifiedAt=LEAST(old,new)`,
  `lastQualifiedAt=GREATEST(old,new)`, even with concurrent requests.
- Replaying completion for the same session returns previously saved result;
  two DIFFERENT sessions for the same user serialize XP/day and streak
  through `user_stats FOR UPDATE`. Cap: 200 `STUDY_SESSION` XP per fixed
  Vietnam-local calendar day. `xp_events` remains append-only.
- Other code that writes `user_stats` or daily activity MUST follow the same
  transaction lock order and timestamp semantics. There must be an actual
  `user_stats` row before acquiring the lock; completion creates it if absent.

## D. Other unchanged v1.5 rules

- Authentication: HMAC for OTP, expirations and attempt limits, Google OAuth,
  user ownership checks in every API.
- SRS: user+meaning key, review log append-only and immutable study links;
  optimistic row-version updates and idempotent answers.
- Vocabulary: no hard-deletion if referenced; archive instead. Foreign PUBLIC
  words are deep copied when imported into personal decks; GLOBAL may be shared.
- Public decks: only ACTIVE content from authorized owners; moderation and
  privacy filters in browsing/search/bookmark endpoints.
- Leaderboard: users must be ACTIVE and `leaderboardVisible = true`;
  ranking week/month time zone Asia/Ho_Chi_Minh.
- No Shop, Coin or payments.

## E. Verification gates

On a disposable PostgreSQL test database, after generating a fresh Prisma
migration and appending `manual_constraints.sql`, run:

1. `npx prisma validate`; generate and apply migration; `prisma migrate status`.
2. `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/tests/integrity_smoke.sql`.
3. `VOCABSTUDY_ALLOW_CONCURRENCY_TEST=yes node prisma/tests/completion_concurrency.mjs`
   against a disposable test DB.
4. Verify the first private publication, revise source meaning AND example,
   republish with a new key, verify the new published sense reflects edits,
   old sense remains unchanged and original SRS is unaffected. Retry with
   same key and verify same deck ID.
5. Verify an OFFICIAL deck containing a GLOBAL sense transfers to a second
   admin and survives old-admin anonymization; inserting an admin-owned
   PUBLIC sense into OFFICIAL must fail.
6. Verify same-session duplicate completion; distinct-session completion
   under cap; lock wait does not backdate completion timestamp; daily first
   and last qualification timestamps remain ordered.
7. Review generated migration diff for extra destructive actions, then test
   API endpoints in NestJS. Never claim these tests passed if they were not run.

