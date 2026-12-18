-- VocabStudy v1.6 integrity smoke test.
-- RUN ON A DISPOSABLE TEST DATABASE only, after initial migration.
-- All fixtures are rolled back. Failure raises an exception.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $test$
DECLARE
  user_a uuid := gen_random_uuid();
  user_b uuid := gen_random_uuid();
  private_entry uuid := gen_random_uuid();
  private_sense uuid := gen_random_uuid();
  original_deck uuid := gen_random_uuid();
  other_deck uuid := gen_random_uuid();
  destination_deck uuid := gen_random_uuid();
  original_item uuid := gen_random_uuid();
  public_deck uuid;
  republished_deck uuid;
  republished_sense uuid;
  admin_a uuid := gen_random_uuid();
  admin_b uuid := gen_random_uuid();
  official_deck uuid := gen_random_uuid();
  global_entry uuid := gen_random_uuid();
  global_sense uuid := gen_random_uuid();
  admin_owned_entry uuid := gen_random_uuid();
  admin_owned_sense uuid := gen_random_uuid();
  xp_first integer;
  xp_second integer;
  was_first boolean;
  was_second boolean;
  published_sense uuid;
  public_item_id uuid;
  local_sense uuid;
  item_a uuid;
  item_b uuid;
  session_a uuid := gen_random_uuid();
  session_item_a uuid := gen_random_uuid();
  answer_a uuid := gen_random_uuid();
  was_blocked boolean;
