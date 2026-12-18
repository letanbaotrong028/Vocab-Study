/**
 * v1.6 regression: duplicate completion, distinct-session concurrency,
 * stale transaction timestamp after waiting on user_stats row lock.
 * RUN ONLY against a disposable PostgreSQL test DB; fixtures persist.
 * Requires DATABASE_URL and explicit opt-in env variable.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a disposable test DB');
if (process.env.VOCABSTUDY_ALLOW_CONCURRENCY_TEST !== 'yes') {
  throw new Error('Set VOCABSTUDY_ALLOW_CONCURRENCY_TEST=yes (persistent fixtures)');
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 8 });
const userId = randomUUID();
const entryId = randomUUID();
const senseId = randomUUID();
const source = 'STUDY_SESSION';

async function makeSession() {
  const sessionId = randomUUID();
  const itemId = randomUUID();
  await pool.query(
    `INSERT INTO study_sessions
      (id, user_id, source, mode, deck_title_snapshot, start_request_key,
       item_count, status, updated_at)
      VALUES ($1, $2, 'DECK', 'FLASHCARD', 'Concurrency test', $3, 1,
              'IN_PROGRESS', clock_timestamp())`,
    [sessionId, userId, `concurrent-${sessionId}`],
  );
  await pool.query(
    `INSERT INTO study_session_items
      (id, session_id, sense_id, position, prompt_snapshot, answer_spec)
      VALUES ($1,$2,$3,1,'{}'::jsonb,'{}'::jsonb)`,
    [itemId, sessionId, senseId],
  );
  await pool.query(
    `INSERT INTO study_answers (id, session_item_id, recall_rating)
      VALUES ($1,$2,'GOOD')`,
    [randomUUID(), itemId],
  );
  return sessionId;
}

async function complete(id, xp) {
  const client = await pool.connect();
  try {
    const r = await client.query(
      `SELECT completed_session_id, was_newly_completed,
         xp_granted FROM vocabstudy_complete_study_session(
         $1::uuid,$2::uuid,$3::integer,$4::integer)`,
      [id, userId, 250, xp],
    );
    return r.rows[0];
  } finally {
    client.release();
  }
}

try {
  await pool.query(
    `INSERT INTO users (id,email,display_name,status,updated_at)
      VALUES ($1,$2,$3,'ACTIVE',clock_timestamp())`,
    [userId, `test-${userId}@example.com`, 'Concurrency user'],
  );
  await pool.query(
    `INSERT INTO vocabulary_entries
      (id, owner_user_id, term, normalized_term, language, visibility, updated_at)
      VALUES ($1,$2,'concurrency','concurrency','en','PRIVATE',clock_timestamp())`,
    [entryId, userId],
  );
  await pool.query(
    `INSERT INTO vocabulary_senses
      (id, entry_id, sense_order, meaning_vi, updated_at)
      VALUES ($1,$2,1,'kiểm thử',clock_timestamp())`,
    [senseId, entryId],
  );

  // 1. Double-click same session -> only one award.
  const first = await makeSession();
  const [a, b] = await Promise.all([complete(first, 20), complete(first, 20)]);
  assert.deepEqual([a.was_newly_completed, b.was_newly_completed].sort(), [false, true]);
  assert.equal(a.xp_granted, 20);
  assert.equal(b.xp_granted, 20);
  const firstCount = await pool.query(
    `SELECT count(*)::int AS n FROM xp_events WHERE study_session_id=$1`,
    [first],
  );
  assert.equal(firstCount.rows[0].n, 1);

  // 2. Different sessions: XP <= 200/day, counters grow twice, activity monotone.
  const second = await makeSession();
  const third = await makeSession();
  const results = await Promise.all([complete(second, 150), complete(third, 150)]);
  assert(results.every((r) => r.was_newly_completed === true));
  assert.equal(
    results.reduce((sum, r) => sum + r.xp_granted, 0),
    180,
  ); // 200 - first 20
  const counters = await pool.query(
    `SELECT xp_total, completed_sessions, current_streak, last_qualified_date
      FROM user_stats WHERE user_id=$1`,
    [userId],
  );
  assert.equal(counters.rows[0].xp_total, 200);
  assert.equal(counters.rows[0].completed_sessions, 3);
  const dates = await pool.query(
    `SELECT activity_date, qualifying_sessions, first_qualified_at, last_qualified_at
      FROM user_daily_activity WHERE user_id=$1`,
    [userId],
  );
  assert(dates.rows.every((r) => new Date(r.last_qualified_at) >= new Date(r.first_qualified_at)));
  assert.equal(
    dates.rows.reduce((sum, r) => sum + r.qualifying_sessions, 0),
    3,
  );
  const xpEvents = await pool.query(
    `SELECT count(*)::int AS n, sum(delta)::int AS total
      FROM xp_events WHERE user_id=$1 AND source=$2`,
    [userId, source],
  );
  assert.equal(xpEvents.rows[0].n, 3);
  assert.equal(xpEvents.rows[0].total, 200);

  // 3. Controlled row-lock delay: transaction starts earlier, effective time must
  // be captured AFTER it acquires user_stats lock (not transaction now()).
  const fourth = await makeSession();
  const holder = await pool.connect();
  const waiter = await pool.connect();
  let holderStarted = false;
  let waiterStarted = false;
  try {
    await holder.query('BEGIN');
    holderStarted = true;
    await holder.query('SELECT 1 FROM user_stats WHERE user_id=$1 FOR UPDATE', [userId]);
    await waiter.query('BEGIN');
    waiterStarted = true;
    const t0Result = await waiter.query('SELECT now() AS tx_started');
    const txStarted = new Date(t0Result.rows[0].tx_started).getTime();
    const waiting = waiter.query(
      `SELECT * FROM vocabstudy_complete_study_session(
        $1::uuid,$2::uuid,$3::integer,$4::integer)`,
      [fourth, userId, 250, 0],
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    await holder.query('COMMIT');
    holderStarted = false;
    const newCompletion = await waiting;
    assert.equal(newCompletion.rows[0].was_newly_completed, true);
    await waiter.query('COMMIT');
    waiterStarted = false;
    const r = await pool.query(`SELECT completed_at FROM study_sessions WHERE id=$1`, [fourth]);
    const completedAt = new Date(r.rows[0].completed_at).getTime();
    assert(
      completedAt >= txStarted + 100,
      'Completion timestamp was taken at transaction start, not after lock wait',
    );
  } finally {
    if (holderStarted) await holder.query('ROLLBACK');
    if (waiterStarted) await waiter.query('ROLLBACK');
    holder.release();
    waiter.release();
  }
  const finalActivity = await pool.query(
    `SELECT activity_date, first_qualified_at, last_qualified_at
      FROM user_daily_activity WHERE user_id=$1`,
    [userId],
  );
  assert(
    finalActivity.rows.every((r) => new Date(r.first_qualified_at) <= new Date(r.last_qualified_at)),
  );
  const finalStats = await pool.query(
    `SELECT completed_sessions FROM user_stats WHERE user_id=$1`,
    [userId],
  );
  assert.equal(finalStats.rows[0].completed_sessions, 4);

  // 4. Two concurrent first-time publish calls on the same PRIVATE deck before any
  // snapshot exists -> must serialize on source deck lock and return identical snapshot ID.
  const publishDeckId = randomUUID();
  await pool.query(
    `INSERT INTO decks (id, owner_user_id, title, visibility, kind, updated_at)
      VALUES ($1, $2, 'Concurrent Publish Deck', 'PRIVATE', 'USER', clock_timestamp())`,
    [publishDeckId, userId],
  );
  await pool.query(
    `INSERT INTO deck_items (id, deck_id, sense_id, position)
      VALUES ($1, $2, $3, 1)`,
    [randomUUID(), publishDeckId, senseId],
  );

  async function publishOnce() {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT vocabstudy_publish_deck_copy($1::uuid, $2::uuid) AS public_deck_id`,
        [publishDeckId, userId],
      );
      return res.rows[0].public_deck_id;
    } finally {
      client.release();
    }
  }

  const [pubA, pubB] = await Promise.all([publishOnce(), publishOnce()]);
  assert.ok(pubA && pubB, 'Both concurrent publish calls must return a snapshot ID');
  assert.equal(pubA, pubB, 'Concurrent first-time publish calls must return the same snapshot ID');
  assert.notEqual(pubA, publishDeckId, 'Published deck must be separate from PRIVATE source deck');

  const snapshotCount = await pool.query(
    `SELECT count(*)::int AS n FROM decks
      WHERE original_deck_id = $1 AND is_publication_snapshot = true AND archived_at IS NULL`,
    [publishDeckId],
  );
  assert.equal(snapshotCount.rows[0].n, 1, 'Exactly one active public snapshot must exist');

  console.log(
    'PASS v1.6: duplicate completion, different sessions, cap, monotone timestamps, lock wait, concurrent first-time publish',
  );
} finally {
  await pool.end();
}

