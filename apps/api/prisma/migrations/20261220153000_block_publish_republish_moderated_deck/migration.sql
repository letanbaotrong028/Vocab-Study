-- Block publish and republish when ANY publication snapshot (active or archived)
-- of a source deck has been moderated (HIDDEN or REMOVED). Only an admin can
-- lift moderation by restoring moderation_status = 'ACTIVE'.

CREATE OR REPLACE FUNCTION vocabstudy_publish_deck_copy(
  p_source_deck_id uuid,
  p_actor_user_id uuid
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_source decks%ROWTYPE;
  v_public_deck_id uuid;
  v_item record;
  v_public_sense uuid;
BEGIN
  SELECT * INTO v_source FROM decks WHERE id = p_source_deck_id FOR UPDATE;
  IF NOT FOUND OR v_source.owner_user_id <> p_actor_user_id OR
     v_source.kind <> 'USER' OR v_source.visibility <> 'PRIVATE' OR
     v_source.archived_at IS NOT NULL OR v_source.moderation_status <> 'ACTIVE' OR
     NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p_actor_user_id AND u.status = 'ACTIVE') THEN
    RAISE EXCEPTION 'Cannot publish a public copy of this deck';
  END IF;

  IF EXISTS (
    SELECT 1 FROM decks d
    WHERE d.original_deck_id = p_source_deck_id
      AND d.is_publication_snapshot = true
      AND d.moderation_status <> 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Deck publication has been moderated and cannot be published again';
  END IF;

  -- Prevent double-click and concurrent publication of the same source.
  SELECT id INTO v_public_deck_id FROM decks
    WHERE original_deck_id = p_source_deck_id
      AND is_publication_snapshot = true AND archived_at IS NULL
      AND visibility = 'PUBLIC'
    LIMIT 1;
  IF v_public_deck_id IS NOT NULL THEN
    RETURN v_public_deck_id;
  END IF;
  IF (SELECT COUNT(*) FROM deck_items WHERE deck_id = p_source_deck_id) > 2000 THEN
    RAISE EXCEPTION 'Deck exceeds the 2000-item publication limit';
  END IF;

  INSERT INTO decks (
    id, owner_user_id, original_deck_id, is_publication_snapshot,
    folder_id, kind, title, description, cover_url,
    visibility, moderation_status, published_at, updated_at
  ) VALUES (
    gen_random_uuid(), p_actor_user_id, p_source_deck_id, true,
    NULL, 'USER', v_source.title, v_source.description, v_source.cover_url,
    'PUBLIC', 'ACTIVE', now(), now()
  ) RETURNING id INTO v_public_deck_id;

  FOR v_item IN
    SELECT di.sense_id, di.position FROM deck_items di
      WHERE di.deck_id = p_source_deck_id
      ORDER BY di.position, di.id
  LOOP
    -- PRIVATE senses get an owned PUBLIC clone. GLOBAL references can be reused.
    -- Original private source sense IDs and all learning progress are untouched.
    v_public_sense := vocabstudy_copy_sense_for_owner(
      v_item.sense_id, p_actor_user_id, 'PUBLIC'::"VocabularyVisibility", true);
    -- If source contains both private and pre-existing public versions, dedupe.
    IF NOT EXISTS (SELECT 1 FROM deck_items
                   WHERE deck_id = v_public_deck_id AND sense_id = v_public_sense) THEN
      INSERT INTO deck_items(id, deck_id, sense_id, position)
        VALUES (gen_random_uuid(), v_public_deck_id, v_public_sense, v_item.position);
    END IF;
  END LOOP;

  RETURN v_public_deck_id;
END; $$;

CREATE OR REPLACE FUNCTION vocabstudy_republish_deck_copy(
  p_source_deck_id uuid,
  p_actor_user_id uuid,
  p_request_key text
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_source decks%ROWTYPE;
  v_result uuid;
  v_wall_time timestamptz;
BEGIN
  IF p_request_key IS NULL OR length(btrim(p_request_key)) = 0
     OR length(p_request_key) > 100 THEN
    RAISE EXCEPTION 'Republish requires an Idempotency-Key up to 100 characters';
  END IF;
  SELECT * INTO v_source FROM decks WHERE id = p_source_deck_id FOR UPDATE;
  IF NOT FOUND OR v_source.owner_user_id <> p_actor_user_id
     OR v_source.kind <> 'USER' OR v_source.visibility <> 'PRIVATE'
     OR v_source.archived_at IS NOT NULL OR v_source.moderation_status <> 'ACTIVE'
     OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p_actor_user_id
                       AND u.status = 'ACTIVE') THEN
    RAISE EXCEPTION 'Cannot republish this deck';
  END IF;

  IF EXISTS (
    SELECT 1 FROM decks d
    WHERE d.original_deck_id = p_source_deck_id
      AND d.is_publication_snapshot = true
      AND d.moderation_status <> 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Deck publication has been moderated and cannot be published again';
  END IF;

  SELECT id INTO v_result FROM decks
    WHERE original_deck_id = p_source_deck_id
      AND is_publication_snapshot = true
      AND publication_request_key = p_request_key
    LIMIT 1;
  IF v_result IS NOT NULL THEN RETURN v_result; END IF;

  -- Archive the former publication but preserve its content for history.
  -- This and new publication are one transaction: any failure rolls back both.
  v_wall_time := clock_timestamp();
  UPDATE decks SET visibility = 'PRIVATE', archived_at = v_wall_time,
      updated_at = v_wall_time
    WHERE original_deck_id = p_source_deck_id
      AND is_publication_snapshot = true
      AND archived_at IS NULL;

  v_result := vocabstudy_publish_deck_copy(p_source_deck_id, p_actor_user_id);
  UPDATE decks SET publication_request_key = p_request_key WHERE id = v_result;
  RETURN v_result;
END; $$;

REVOKE ALL ON FUNCTION vocabstudy_publish_deck_copy(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_republish_deck_copy(uuid,uuid,text) FROM PUBLIC;

