-- 1. Helper checking whether a deck, any ancestor in its clone/publication lineage,
--    or any publication snapshot of a same-owner ancestor has been moderated (HIDDEN/REMOVED).
--    Prevents bypassing moderation via Clone -> Publish (whether cloned before or after moderation)
--    while avoiding false blocks on unrelated users who cloned an earlier clean version.
CREATE OR REPLACE FUNCTION vocabstudy_deck_lineage_is_moderated(
  p_deck_id uuid,
  p_actor_user_id uuid
) RETURNS boolean LANGUAGE sql STABLE AS $$
  WITH RECURSIVE lineage AS (
    SELECT d.id, d.original_deck_id, d.owner_user_id, d.moderation_status,
           1 AS depth, ARRAY[d.id] AS visited
    FROM decks d
    WHERE d.id = p_deck_id
    UNION ALL
    SELECT parent.id, parent.original_deck_id, parent.owner_user_id, parent.moderation_status,
           l.depth + 1, l.visited || parent.id
    FROM decks parent
    JOIN lineage l ON parent.id = l.original_deck_id
    WHERE NOT parent.id = ANY(l.visited) AND l.depth < 64
  )
  SELECT EXISTS (
    SELECT 1 FROM lineage l WHERE l.moderation_status <> 'ACTIVE'
  ) OR EXISTS (
    SELECT 1
    FROM lineage l
    JOIN decks snap ON snap.original_deck_id = l.id
    WHERE l.owner_user_id = p_actor_user_id
      AND snap.is_publication_snapshot = true
      AND snap.moderation_status <> 'ACTIVE'
  );
$$;

-- 2. Enforce snapshot immutability directly in vocabstudy_add_sense_to_user_deck():
--    only editable PRIVATE non-snapshot USER decks may receive items.
CREATE OR REPLACE FUNCTION vocabstudy_add_sense_to_user_deck(
  p_target_deck_id uuid,
  p_source_sense_id uuid,
  p_actor_user_id uuid,
  p_position integer
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_deck decks%ROWTYPE;
  v_target_sense uuid;
  v_deck_item_id uuid;
BEGIN
  IF p_position IS NULL OR p_position <= 0 THEN
    RAISE EXCEPTION 'Deck item position must be positive';
  END IF;
  SELECT * INTO v_deck FROM decks WHERE id = p_target_deck_id FOR UPDATE;
  IF NOT FOUND OR v_deck.owner_user_id <> p_actor_user_id OR
     v_deck.kind <> 'USER' OR v_deck.visibility <> 'PRIVATE' OR
     v_deck.is_publication_snapshot = true OR v_deck.archived_at IS NOT NULL OR
     v_deck.moderation_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Destination deck unavailable or actor is not its owner';
  END IF;

  v_target_sense := vocabstudy_copy_sense_for_owner(
    p_source_sense_id, p_actor_user_id, 'PRIVATE'::"VocabularyVisibility");

  SELECT id INTO v_deck_item_id FROM deck_items
    WHERE deck_id = p_target_deck_id AND sense_id = v_target_sense;
  IF v_deck_item_id IS NOT NULL THEN
    RETURN v_deck_item_id;
  END IF;

  INSERT INTO deck_items (id, deck_id, sense_id, position)
    VALUES (gen_random_uuid(), p_target_deck_id, v_target_sense, p_position)
    RETURNING id INTO v_deck_item_id;
  RETURN v_deck_item_id;
END; $$;

-- 3. Enforce lineage-wide moderation guard in publish and republish workflows.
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

  IF vocabstudy_deck_lineage_is_moderated(p_source_deck_id, p_actor_user_id) THEN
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
    v_public_sense := vocabstudy_copy_sense_for_owner(
      v_item.sense_id, p_actor_user_id, 'PUBLIC'::"VocabularyVisibility", true);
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

  IF vocabstudy_deck_lineage_is_moderated(p_source_deck_id, p_actor_user_id) THEN
    RAISE EXCEPTION 'Deck publication has been moderated and cannot be published again';
  END IF;

  SELECT id INTO v_result FROM decks
    WHERE original_deck_id = p_source_deck_id
      AND is_publication_snapshot = true
      AND publication_request_key = p_request_key
    LIMIT 1;
  IF v_result IS NOT NULL THEN RETURN v_result; END IF;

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

REVOKE ALL ON FUNCTION vocabstudy_deck_lineage_is_moderated(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_add_sense_to_user_deck(uuid,uuid,uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_publish_deck_copy(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_republish_deck_copy(uuid,uuid,text) FROM PUBLIC;