BEGIN
  INSERT INTO users (id, email, display_name, status, updated_at) VALUES
    (user_a, 'test-' || user_a::text || '@example.com', 'Test A', 'ACTIVE', now()),
    (user_b, 'test-' || user_b::text || '@example.com', 'Test B', 'ACTIVE', now());

  INSERT INTO vocabulary_entries (
    id, owner_user_id, term, normalized_term, language, visibility, updated_at
  ) VALUES (private_entry, user_a, 'harbor', 'harbor', 'en', 'PRIVATE', now());
  INSERT INTO vocabulary_senses (
    id, entry_id, sense_order, meaning_vi, updated_at
  ) VALUES (private_sense, private_entry, 1, 'bến cảng', now());
  INSERT INTO sense_examples (id, sense_id, position, sentence_en)
    VALUES (gen_random_uuid(), private_sense, 1, 'The ship entered the harbor.');

  INSERT INTO decks (id, owner_user_id, title, visibility, kind, updated_at) VALUES
    (original_deck, user_a, 'Deck to publish', 'PRIVATE', 'USER', now()),
    (other_deck, user_a, 'Other Deck', 'PRIVATE', 'USER', now()),
    (destination_deck, user_b, 'Destination', 'PRIVATE', 'USER', now());
  INSERT INTO deck_items (id, deck_id, sense_id, position)
    VALUES (original_item, original_deck, private_sense, 1);

  -- Fix A: A publication creates a separate PUBLIC deck, preserving the
  -- original deck's sense IDs and the owner's existing learning progress.
  INSERT INTO user_word_progress (user_id, sense_id, updated_at)
    VALUES (user_a, private_sense, now());
  SELECT vocabstudy_publish_deck_copy(original_deck, user_a) INTO public_deck;
  IF public_deck = original_deck OR public_deck IS NULL THEN
    RAISE EXCEPTION 'FIX A failed: expected a separate public deck';
  END IF;
  IF (SELECT visibility FROM decks WHERE id = original_deck) <> 'PRIVATE' OR
     (SELECT sense_id FROM deck_items WHERE id = original_item) <> private_sense OR
     NOT EXISTS (SELECT 1 FROM user_word_progress
                   WHERE user_id = user_a AND sense_id = private_sense) THEN
    RAISE EXCEPTION 'FIX A failed: original deck or progress was changed';
  END IF;
  SELECT di.id, di.sense_id INTO public_item_id, published_sense
    FROM deck_items di WHERE di.deck_id = public_deck;
  IF published_sense = private_sense OR NOT EXISTS (
    SELECT 1 FROM vocabulary_senses vs JOIN vocabulary_entries ve ON ve.id = vs.entry_id
    WHERE vs.id = published_sense AND vs.origin_sense_id = private_sense
      AND ve.owner_user_id = user_a AND ve.visibility = 'PUBLIC'
  ) OR (SELECT visibility FROM decks WHERE id = public_deck) <> 'PUBLIC' THEN
    RAISE EXCEPTION 'FIX A failed: published content not a public copy';
  END IF;
  IF (SELECT vocabstudy_publish_deck_copy(original_deck, user_a)) <> public_deck THEN
    RAISE EXCEPTION 'FIX A failed: second publish did not return same public deck';
  END IF;
  RAISE NOTICE 'PASS A: source deck + user progress preserved; public copy created once';

  -- Fix D: edit PRIVATE meaning and examples, then publish a new revision.
  -- The previous published snapshot stays unchanged; originSenseId alone
  -- must NOT cause a stale sense to be reused.
  UPDATE vocabulary_senses
    SET meaning_vi = 'cảng biển (đã chỉnh)', content_version = content_version + 1,
        updated_at = now()
    WHERE id = private_sense;
  UPDATE sense_examples
    SET sentence_en = 'The harbor has a new example.'
    WHERE sense_id = private_sense;
  SELECT vocabstudy_republish_deck_copy(original_deck, user_a, 'review-revision-001')
    INTO republished_deck;
  IF republished_deck = public_deck OR republished_deck IS NULL THEN
    RAISE EXCEPTION 'FIX D failed: republish did not create a new public deck';
  END IF;
  SELECT di.sense_id INTO republished_sense
    FROM deck_items di WHERE di.deck_id = republished_deck;
  IF republished_sense = published_sense
     OR (SELECT meaning_vi FROM vocabulary_senses WHERE id = republished_sense)
        <> 'cảng biển (đã chỉnh)'
     OR (SELECT meaning_vi FROM vocabulary_senses WHERE id = published_sense)
        <> 'bến cảng'
     OR NOT EXISTS (SELECT 1 FROM sense_examples
                    WHERE sense_id = republished_sense
                      AND sentence_en = 'The harbor has a new example.')
     OR NOT EXISTS (SELECT 1 FROM sense_examples
                    WHERE sense_id = published_sense
                      AND sentence_en = 'The ship entered the harbor.')
     OR NOT EXISTS (SELECT 1 FROM user_word_progress
                    WHERE user_id = user_a AND sense_id = private_sense) THEN
    RAISE EXCEPTION 'FIX D failed: stale cloned content or original progress mutated';
  END IF;
  IF (SELECT vocabstudy_republish_deck_copy(original_deck, user_a, 'review-revision-001'))
        <> republished_deck THEN
    RAISE EXCEPTION 'FIX D failed: identical retry key created another revision';
  END IF;
  IF (SELECT visibility FROM decks WHERE id = public_deck) <> 'PRIVATE'
     OR (SELECT archived_at FROM decks WHERE id = public_deck) IS NULL
     OR (SELECT visibility FROM decks WHERE id = republished_deck) <> 'PUBLIC' THEN
    RAISE EXCEPTION 'FIX D failed: old snapshot not archived / new not public';
  END IF;
  RAISE NOTICE 'PASS D: revised meaning/examples published without reusing stale sense';


  -- Fix 5: Another owner cannot link to user A's public sense directly.
  was_blocked := false;
  BEGIN
    INSERT INTO deck_items (id, deck_id, sense_id, position)
      VALUES (gen_random_uuid(), destination_deck, published_sense, 1);
  EXCEPTION WHEN others THEN
    was_blocked := true;
  END;
  IF NOT was_blocked THEN
    RAISE EXCEPTION 'FIX5 failed: cross-owner direct link unexpectedly permitted';
  END IF;

  SELECT vocabstudy_add_sense_to_user_deck(destination_deck, published_sense, user_b, 1)
    INTO item_a;
  SELECT vocabstudy_add_sense_to_user_deck(destination_deck, published_sense, user_b, 2)
    INTO item_b;
  IF item_a <> item_b THEN
    RAISE EXCEPTION 'FIX5 failed: same public sense was imported twice into same deck';
  END IF;
  SELECT sense_id INTO local_sense FROM deck_items WHERE id = item_a;
  IF local_sense = published_sense OR NOT EXISTS (
    SELECT 1 FROM vocabulary_senses vs JOIN vocabulary_entries ve ON ve.id = vs.entry_id
    WHERE vs.id = local_sense AND ve.owner_user_id = user_b
      AND ve.visibility = 'PRIVATE' AND vs.origin_sense_id = published_sense
  ) THEN
    RAISE EXCEPTION 'FIX5 failed: imported sense is not an owned private snapshot';
  END IF;
  UPDATE vocabulary_senses SET meaning_vi = 'nghĩa đã chỉnh ở nguồn', updated_at = now()
    WHERE id = published_sense;
  IF (SELECT meaning_vi FROM vocabulary_senses WHERE id = local_sense) <> 'bến cảng' THEN
    RAISE EXCEPTION 'FIX5 failed: source modification affected target snapshot';
  END IF;
  RAISE NOTICE 'PASS fix 5: private owned import, idempotency, copy independence';

  -- Fix 2: An archived sense cannot be moved, but may be reordered historically.
  UPDATE vocabulary_senses SET archived_at = now(), updated_at = now()
    WHERE id = published_sense;
  was_blocked := false;
  BEGIN
    UPDATE deck_items SET deck_id = other_deck WHERE id = public_item_id;
  EXCEPTION WHEN others THEN
    was_blocked := true;
  END;
  IF NOT was_blocked THEN
    RAISE EXCEPTION 'FIX2 failed: archived sense moved to another deck';
  END IF;
  UPDATE deck_items SET position = 42 WHERE id = public_item_id;
  IF (SELECT position FROM deck_items WHERE id = public_item_id) <> 42 THEN
    RAISE EXCEPTION 'FIX2 failed: simple historical reorder was rejected';
  END IF;
  RAISE NOTICE 'PASS fix 2: moving archived item rejected, reordering allowed';

  -- Fixes 3 and 4: immutable study identities, ratings after review and completion.
  INSERT INTO study_sessions (
    id, user_id, source, mode, deck_title_snapshot, start_request_key,
    item_count, status, updated_at
  ) VALUES (
    session_a, user_a, 'DECK', 'FLASHCARD', 'Deck to publish',
    'smoke-' || session_a::text, 1, 'IN_PROGRESS', now()
  );
  INSERT INTO study_session_items (
    id, session_id, sense_id, position, prompt_snapshot, answer_spec
  ) VALUES (session_item_a, session_a, private_sense, 1, '{}'::jsonb, '{}'::jsonb);
  INSERT INTO study_answers (
    id, session_item_id, recall_rating
  ) VALUES (answer_a, session_item_a, 'GOOD');
  INSERT INTO review_logs (
    id, user_id, sense_id, study_answer_id, rating, before_state, after_state
  ) VALUES (
    gen_random_uuid(), user_a, private_sense, answer_a,
    'GOOD', '{}'::jsonb, '{}'::jsonb
  );

  was_blocked := false;
  BEGIN
    UPDATE study_answers SET recall_rating = 'HARD' WHERE id = answer_a;
  EXCEPTION WHEN others THEN was_blocked := true;
  END;
  IF NOT was_blocked THEN RAISE EXCEPTION 'FIX3 failed: rating changed after review'; END IF;

  was_blocked := false;
  BEGIN
    UPDATE study_session_items SET sense_id = published_sense WHERE id = session_item_a;
  EXCEPTION WHEN others THEN was_blocked := true;
  END;
  IF NOT was_blocked THEN RAISE EXCEPTION 'FIX3 failed: answered item sense changed'; END IF;

  was_blocked := false;
  BEGIN
    UPDATE study_sessions SET user_id = user_b WHERE id = session_a;
  EXCEPTION WHEN others THEN was_blocked := true;
  END;
  IF NOT was_blocked THEN RAISE EXCEPTION 'FIX3 failed: session owner changed'; END IF;
  RAISE NOTICE 'PASS fix 3: history relationships immutable';

  UPDATE study_sessions SET status = 'COMPLETED', completed_at = now(),
    correct_count = 1 WHERE id = session_a;
  was_blocked := false;
  BEGIN
    UPDATE study_sessions SET status = 'ABANDONED', completed_at = NULL
      WHERE id = session_a;
  EXCEPTION WHEN others THEN was_blocked := true;
  END;
  IF NOT was_blocked THEN RAISE EXCEPTION 'FIX4 failed: completed session reopened'; END IF;
  was_blocked := false;
  BEGIN
    UPDATE study_sessions SET correct_count = 0 WHERE id = session_a;
  EXCEPTION WHEN others THEN was_blocked := true;
  END;
  IF NOT was_blocked THEN RAISE EXCEPTION 'FIX4 failed: completed metrics changed'; END IF;
  RAISE NOTICE 'PASS fix 4: completion and metrics immutable';

  -- Fix B: Calling 'complete' twice must not increment XP/streak/sessions.
  -- This fixture is already COMPLETED, so completion must return old result.
  SELECT was_newly_completed, xp_granted INTO was_second, xp_second
    FROM vocabstudy_complete_study_session(session_a, user_a, 250, 20);
  IF was_second OR xp_second <> 0 THEN
    RAISE EXCEPTION 'FIX B failed: already-completed session was awarded again';
  END IF;

  -- Create a genuinely in-progress session to exercise successful completion.
  DECLARE
    fresh_session uuid := gen_random_uuid();
    fresh_item uuid := gen_random_uuid();
    fresh_day date;
  BEGIN
    INSERT INTO study_sessions(id, user_id, source, mode, deck_title_snapshot,
      start_request_key, item_count, status, updated_at)
    VALUES(fresh_session, user_a, 'DECK', 'FLASHCARD', 'Deck to publish',
      'fresh-' || fresh_session::text, 1, 'IN_PROGRESS', now());
    INSERT INTO study_session_items(id, session_id, sense_id, position,
      prompt_snapshot, answer_spec)
    VALUES(fresh_item, fresh_session, private_sense, 1, '{}'::jsonb, '{}'::jsonb);
    INSERT INTO study_answers(id, session_item_id, recall_rating)
    VALUES(gen_random_uuid(), fresh_item, 'GOOD');
    SELECT was_newly_completed, xp_granted INTO was_first, xp_first
      FROM vocabstudy_complete_study_session(fresh_session, user_a, 250, 20);
    SELECT was_newly_completed, xp_granted INTO was_second, xp_second
      FROM vocabstudy_complete_study_session(fresh_session, user_a, 999, 80);
    SELECT (completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date INTO fresh_day
      FROM study_sessions WHERE id = fresh_session;
    IF NOT was_first OR was_second OR xp_first <> 20 OR xp_second <> 20 THEN
      RAISE EXCEPTION 'FIX B failed: completion not idempotent';
    END IF;
    IF (SELECT xp_total FROM user_stats WHERE user_id = user_a) <> 20 OR
       (SELECT completed_sessions FROM user_stats WHERE user_id = user_a) <> 1 OR
       (SELECT count(*) FROM xp_events WHERE study_session_id = fresh_session) <> 1 OR
       (SELECT qualifying_sessions FROM user_daily_activity
           WHERE user_id = user_a AND activity_date = fresh_day) <> 1 THEN
      RAISE EXCEPTION 'FIX B failed: counters or XP events duplicated';
    END IF;
  END;
  RAISE NOTICE 'PASS B: repeated completion grants XP/streak only once';

  -- Fix C: Ownership of OFFICIAL decks is immutable except via an audited
  -- admin operation; the new owner must be an ACTIVE administrator.
  INSERT INTO users(id,email,display_name,role,status,updated_at) VALUES
    (admin_a, 'admin-'||admin_a::text||'@example.com', 'Admin A', 'ADMIN', 'ACTIVE', now()),
    (admin_b, 'admin-'||admin_b::text||'@example.com', 'Admin B', 'ADMIN', 'ACTIVE', now());
  INSERT INTO decks(id, owner_user_id, title, kind, visibility, published_at, updated_at)
    VALUES(official_deck, admin_a, 'Official deck', 'OFFICIAL', 'PUBLIC', now(), now());
  was_blocked := false;
  BEGIN
    UPDATE decks SET owner_user_id = admin_b WHERE id = official_deck;
  EXCEPTION WHEN others THEN was_blocked := true;
  END;
  IF NOT was_blocked THEN
    RAISE EXCEPTION 'FIX C failed: direct owner update bypassed guard';
  END IF;
  -- Fix E: OFFICIAL decks must contain GLOBAL content only; this is what
  -- makes transferring and anonymizing the former admin safe.
  INSERT INTO vocabulary_entries
    (id, term, normalized_term, language, visibility, updated_at)
    VALUES(global_entry, 'policy', 'policy', 'en', 'GLOBAL', now());
  INSERT INTO vocabulary_senses (id, entry_id, sense_order, meaning_vi, updated_at)
    VALUES(global_sense, global_entry, 1, 'chính sách', now());
  INSERT INTO deck_items(id, deck_id, sense_id, position)
    VALUES(gen_random_uuid(), official_deck, global_sense, 1);

  INSERT INTO vocabulary_entries
    (id, owner_user_id, term, normalized_term, language, visibility, updated_at)
    VALUES(admin_owned_entry, admin_a, 'agenda', 'agenda', 'en', 'PUBLIC', now());
  INSERT INTO vocabulary_senses (id, entry_id, sense_order, meaning_vi, updated_at)
    VALUES(admin_owned_sense, admin_owned_entry, 1, 'chương trình nghị sự', now());
  was_blocked := false;
  BEGIN
    INSERT INTO deck_items(id, deck_id, sense_id, position)
      VALUES(gen_random_uuid(), official_deck, admin_owned_sense, 2);
  EXCEPTION WHEN others THEN was_blocked := true;
  END;
  IF NOT was_blocked THEN
    RAISE EXCEPTION 'FIX E failed: OFFICIAL deck accepted admin-owned vocabulary';
  END IF;

  PERFORM vocabstudy_transfer_official_deck(official_deck, admin_a, admin_b);
  IF (SELECT owner_user_id FROM decks WHERE id=official_deck) <> admin_b OR
     NOT EXISTS (SELECT 1 FROM admin_audit_logs WHERE target_id=official_deck
                 AND action='TRANSFER_OFFICIAL_DECK' AND actor_admin_id=admin_a) THEN
    RAISE EXCEPTION 'FIX C failed: authorized transfer or audit log missing';
  END IF;
  PERFORM vocabstudy_anonymize_user(admin_a);
  IF (SELECT status FROM users WHERE id = admin_a) <> 'DELETED'
     OR (SELECT owner_user_id FROM decks WHERE id = official_deck) <> admin_b
     OR NOT EXISTS (
        SELECT 1 FROM deck_items di
        JOIN vocabulary_senses vs ON vs.id = di.sense_id
        JOIN vocabulary_entries ve ON ve.id = vs.entry_id
        WHERE di.deck_id = official_deck AND vs.id = global_sense
          AND ve.visibility = 'GLOBAL' AND ve.archived_at IS NULL
     ) THEN
    RAISE EXCEPTION 'FIX E failed: admin anonymization broke transferred deck';
  END IF;
  RAISE NOTICE 'PASS E: OFFICIAL deck GLOBAL content survives old-admin anonymization';
  RAISE NOTICE 'PASS C: OFFICIAL ownership changed by audited admin operation';
END;
$test$;
ROLLBACK;
-- No permanent fixture changes were made.

