-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "Theme" AS ENUM ('LIGHT', 'CREAM', 'NAVY', 'DARK');

-- CreateEnum
CREATE TYPE "OAuthProvider" AS ENUM ('GOOGLE');

-- CreateEnum
CREATE TYPE "ChallengePurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');

-- CreateEnum
CREATE TYPE "VocabularyVisibility" AS ENUM ('GLOBAL', 'PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "DeckKind" AS ENUM ('OFFICIAL', 'USER');

-- CreateEnum
CREATE TYPE "DeckVisibility" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "ModerationStatus" AS ENUM ('ACTIVE', 'HIDDEN', 'REMOVED');

-- CreateEnum
CREATE TYPE "StudyMode" AS ENUM ('FLASHCARD', 'QUIZ', 'LISTENING', 'TYPING', 'MATCHING');

-- CreateEnum
CREATE TYPE "StudySource" AS ENUM ('DECK', 'DAILY_REVIEW');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "SrsState" AS ENUM ('NEW', 'LEARNING', 'REVIEW', 'MASTERED');

-- CreateEnum
CREATE TYPE "RecallRating" AS ENUM ('AGAIN', 'HARD', 'GOOD', 'EASY');

-- CreateEnum
CREATE TYPE "XpSource" AS ENUM ('STUDY_SESSION', 'ACHIEVEMENT');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'REVIEWING', 'RESOLVED', 'REJECTED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "display_name" VARCHAR(80) NOT NULL,
    "password_hash" TEXT,
    "avatar_url" TEXT,
    "email_verified_at" TIMESTAMPTZ(3),
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "status" "UserStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oauth_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "OAuthProvider" NOT NULL,
    "provider_subject" TEXT NOT NULL,
    "provider_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_challenges" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "target_email" VARCHAR(320) NOT NULL,
    "purpose" "ChallengePurpose" NOT NULL,
    "code_digest" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "refresh_token_digest" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip_address" INET,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "user_id" UUID NOT NULL,
    "theme" "Theme" NOT NULL DEFAULT 'LIGHT',
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "leaderboard_visible" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "vocabulary_entries" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID,
    "term" VARCHAR(256) NOT NULL,
    "normalized_term" VARCHAR(256) NOT NULL,
    "language" VARCHAR(8) NOT NULL DEFAULT 'en',
    "ipa" VARCHAR(256),
    "audio_url" TEXT,
    "visibility" "VocabularyVisibility" NOT NULL DEFAULT 'PRIVATE',
    "source_note" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vocabulary_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vocabulary_senses" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "sense_order" SMALLINT NOT NULL,
    "part_of_speech" VARCHAR(32),
    "meaning_vi" TEXT,
    "definition_en" TEXT,
    "synonyms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "antonyms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "content_version" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "origin_sense_id" UUID,

    CONSTRAINT "vocabulary_senses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sense_examples" (
    "id" UUID NOT NULL,
    "sense_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "sentence_en" TEXT NOT NULL,
    "translation_vi" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sense_examples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_vocabulary" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "sense_id" UUID NOT NULL,
    "personal_note" TEXT,
    "saved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_vocabulary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deck_folders" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "parent_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "deck_folders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decks" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "folder_id" UUID,
    "original_deck_id" UUID,
    "is_publication_snapshot" BOOLEAN NOT NULL DEFAULT false,
    "publication_request_key" VARCHAR(100),
    "kind" "DeckKind" NOT NULL DEFAULT 'USER',
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "cover_url" TEXT,
    "visibility" "DeckVisibility" NOT NULL DEFAULT 'PRIVATE',
    "moderation_status" "ModerationStatus" NOT NULL DEFAULT 'ACTIVE',
    "published_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "decks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deck_items" (
    "id" UUID NOT NULL,
    "deck_id" UUID NOT NULL,
    "sense_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deck_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deck_bookmarks" (
    "user_id" UUID NOT NULL,
    "deck_id" UUID NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deck_bookmarks_pkey" PRIMARY KEY ("user_id","deck_id")
);

-- CreateTable
CREATE TABLE "learning_paths" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "cover_url" TEXT,
    "category" VARCHAR(64),
    "level" VARCHAR(32),
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "learning_paths_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_path_decks" (
    "path_id" UUID NOT NULL,
    "deck_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "learning_path_decks_pkey" PRIMARY KEY ("path_id","deck_id")
);

-- CreateTable
CREATE TABLE "study_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "deck_id" UUID,
    "path_id" UUID,
    "deck_title_snapshot" VARCHAR(160),
    "source" "StudySource" NOT NULL,
    "mode" "StudyMode" NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "start_request_key" VARCHAR(100) NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "elapsed_ms" INTEGER,
    "correct_count" INTEGER,
    "item_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "study_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_session_items" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "sense_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "prompt_snapshot" JSONB NOT NULL,
    "answer_spec" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "study_session_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_answers" (
    "id" UUID NOT NULL,
    "session_item_id" UUID NOT NULL,
    "submitted_answer" JSONB,
    "is_correct" BOOLEAN,
    "recall_rating" "RecallRating",
    "attempt_count" INTEGER NOT NULL DEFAULT 1,
    "response_ms" INTEGER,
    "answered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "study_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_word_progress" (
    "user_id" UUID NOT NULL,
    "sense_id" UUID NOT NULL,
    "state" "SrsState" NOT NULL DEFAULT 'NEW',
    "repetition_count" INTEGER NOT NULL DEFAULT 0,
    "interval_days" INTEGER NOT NULL DEFAULT 0,
    "ease_factor" DECIMAL(4,2) NOT NULL DEFAULT 2.50,
    "due_at" TIMESTAMPTZ(3),
    "last_reviewed_at" TIMESTAMPTZ(3),
    "review_count" INTEGER NOT NULL DEFAULT 0,
    "lapse_count" INTEGER NOT NULL DEFAULT 0,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_word_progress_pkey" PRIMARY KEY ("user_id","sense_id")
);

-- CreateTable
CREATE TABLE "review_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "sense_id" UUID NOT NULL,
    "study_answer_id" UUID NOT NULL,
    "rating" "RecallRating" NOT NULL,
    "before_state" JSONB NOT NULL,
    "after_state" JSONB NOT NULL,
    "reviewed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_daily_activity" (
    "user_id" UUID NOT NULL,
    "activity_date" DATE NOT NULL,
    "qualifying_sessions" INTEGER NOT NULL DEFAULT 0,
    "qualifying_review_count" INTEGER NOT NULL DEFAULT 0,
    "first_qualified_at" TIMESTAMPTZ(3) NOT NULL,
    "last_qualified_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_daily_activity_pkey" PRIMARY KEY ("user_id","activity_date")
);

-- CreateTable
CREATE TABLE "xp_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" "XpSource" NOT NULL,
    "study_session_id" UUID,
    "achievement_id" UUID,
    "delta" INTEGER NOT NULL,
    "description" TEXT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "xp_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_stats" (
    "user_id" UUID NOT NULL,
    "xp_total" INTEGER NOT NULL DEFAULT 0,
    "current_streak" INTEGER NOT NULL DEFAULT 0,
    "longest_streak" INTEGER NOT NULL DEFAULT 0,
    "last_qualified_date" DATE,
    "completed_sessions" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_stats_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "achievements" (
    "id" UUID NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT NOT NULL,
    "rule_kind" VARCHAR(64) NOT NULL,
    "rule_config" JSONB NOT NULL,
    "xp_reward" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "achievements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_achievements" (
    "user_id" UUID NOT NULL,
    "achievement_id" UUID NOT NULL,
    "awarded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_achievements_pkey" PRIMARY KEY ("user_id","achievement_id")
);

-- CreateTable
CREATE TABLE "content_reports" (
    "id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "deck_id" UUID NOT NULL,
    "reason" VARCHAR(64) NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolved_by_id" UUID,
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "content_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "actor_admin_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "target_type" VARCHAR(64) NOT NULL,
    "target_id" UUID NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" VARCHAR(120) NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_status_created_at_idx" ON "users"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_accounts_provider_provider_subject_key" ON "oauth_accounts"("provider", "provider_subject");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_accounts_user_id_provider_key" ON "oauth_accounts"("user_id", "provider");

-- CreateIndex
CREATE INDEX "auth_challenges_target_email_purpose_created_at_idx" ON "auth_challenges"("target_email", "purpose", "created_at" DESC);

-- CreateIndex
CREATE INDEX "auth_challenges_expires_at_idx" ON "auth_challenges"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_token_digest_key" ON "auth_sessions"("refresh_token_digest");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_revoked_at_expires_at_idx" ON "auth_sessions"("user_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE INDEX "vocabulary_entries_normalized_term_idx" ON "vocabulary_entries"("normalized_term");

-- CreateIndex
CREATE INDEX "vocabulary_entries_owner_user_id_created_at_idx" ON "vocabulary_entries"("owner_user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "vocabulary_entries_owner_user_id_archived_at_created_at_idx" ON "vocabulary_entries"("owner_user_id", "archived_at", "created_at" DESC);

-- CreateIndex
CREATE INDEX "vocabulary_entries_visibility_archived_at_normalized_term_idx" ON "vocabulary_entries"("visibility", "archived_at", "normalized_term");

-- CreateIndex
CREATE INDEX "vocabulary_senses_entry_id_archived_at_sense_order_idx" ON "vocabulary_senses"("entry_id", "archived_at", "sense_order");

-- CreateIndex
CREATE INDEX "vocabulary_senses_entry_id_origin_sense_id_idx" ON "vocabulary_senses"("entry_id", "origin_sense_id");

-- CreateIndex
CREATE INDEX "vocabulary_senses_origin_sense_id_idx" ON "vocabulary_senses"("origin_sense_id");

-- CreateIndex
CREATE INDEX "vocabulary_senses_part_of_speech_idx" ON "vocabulary_senses"("part_of_speech");

-- CreateIndex
CREATE INDEX "sense_examples_sense_id_position_idx" ON "sense_examples"("sense_id", "position");

-- CreateIndex
CREATE INDEX "user_vocabulary_user_id_saved_at_idx" ON "user_vocabulary"("user_id", "saved_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "user_vocabulary_user_id_sense_id_key" ON "user_vocabulary"("user_id", "sense_id");

-- CreateIndex
CREATE INDEX "deck_folders_owner_user_id_parent_id_position_idx" ON "deck_folders"("owner_user_id", "parent_id", "position");

-- CreateIndex
CREATE INDEX "decks_owner_user_id_created_at_idx" ON "decks"("owner_user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "decks_visibility_moderation_status_published_at_idx" ON "decks"("visibility", "moderation_status", "published_at" DESC);

-- CreateIndex
CREATE INDEX "decks_folder_id_idx" ON "decks"("folder_id");

-- CreateIndex
CREATE INDEX "decks_owner_user_id_is_publication_snapshot_original_deck_i_idx" ON "decks"("owner_user_id", "is_publication_snapshot", "original_deck_id");

-- CreateIndex
CREATE UNIQUE INDEX "decks_original_deck_id_publication_request_key_key" ON "decks"("original_deck_id", "publication_request_key");

-- CreateIndex
CREATE INDEX "deck_items_deck_id_position_idx" ON "deck_items"("deck_id", "position");

-- CreateIndex
CREATE INDEX "deck_items_sense_id_idx" ON "deck_items"("sense_id");

-- CreateIndex
CREATE UNIQUE INDEX "deck_items_deck_id_sense_id_key" ON "deck_items"("deck_id", "sense_id");

-- CreateIndex
CREATE INDEX "deck_bookmarks_deck_id_idx" ON "deck_bookmarks"("deck_id");

-- CreateIndex
CREATE UNIQUE INDEX "learning_paths_slug_key" ON "learning_paths"("slug");

-- CreateIndex
CREATE INDEX "learning_paths_is_published_category_idx" ON "learning_paths"("is_published", "category");

-- CreateIndex
CREATE INDEX "learning_path_decks_path_id_position_idx" ON "learning_path_decks"("path_id", "position");

-- CreateIndex
CREATE INDEX "learning_path_decks_deck_id_idx" ON "learning_path_decks"("deck_id");

-- CreateIndex
CREATE INDEX "study_sessions_user_id_started_at_idx" ON "study_sessions"("user_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "study_sessions_user_id_status_idx" ON "study_sessions"("user_id", "status");

-- CreateIndex
CREATE INDEX "study_sessions_deck_id_idx" ON "study_sessions"("deck_id");

-- CreateIndex
CREATE UNIQUE INDEX "study_sessions_user_id_start_request_key_key" ON "study_sessions"("user_id", "start_request_key");

-- CreateIndex
CREATE INDEX "study_session_items_sense_id_idx" ON "study_session_items"("sense_id");

-- CreateIndex
CREATE UNIQUE INDEX "study_session_items_session_id_position_key" ON "study_session_items"("session_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "study_session_items_session_id_sense_id_key" ON "study_session_items"("session_id", "sense_id");

-- CreateIndex
CREATE UNIQUE INDEX "study_answers_session_item_id_key" ON "study_answers"("session_item_id");

-- CreateIndex
CREATE INDEX "user_word_progress_user_id_due_at_idx" ON "user_word_progress"("user_id", "due_at");

-- CreateIndex
CREATE INDEX "user_word_progress_user_id_state_idx" ON "user_word_progress"("user_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "review_logs_study_answer_id_key" ON "review_logs"("study_answer_id");

-- CreateIndex
CREATE INDEX "review_logs_user_id_sense_id_reviewed_at_idx" ON "review_logs"("user_id", "sense_id", "reviewed_at" DESC);

-- CreateIndex
CREATE INDEX "user_daily_activity_activity_date_idx" ON "user_daily_activity"("activity_date");

-- CreateIndex
CREATE UNIQUE INDEX "xp_events_study_session_id_key" ON "xp_events"("study_session_id");

-- CreateIndex
CREATE INDEX "xp_events_user_id_occurred_at_idx" ON "xp_events"("user_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "xp_events_occurred_at_user_id_idx" ON "xp_events"("occurred_at" DESC, "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "xp_events_user_id_achievement_id_key" ON "xp_events"("user_id", "achievement_id");

-- CreateIndex
CREATE INDEX "user_stats_xp_total_user_id_idx" ON "user_stats"("xp_total" DESC, "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "achievements_code_key" ON "achievements"("code");

-- CreateIndex
CREATE INDEX "user_achievements_awarded_at_idx" ON "user_achievements"("awarded_at" DESC);

-- CreateIndex
CREATE INDEX "content_reports_status_created_at_idx" ON "content_reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "content_reports_deck_id_status_idx" ON "content_reports"("deck_id", "status");

-- CreateIndex
CREATE INDEX "content_reports_reporter_id_created_at_idx" ON "content_reports"("reporter_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_target_type_target_id_idx" ON "admin_audit_logs"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "system_settings_updated_at_idx" ON "system_settings"("updated_at" DESC);

-- AddForeignKey
ALTER TABLE "oauth_accounts" ADD CONSTRAINT "oauth_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_challenges" ADD CONSTRAINT "auth_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vocabulary_entries" ADD CONSTRAINT "vocabulary_entries_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vocabulary_senses" ADD CONSTRAINT "vocabulary_senses_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "vocabulary_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vocabulary_senses" ADD CONSTRAINT "vocabulary_senses_origin_sense_id_fkey" FOREIGN KEY ("origin_sense_id") REFERENCES "vocabulary_senses"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sense_examples" ADD CONSTRAINT "sense_examples_sense_id_fkey" FOREIGN KEY ("sense_id") REFERENCES "vocabulary_senses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_vocabulary" ADD CONSTRAINT "user_vocabulary_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_vocabulary" ADD CONSTRAINT "user_vocabulary_sense_id_fkey" FOREIGN KEY ("sense_id") REFERENCES "vocabulary_senses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deck_folders" ADD CONSTRAINT "deck_folders_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deck_folders" ADD CONSTRAINT "deck_folders_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "deck_folders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decks" ADD CONSTRAINT "decks_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decks" ADD CONSTRAINT "decks_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "deck_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decks" ADD CONSTRAINT "decks_original_deck_id_fkey" FOREIGN KEY ("original_deck_id") REFERENCES "decks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deck_items" ADD CONSTRAINT "deck_items_deck_id_fkey" FOREIGN KEY ("deck_id") REFERENCES "decks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deck_items" ADD CONSTRAINT "deck_items_sense_id_fkey" FOREIGN KEY ("sense_id") REFERENCES "vocabulary_senses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deck_bookmarks" ADD CONSTRAINT "deck_bookmarks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deck_bookmarks" ADD CONSTRAINT "deck_bookmarks_deck_id_fkey" FOREIGN KEY ("deck_id") REFERENCES "decks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_decks" ADD CONSTRAINT "learning_path_decks_path_id_fkey" FOREIGN KEY ("path_id") REFERENCES "learning_paths"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_path_decks" ADD CONSTRAINT "learning_path_decks_deck_id_fkey" FOREIGN KEY ("deck_id") REFERENCES "decks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_sessions" ADD CONSTRAINT "study_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_sessions" ADD CONSTRAINT "study_sessions_deck_id_fkey" FOREIGN KEY ("deck_id") REFERENCES "decks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_sessions" ADD CONSTRAINT "study_sessions_path_id_fkey" FOREIGN KEY ("path_id") REFERENCES "learning_paths"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_session_items" ADD CONSTRAINT "study_session_items_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "study_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_session_items" ADD CONSTRAINT "study_session_items_sense_id_fkey" FOREIGN KEY ("sense_id") REFERENCES "vocabulary_senses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_answers" ADD CONSTRAINT "study_answers_session_item_id_fkey" FOREIGN KEY ("session_item_id") REFERENCES "study_session_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_word_progress" ADD CONSTRAINT "user_word_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_word_progress" ADD CONSTRAINT "user_word_progress_sense_id_fkey" FOREIGN KEY ("sense_id") REFERENCES "vocabulary_senses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_logs" ADD CONSTRAINT "review_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_logs" ADD CONSTRAINT "review_logs_sense_id_fkey" FOREIGN KEY ("sense_id") REFERENCES "vocabulary_senses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_logs" ADD CONSTRAINT "review_logs_study_answer_id_fkey" FOREIGN KEY ("study_answer_id") REFERENCES "study_answers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_daily_activity" ADD CONSTRAINT "user_daily_activity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "xp_events" ADD CONSTRAINT "xp_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "xp_events" ADD CONSTRAINT "xp_events_study_session_id_fkey" FOREIGN KEY ("study_session_id") REFERENCES "study_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "xp_events" ADD CONSTRAINT "xp_events_achievement_id_fkey" FOREIGN KEY ("achievement_id") REFERENCES "achievements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_stats" ADD CONSTRAINT "user_stats_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_achievements" ADD CONSTRAINT "user_achievements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_achievements" ADD CONSTRAINT "user_achievements_achievement_id_fkey" FOREIGN KEY ("achievement_id") REFERENCES "achievements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_deck_id_fkey" FOREIGN KEY ("deck_id") REFERENCES "decks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_actor_admin_id_fkey" FOREIGN KEY ("actor_admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ==========================================================
-- Manual PostgreSQL Constraints, Triggers & Functions (v1.6)
-- ==========================================================

-- VocabStudy: PostgreSQL constraints Prisma Schema cannot fully represent (v1.6).
-- IMPORTANT: Append to the FIRST Prisma migration.sql after Prisma CREATE TABLE / ENUM statements.
-- Do not run against an existing inconsistent database without cleaning data first.

-- 0. Case-insensitive email uniqueness (keep the Prisma @unique as well for findUnique).
-- Applications must also normalize email = lower(trim(email)) before writes/queries.
CREATE UNIQUE INDEX users_email_casefold_uq ON users (lower(email));

-- Substring search index for normalized vocabulary, not just prefix searches.
-- Requires permission to install pg_trgm in the target PostgreSQL database.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX vocabulary_entries_normalized_term_trgm_idx
  ON vocabulary_entries USING GIN (normalized_term gin_trgm_ops);

-- 1. Global/user-scoped vocabulary uniqueness (archived entries do not block re-creating a term).
CREATE UNIQUE INDEX vocabulary_entries_global_term_uq
  ON vocabulary_entries(language, normalized_term)
  WHERE owner_user_id IS NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX vocabulary_entries_user_term_uq
  ON vocabulary_entries(owner_user_id, language, normalized_term, visibility)
  WHERE owner_user_id IS NOT NULL AND archived_at IS NULL;

-- Do NOT make (entry_id, origin_sense_id) unique: one source sense may
-- have several immutable content revisions with the same lineage.
-- Prisma's @@index([entryId, originSenseId]) supports candidate lookup;
-- matching identical content + ordered examples in the copy routine below
-- determines safe re-use. Concurrent imports serialize on advisory lock.

-- Only one active public publication snapshot per source private deck.
-- This is not a generic community clone uniqueness rule.
CREATE UNIQUE INDEX decks_active_publication_snapshot_uq
  ON decks(original_deck_id)
  WHERE is_publication_snapshot = true AND archived_at IS NULL;

-- 2. Scalar and state invariants.
ALTER TABLE users
  ADD CONSTRAINT users_email_normalized_ck
  CHECK (email = lower(btrim(email)) AND email <> ''),
  ADD CONSTRAINT users_display_name_not_blank_ck
  CHECK (length(btrim(display_name)) > 0),
  ADD CONSTRAINT users_deleted_pii_ck
  CHECK (status <> 'DELETED' OR (password_hash IS NULL AND avatar_url IS NULL AND deleted_at IS NOT NULL)),
  ADD CONSTRAINT users_reserved_deleted_email_ck
  CHECK (status = 'DELETED' OR email !~ '^deleted\+[0-9a-f-]{36}@vocabstudy\.invalid$');

ALTER TABLE auth_challenges
  ADD CONSTRAINT auth_challenges_attempts_ck CHECK (failed_attempts >= 0),
  ADD CONSTRAINT auth_challenges_expiry_ck CHECK (expires_at > created_at);

ALTER TABLE vocabulary_entries
  ADD CONSTRAINT vocabulary_entries_owner_visibility_ck
  CHECK ((visibility = 'GLOBAL' AND owner_user_id IS NULL)
      OR (visibility IN ('PUBLIC', 'PRIVATE') AND owner_user_id IS NOT NULL)),
  ADD CONSTRAINT vocabulary_entries_term_ck
  CHECK (btrim(term) <> '' AND normalized_term = lower(btrim(normalized_term)) AND normalized_term <> '');

ALTER TABLE vocabulary_senses
  ADD CONSTRAINT vocabulary_senses_order_ck CHECK (sense_order > 0),
  ADD CONSTRAINT vocabulary_senses_has_definition_ck
  CHECK (nullif(btrim(coalesce(meaning_vi, '')), '') IS NOT NULL
      OR nullif(btrim(coalesce(definition_en, '')), '') IS NOT NULL),
  ADD CONSTRAINT vocabulary_senses_version_ck CHECK (content_version > 0);

ALTER TABLE sense_examples
  ADD CONSTRAINT sense_examples_position_ck CHECK (position > 0),
  ADD CONSTRAINT sense_examples_text_ck CHECK (btrim(sentence_en) <> '');

ALTER TABLE deck_folders
  ADD CONSTRAINT deck_folders_position_ck CHECK (position >= 0),
  ADD CONSTRAINT deck_folders_parent_not_self_ck CHECK (parent_id IS NULL OR parent_id <> id),
  ADD CONSTRAINT deck_folders_name_ck CHECK (btrim(name) <> '');

ALTER TABLE decks
  ADD CONSTRAINT decks_title_ck CHECK (btrim(title) <> ''),
  ADD CONSTRAINT decks_original_not_self_ck CHECK (original_deck_id IS NULL OR original_deck_id <> id),
  ADD CONSTRAINT decks_publication_ck CHECK (visibility = 'PRIVATE' OR published_at IS NOT NULL),
  ADD CONSTRAINT decks_publication_snapshot_ck
  CHECK (NOT is_publication_snapshot OR
    (kind = 'USER' AND original_deck_id IS NOT NULL AND
       (visibility = 'PUBLIC' OR archived_at IS NOT NULL)));

ALTER TABLE deck_items
  ADD CONSTRAINT deck_items_position_ck CHECK (position > 0);

ALTER TABLE learning_paths
  ADD CONSTRAINT learning_paths_slug_ck CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT learning_paths_publication_ck CHECK (NOT is_published OR published_at IS NOT NULL);

ALTER TABLE learning_path_decks
  ADD CONSTRAINT learning_path_decks_position_ck CHECK (position > 0);

ALTER TABLE study_sessions
  ADD CONSTRAINT study_sessions_source_ck
  CHECK ((source = 'DECK' AND nullif(btrim(deck_title_snapshot), '') IS NOT NULL)
      OR source = 'DAILY_REVIEW'),
  ADD CONSTRAINT study_sessions_metrics_ck
  CHECK (item_count >= 0 AND (correct_count IS NULL OR (correct_count >= 0 AND correct_count <= item_count))
     AND (elapsed_ms IS NULL OR elapsed_ms >= 0)),
  ADD CONSTRAINT study_sessions_completion_ck
  CHECK ((status = 'COMPLETED' AND completed_at IS NOT NULL)
      OR (status <> 'COMPLETED' AND completed_at IS NULL));

ALTER TABLE study_session_items
  ADD CONSTRAINT study_session_items_position_ck CHECK (position > 0);

ALTER TABLE study_answers
  ADD CONSTRAINT study_answers_response_ck
  CHECK (is_correct IS NOT NULL OR recall_rating IS NOT NULL),
  ADD CONSTRAINT study_answers_attempt_count_ck CHECK (attempt_count > 0),
  ADD CONSTRAINT study_answers_duration_ck CHECK (response_ms IS NULL OR response_ms >= 0);

ALTER TABLE user_word_progress
  ADD CONSTRAINT user_word_progress_nonnegative_ck
  CHECK (repetition_count >= 0 AND interval_days >= 0 AND review_count >= 0
     AND lapse_count >= 0 AND row_version >= 0),
  ADD CONSTRAINT user_word_progress_ease_ck CHECK (ease_factor >= 1.30);

ALTER TABLE user_daily_activity
  ADD CONSTRAINT user_daily_activity_counts_ck
  CHECK (qualifying_sessions >= 0 AND qualifying_review_count >= 0
     AND first_qualified_at <= last_qualified_at);

ALTER TABLE xp_events
  ADD CONSTRAINT xp_events_positive_ck CHECK (delta > 0),
  ADD CONSTRAINT xp_events_source_reference_ck
  CHECK ((source = 'STUDY_SESSION' AND study_session_id IS NOT NULL AND achievement_id IS NULL)
      OR (source = 'ACHIEVEMENT' AND study_session_id IS NULL AND achievement_id IS NOT NULL));

ALTER TABLE user_stats
  ADD CONSTRAINT user_stats_nonnegative_ck
  CHECK (xp_total >= 0 AND completed_sessions >= 0
     AND current_streak >= 0 AND longest_streak >= current_streak);

ALTER TABLE achievements
  ADD CONSTRAINT achievements_reward_ck CHECK (xp_reward >= 0);

ALTER TABLE system_settings
  ADD CONSTRAINT system_settings_key_ck CHECK (key = lower(btrim(key)) AND key <> ''),
  ADD CONSTRAINT system_settings_community_facebook_ck
  CHECK (key <> 'community.facebook_url' OR
    (jsonb_typeof(value) = 'string' AND left(value #>> '{}', 8) = 'https://'));

-- 3. Security and ownership across tables (cannot be expressed in a single CHECK).
-- Locking/authorization still belongs to NestJS services; triggers are a second layer.

CREATE OR REPLACE FUNCTION vocabstudy_validate_deck_folder()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_depth integer := 0;
  subtree_height integer := 1;
  has_cycle boolean := false;
BEGIN
  -- Serialize folder moves by owner to avoid two concurrent moves creating a cycle.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.owner_user_id::text, 0));
  IF TG_OP = 'UPDATE' AND NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    RAISE EXCEPTION 'Changing folder ownership is prohibited';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'A folder cannot be its own parent';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM deck_folders f
                   WHERE f.id = NEW.parent_id AND f.owner_user_id = NEW.owner_user_id) THEN
      RAISE EXCEPTION 'Parent folder must have the same owner';
    END IF;

    WITH RECURSIVE parent_chain AS (
      SELECT f.id, f.parent_id, 1 AS depth, ARRAY[f.id] AS visited
      FROM deck_folders f WHERE f.id = NEW.parent_id
      UNION ALL
      SELECT f.id, f.parent_id, p.depth + 1, p.visited || f.id
      FROM deck_folders f JOIN parent_chain p ON f.id = p.parent_id
      WHERE NOT f.id = ANY(p.visited) AND p.depth < 64
    )
    SELECT COALESCE(MAX(depth), 0), COALESCE(BOOL_OR(id = NEW.id), false)
      INTO parent_depth, has_cycle FROM parent_chain;
    IF has_cycle THEN
      RAISE EXCEPTION 'Folder cycle detected';
    END IF;
  END IF;

  -- On reparenting, the entire descendant tree must fit under the new parent.
  IF TG_OP = 'UPDATE' THEN
    WITH RECURSIVE descendants AS (
      SELECT f.id, 1 AS depth, ARRAY[f.id] AS visited
      FROM deck_folders f WHERE f.id = NEW.id
      UNION ALL
      SELECT f.id, d.depth + 1, d.visited || f.id
      FROM deck_folders f JOIN descendants d ON f.parent_id = d.id
      WHERE NOT f.id = ANY(d.visited) AND d.depth < 64
    )
    SELECT COALESCE(MAX(depth), 1) INTO subtree_height FROM descendants;
  END IF;

  -- Five levels maximum, counting the root folder as level 1.
  IF parent_depth + subtree_height > 5 THEN
    RAISE EXCEPTION 'Folder depth may not exceed 5 levels';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_folder_hierarchy
  BEFORE INSERT OR UPDATE OF parent_id, owner_user_id ON deck_folders
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_deck_folder();

CREATE OR REPLACE FUNCTION vocabstudy_validate_deck()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    -- OFFICIAL deck ownership can change only inside the admin-transfer workflow.
    IF NOT (OLD.kind = 'OFFICIAL' AND NEW.kind = 'OFFICIAL'
            AND COALESCE(current_setting('vocabstudy.official_transfer_deck', true), '') = OLD.id::text
            AND EXISTS (SELECT 1 FROM users u
              WHERE u.id = NEW.owner_user_id AND u.role = 'ADMIN' AND u.status = 'ACTIVE')) THEN
      RAISE EXCEPTION 'Changing deck ownership is prohibited';
    END IF;
  END IF;
  IF NEW.is_publication_snapshot AND NOT EXISTS (
    SELECT 1 FROM decks source_deck WHERE source_deck.id = NEW.original_deck_id
      AND source_deck.owner_user_id = NEW.owner_user_id
      AND source_deck.kind = 'USER' AND source_deck.visibility = 'PRIVATE'
  ) THEN
    RAISE EXCEPTION 'Publication snapshot must refer to owner private source deck';
  END IF;
  IF NEW.folder_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM deck_folders f WHERE f.id = NEW.folder_id AND f.owner_user_id = NEW.owner_user_id
  ) THEN
    RAISE EXCEPTION 'Deck folder owner mismatch';
  END IF;
  IF NEW.kind = 'OFFICIAL' AND NOT EXISTS (
    SELECT 1 FROM users u WHERE u.id = NEW.owner_user_id AND u.role = 'ADMIN'
  ) THEN
    RAISE EXCEPTION 'OFFICIAL decks must belong to an ADMIN';
  END IF;
  -- Also guard converting an already-populated USER deck to OFFICIAL.
  IF NEW.kind = 'OFFICIAL' AND EXISTS (
    SELECT 1 FROM deck_items di
    JOIN vocabulary_senses vs ON vs.id = di.sense_id
    JOIN vocabulary_entries ve ON ve.id = vs.entry_id
    WHERE di.deck_id = NEW.id AND ve.visibility <> 'GLOBAL'
  ) THEN
    RAISE EXCEPTION 'OFFICIAL decks may contain only GLOBAL vocabulary';
  END IF;
  IF NEW.visibility = 'PUBLIC' AND EXISTS (
    SELECT 1 FROM deck_items di
    JOIN vocabulary_senses vs ON vs.id = di.sense_id
    JOIN vocabulary_entries ve ON ve.id = vs.entry_id
    WHERE di.deck_id = NEW.id AND ve.visibility = 'PRIVATE'
  ) THEN
    RAISE EXCEPTION 'Public decks cannot contain private vocabulary';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_deck_visibility_owner
  BEFORE INSERT OR UPDATE OF folder_id, owner_user_id, visibility, kind, is_publication_snapshot, original_deck_id ON decks
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_deck();

CREATE OR REPLACE FUNCTION vocabstudy_validate_deck_item()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  deck_owner uuid;
  deck_visibility "DeckVisibility";
  deck_kind "DeckKind";
  entry_owner uuid;
  entry_visibility "VocabularyVisibility";
  sense_archived timestamptz;
  entry_archived timestamptz;
BEGIN
  -- Block a concurrent publish/move while validating a deck item.
  SELECT d.owner_user_id, d.visibility, d.kind
    INTO deck_owner, deck_visibility, deck_kind
    FROM decks d WHERE d.id = NEW.deck_id FOR SHARE;
  SELECT ve.owner_user_id, ve.visibility, vs.archived_at, ve.archived_at
    INTO entry_owner, entry_visibility, sense_archived, entry_archived
    FROM vocabulary_senses vs JOIN vocabulary_entries ve ON ve.id = vs.entry_id
    WHERE vs.id = NEW.sense_id
    FOR SHARE OF vs, ve;

  -- Reordering an existing historical item is allowed, moving it into a new
  -- deck or switching its sense is not allowed once that sense is archived.
  IF sense_archived IS NOT NULL OR entry_archived IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'Archived vocabulary cannot be added to a deck';
    ELSIF NEW.sense_id IS DISTINCT FROM OLD.sense_id
       OR NEW.deck_id IS DISTINCT FROM OLD.deck_id THEN
      RAISE EXCEPTION 'Archived vocabulary cannot be moved or added to a deck';
    END IF;
  END IF;

  -- OFFICIAL content must survive transfer/anonymization of its admin owner.
  -- Therefore all linked vocabulary must be system-owned GLOBAL entries.
  IF deck_kind = 'OFFICIAL' AND entry_visibility <> 'GLOBAL' THEN
    RAISE EXCEPTION 'OFFICIAL decks may contain only GLOBAL vocabulary';
  END IF;
  IF entry_visibility = 'PRIVATE'
     AND (entry_owner IS DISTINCT FROM deck_owner OR deck_visibility = 'PUBLIC') THEN
    RAISE EXCEPTION 'Private vocabulary cannot be added to this deck';
  END IF;
  -- Cross-owner PUBLIC content must be imported as an independent copy.
  -- GLOBAL senses are explicitly shared and may be linked directly.
  IF entry_owner IS NOT NULL AND entry_owner IS DISTINCT FROM deck_owner THEN
    RAISE EXCEPTION 'Import a copy of another user vocabulary before adding to deck';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_deck_item_access
  BEFORE INSERT OR UPDATE OF deck_id, sense_id ON deck_items
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_deck_item();

-- When vocabulary is made private, prevent breaking existing shared references.
CREATE OR REPLACE FUNCTION vocabstudy_validate_vocabulary_visibility()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    RAISE EXCEPTION 'Changing vocabulary ownership is prohibited';
  END IF;
  IF NEW.visibility = 'PRIVATE' AND (
    SELECT EXISTS (
      SELECT 1 FROM vocabulary_senses vs
      JOIN deck_items di ON di.sense_id = vs.id
      JOIN decks d ON d.id = di.deck_id
      WHERE vs.entry_id = NEW.id AND (d.visibility = 'PUBLIC' OR d.owner_user_id <> NEW.owner_user_id)
    )
  ) THEN
    RAISE EXCEPTION 'Vocabulary still referenced by public/other-owner decks';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_vocabulary_visibility
  BEFORE UPDATE OF visibility, owner_user_id ON vocabulary_entries
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_vocabulary_visibility();

-- Only OFFICIAL decks belong to curated paths.
CREATE OR REPLACE FUNCTION vocabstudy_validate_path_deck()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM decks d WHERE d.id = NEW.deck_id AND d.kind = 'OFFICIAL') THEN
    RAISE EXCEPTION 'Learning path may only contain OFFICIAL decks';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_path_deck_official
  BEFORE INSERT OR UPDATE OF deck_id ON learning_path_decks
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_path_deck();

CREATE OR REPLACE FUNCTION vocabstudy_validate_xp_event()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source = 'STUDY_SESSION' AND NOT EXISTS (
    SELECT 1 FROM study_sessions s
    WHERE s.id = NEW.study_session_id AND s.user_id = NEW.user_id AND s.status = 'COMPLETED'
  ) THEN
    RAISE EXCEPTION 'XP session must be completed and belong to user';
  END IF;
  IF NEW.source = 'ACHIEVEMENT' AND NOT EXISTS (
    SELECT 1 FROM user_achievements ua
    WHERE ua.user_id = NEW.user_id AND ua.achievement_id = NEW.achievement_id
  ) THEN
    RAISE EXCEPTION 'XP achievement must have been awarded to user';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_xp_event_origin
  BEFORE INSERT OR UPDATE OF user_id, source, study_session_id, achievement_id ON xp_events
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_xp_event();

CREATE OR REPLACE FUNCTION vocabstudy_validate_review_log()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM study_answers a
    JOIN study_session_items i ON i.id = a.session_item_id
    JOIN study_sessions s ON s.id = i.session_id
    WHERE a.id = NEW.study_answer_id
      AND i.sense_id = NEW.sense_id
      AND s.user_id = NEW.user_id
      AND a.recall_rating = NEW.rating
    FOR SHARE OF a, i, s
  ) THEN
    RAISE EXCEPTION 'Review log must match answer user, sense and recall rating';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_review_log_origin
  BEFORE INSERT OR UPDATE OF study_answer_id, user_id, sense_id, rating ON review_logs
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_review_log();

-- Publishing a curated learning path requires all linked decks to be publicly accessible.
CREATE OR REPLACE FUNCTION vocabstudy_validate_path_publication()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_published AND EXISTS (
    SELECT 1 FROM learning_path_decks lpd
    JOIN decks d ON d.id = lpd.deck_id
    WHERE lpd.path_id = NEW.id
      AND (d.visibility <> 'PUBLIC' OR d.moderation_status <> 'ACTIVE' OR d.archived_at IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'Published learning path contains a non-public or hidden deck';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_path_publication
  BEFORE INSERT OR UPDATE OF is_published ON learning_paths
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_path_publication();

-- Prevent subsequent link additions that would break an already published path.
CREATE OR REPLACE FUNCTION vocabstudy_validate_path_deck_public()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM learning_paths p WHERE p.id = NEW.path_id AND p.is_published)
     AND NOT EXISTS (
       SELECT 1 FROM decks d WHERE d.id = NEW.deck_id
         AND d.kind = 'OFFICIAL' AND d.visibility = 'PUBLIC'
         AND d.moderation_status = 'ACTIVE' AND d.archived_at IS NULL
     ) THEN
     RAISE EXCEPTION 'A published path requires a public active official deck';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_path_deck_public
  BEFORE INSERT OR UPDATE OF deck_id, path_id ON learning_path_decks
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_path_deck_public();

-- Do not allow a deck used by a published learning path to become private/hidden.
CREATE OR REPLACE FUNCTION vocabstudy_validate_linked_deck_state()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- An OFFICIAL deck linked to any learning path (published or draft) must stay OFFICIAL.
  IF OLD.kind = 'OFFICIAL' AND NEW.kind <> 'OFFICIAL'
     AND EXISTS (SELECT 1 FROM learning_path_decks lpd WHERE lpd.deck_id = NEW.id) THEN
    RAISE EXCEPTION 'Cannot change the kind of a deck that belongs to a learning path';
  END IF;
  IF EXISTS (
    SELECT 1 FROM learning_path_decks lpd
    JOIN learning_paths p ON p.id = lpd.path_id
    WHERE lpd.deck_id = NEW.id AND p.is_published
  ) AND (NEW.kind <> 'OFFICIAL' OR NEW.visibility <> 'PUBLIC'
          OR NEW.moderation_status <> 'ACTIVE' OR NEW.archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Cannot hide an official deck while its learning path is published';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_linked_deck_state
  BEFORE UPDATE OF kind, visibility, moderation_status, archived_at ON decks
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_linked_deck_state();

-- A bookmark must initially refer to a visible, active public deck.
CREATE OR REPLACE FUNCTION vocabstudy_validate_public_bookmark()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM decks d WHERE d.id = NEW.deck_id
      AND d.visibility = 'PUBLIC' AND d.moderation_status = 'ACTIVE'
      AND d.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot bookmark a non-public deck';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_bookmark_public_deck
  BEFORE INSERT OR UPDATE OF deck_id ON deck_bookmarks
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_validate_public_bookmark();


-- 3b. Immutability: identity of a sense and append-only history.

-- Moving a sense to another entry would corrupt SRS history, deck content and ownership rules.
CREATE OR REPLACE FUNCTION vocabstudy_forbid_sense_entry_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entry_id IS DISTINCT FROM OLD.entry_id THEN
    RAISE EXCEPTION 'A vocabulary sense cannot be moved to another entry';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_sense_entry_immutable
  BEFORE UPDATE OF entry_id ON vocabulary_senses
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_forbid_sense_entry_change();

-- Preserve referential meaning of completed and reviewed study records.
CREATE OR REPLACE FUNCTION vocabstudy_protect_study_answer()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM review_logs r WHERE r.study_answer_id = OLD.id)
     AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Cannot edit an answer after its review log has been recorded';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_study_answer_review_locked
  BEFORE UPDATE ON study_answers
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_protect_study_answer();

CREATE OR REPLACE FUNCTION vocabstudy_protect_study_item()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Study item identity is immutable from creation: this also closes the
  -- race where an answer is inserted concurrently with an item move.
  IF NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.sense_id IS DISTINCT FROM OLD.sense_id THEN
    RAISE EXCEPTION 'Cannot move or change the sense of an existing study item';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_study_item_answer_locked
  BEFORE UPDATE OF session_id, sense_id ON study_session_items
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_protect_study_item();

CREATE OR REPLACE FUNCTION vocabstudy_protect_study_session()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Study session ownership is immutable';
  END IF;
  IF OLD.status = 'COMPLETED' AND (
       NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
       OR NEW.started_at IS DISTINCT FROM OLD.started_at
       OR NEW.item_count IS DISTINCT FROM OLD.item_count
       OR NEW.correct_count IS DISTINCT FROM OLD.correct_count
       OR NEW.elapsed_ms IS DISTINCT FROM OLD.elapsed_ms
       OR NEW.mode IS DISTINCT FROM OLD.mode
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.deck_id IS DISTINCT FROM OLD.deck_id
       OR NEW.path_id IS DISTINCT FROM OLD.path_id
     ) THEN
    RAISE EXCEPTION 'A completed study session is final';
  END IF;
  -- deck_title_snapshot may still be anonymized when an account is deleted.
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_study_session_final
  BEFORE UPDATE ON study_sessions
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_protect_study_session();

-- XP events and review logs are history: never edited or deleted after creation.
-- (A correction/revocation needs a new event type added by a future migration; delta > 0 today.)
-- Note: TRUNCATE is not blocked by row triggers, so integration-test cleanup can still use it.
CREATE OR REPLACE FUNCTION vocabstudy_forbid_history_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only history; % is not allowed', TG_TABLE_NAME, TG_OP;
END; $$;

CREATE TRIGGER trg_xp_events_append_only
  BEFORE UPDATE OR DELETE ON xp_events
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_forbid_history_mutation();

CREATE TRIGGER trg_review_logs_append_only
  BEFORE UPDATE OR DELETE ON review_logs
  FOR EACH ROW EXECUTE FUNCTION vocabstudy_forbid_history_mutation();


-- 3c. Explicit, atomic imports and publication for user-owned decks.
-- SECURITY: These functions accept a caller identity only from a trusted NestJS
-- service, not from a client-supplied user_id. Do not expose direct SQL access.

-- Called from the two public workflow functions below; the content is a
-- snapshot (no shared sense row) unless source is GLOBAL or the user's own
-- vocabulary is already compatible with the requested deck visibility.
CREATE OR REPLACE FUNCTION vocabstudy_copy_sense_for_owner(
  p_source_sense_id uuid,
  p_owner_user_id uuid,
  p_target_visibility "VocabularyVisibility",
  p_force_snapshot boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_source_sense vocabulary_senses%ROWTYPE;
  v_source_entry vocabulary_entries%ROWTYPE;
  v_target_entry uuid;
  v_target_sense uuid;
  v_next_order integer;
  v_source_examples jsonb;
BEGIN
  IF p_target_visibility NOT IN ('PRIVATE', 'PUBLIC') THEN
    RAISE EXCEPTION 'Target visibility must be PUBLIC or PRIVATE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_owner_user_id AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'Destination user must be active';
  END IF;

  SELECT * INTO v_source_sense FROM vocabulary_senses
    WHERE id = p_source_sense_id FOR SHARE;
  IF NOT FOUND OR v_source_sense.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Source sense not available';
  END IF;
  SELECT * INTO v_source_entry FROM vocabulary_entries
    WHERE id = v_source_sense.entry_id FOR SHARE;
  IF NOT FOUND OR v_source_entry.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Source vocabulary entry not available';
  END IF;

  IF v_source_entry.visibility = 'GLOBAL' THEN
    RETURN p_source_sense_id;
  END IF;
  IF NOT p_force_snapshot AND v_source_entry.owner_user_id = p_owner_user_id AND
     (v_source_entry.visibility = p_target_visibility
      OR v_source_entry.visibility = 'PUBLIC') THEN
    RETURN p_source_sense_id;
  END IF;
  IF v_source_entry.owner_user_id IS DISTINCT FROM p_owner_user_id
     AND v_source_entry.visibility <> 'PUBLIC' THEN
    RAISE EXCEPTION 'Cannot import another user private vocabulary';
  END IF;

  -- Serialize imports of the same term for the destination owner and visibility.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'vocab-import|' || p_owner_user_id::text || '|' ||
    p_target_visibility::text || '|' || v_source_entry.language ||
    '|' || v_source_entry.normalized_term, 0));

  SELECT id INTO v_target_entry
    FROM vocabulary_entries
    WHERE owner_user_id = p_owner_user_id AND archived_at IS NULL
      AND language = v_source_entry.language
      AND normalized_term = v_source_entry.normalized_term
      AND visibility = p_target_visibility
    FOR UPDATE;
  IF v_target_entry IS NULL THEN
    INSERT INTO vocabulary_entries (
      id, owner_user_id, term, normalized_term, language, ipa, audio_url,
      visibility, source_note, updated_at
    ) VALUES (
      gen_random_uuid(), p_owner_user_id, v_source_entry.term,
      v_source_entry.normalized_term, v_source_entry.language, v_source_entry.ipa,
      v_source_entry.audio_url, p_target_visibility, NULL, now()
    ) RETURNING id INTO v_target_entry;
  END IF;

  -- Reuse only a byte-for-byte equivalent *meaning and ordered examples*.
  -- Looking up by origin_sense_id alone is unsafe after the source is edited.
  -- Example identifiers are deliberately excluded (copy has new UUIDs).
  SELECT COALESCE(jsonb_agg(
      jsonb_build_array(e.position, e.sentence_en, e.translation_vi)
      ORDER BY e.position, e.sentence_en, e.translation_vi), '[]'::jsonb)
    INTO v_source_examples
    FROM sense_examples e WHERE e.sense_id = p_source_sense_id;

  SELECT candidate.id INTO v_target_sense
  FROM vocabulary_senses candidate
  WHERE candidate.entry_id = v_target_entry
    AND candidate.origin_sense_id = p_source_sense_id
    AND candidate.archived_at IS NULL
    AND candidate.part_of_speech IS NOT DISTINCT FROM v_source_sense.part_of_speech
    AND candidate.meaning_vi IS NOT DISTINCT FROM v_source_sense.meaning_vi
    AND candidate.definition_en IS NOT DISTINCT FROM v_source_sense.definition_en
    AND candidate.synonyms = v_source_sense.synonyms
    AND candidate.antonyms = v_source_sense.antonyms
    AND candidate.content_version = v_source_sense.content_version
    AND (SELECT COALESCE(jsonb_agg(
           jsonb_build_array(e.position, e.sentence_en, e.translation_vi)
           ORDER BY e.position, e.sentence_en, e.translation_vi), '[]'::jsonb)
         FROM sense_examples e WHERE e.sense_id = candidate.id) = v_source_examples
  ORDER BY candidate.created_at DESC, candidate.id DESC
  LIMIT 1;
  IF v_target_sense IS NOT NULL THEN
    RETURN v_target_sense;
  END IF;

  SELECT COALESCE(MAX(sense_order), 0) + 1 INTO v_next_order
    FROM vocabulary_senses WHERE entry_id = v_target_entry;
  IF v_next_order > 32767 THEN
    RAISE EXCEPTION 'Too many senses for this vocabulary entry';
  END IF;

  INSERT INTO vocabulary_senses (
    id, entry_id, origin_sense_id, sense_order, part_of_speech,
    meaning_vi, definition_en, synonyms, antonyms, content_version, updated_at
  ) VALUES (
    gen_random_uuid(), v_target_entry, p_source_sense_id, v_next_order,
    v_source_sense.part_of_speech, v_source_sense.meaning_vi,
    v_source_sense.definition_en, v_source_sense.synonyms,
    v_source_sense.antonyms, v_source_sense.content_version, now()
  ) RETURNING id INTO v_target_sense;

  INSERT INTO sense_examples (id, sense_id, position, sentence_en, translation_vi)
    SELECT gen_random_uuid(), v_target_sense, position, sentence_en, translation_vi
    FROM sense_examples WHERE sense_id = p_source_sense_id;
  RETURN v_target_sense;
END; $$;

-- Use this for Add-to-my-deck, whether the source comes from a public deck
-- or a public vocabulary detail page. It copies foreign user-owned content.
CREATE OR REPLACE FUNCTION vocabstudy_add_sense_to_user_deck(
  p_target_deck_id uuid,
  p_source_sense_id uuid,
  p_actor_user_id uuid,
  p_position integer
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_deck decks%ROWTYPE;
  v_target_visibility "VocabularyVisibility";
  v_target_sense uuid;
  v_deck_item_id uuid;
BEGIN
  IF p_position IS NULL OR p_position <= 0 THEN
    RAISE EXCEPTION 'Deck item position must be positive';
  END IF;
  SELECT * INTO v_deck FROM decks WHERE id = p_target_deck_id FOR UPDATE;
  IF NOT FOUND OR v_deck.owner_user_id <> p_actor_user_id OR
     v_deck.kind <> 'USER' OR v_deck.archived_at IS NOT NULL OR
     v_deck.moderation_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Destination deck unavailable or actor is not its owner';
  END IF;

  v_target_visibility := CASE WHEN v_deck.visibility = 'PUBLIC'
    THEN 'PUBLIC'::"VocabularyVisibility" ELSE 'PRIVATE'::"VocabularyVisibility" END;
  v_target_sense := vocabstudy_copy_sense_for_owner(
    p_source_sense_id, p_actor_user_id, v_target_visibility);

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

-- Publish a NEW public deck snapshot; NEVER mutate source deck items/senses.
-- A private source remains private and retains all existing SRS references.
-- A second concurrent publish returns the same active snapshot (row lock on source).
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

-- Explicit NEW revision. Regular publish_deck_copy() is intentionally
-- idempotent and keeps the current public release; this routine archives
-- that release before publishing revised content from the unchanged source.
-- A stable request key prevents double-clicks from making two revisions.
-- Historical (archived) deck items and copied senses remain intact.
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

-- Controlled reassignment of OFFICIAL deck to another ACTIVE administrator.
-- The transaction-local gate permits only this precise deck UPDATE through
-- the ownership trigger; arbitrary changes of owner still fail.
CREATE OR REPLACE FUNCTION vocabstudy_transfer_official_deck(
  p_deck_id uuid,
  p_actor_admin_id uuid,
  p_new_admin_id uuid
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_deck decks%ROWTYPE;
BEGIN
  IF p_actor_admin_id = p_new_admin_id THEN
    RAISE EXCEPTION 'New admin must be different from actor';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_actor_admin_id
                 AND role = 'ADMIN' AND status = 'ACTIVE') OR
     NOT EXISTS (SELECT 1 FROM users WHERE id = p_new_admin_id
                 AND role = 'ADMIN' AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'Transfer requires two active administrator accounts';
  END IF;
  SELECT * INTO v_deck FROM decks WHERE id = p_deck_id FOR UPDATE;
  IF NOT FOUND OR v_deck.kind <> 'OFFICIAL' OR v_deck.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Deck must be an active OFFICIAL deck';
  END IF;
  IF v_deck.owner_user_id = p_new_admin_id THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM deck_items di
    JOIN vocabulary_senses vs ON vs.id = di.sense_id
    JOIN vocabulary_entries ve ON ve.id = vs.entry_id
    WHERE di.deck_id = p_deck_id AND ve.visibility <> 'GLOBAL'
  ) THEN
    RAISE EXCEPTION 'Convert legacy OFFICIAL deck content to GLOBAL before transfer';
  END IF;

  PERFORM set_config('vocabstudy.official_transfer_deck', p_deck_id::text, true);
  UPDATE decks SET owner_user_id = p_new_admin_id, folder_id = NULL,
    updated_at = now() WHERE id = p_deck_id;
  PERFORM set_config('vocabstudy.official_transfer_deck', '', true);
  INSERT INTO admin_audit_logs
    (id, actor_admin_id, action, target_type, target_id, metadata)
    VALUES (gen_random_uuid(), p_actor_admin_id, 'TRANSFER_OFFICIAL_DECK',
            'DECK', p_deck_id,
            jsonb_build_object('from_user_id', v_deck.owner_user_id,
                               'to_user_id', p_new_admin_id));
END; $$;

-- Complete a study session exactly once. Under concurrent submissions, only
-- the request transitioning IN_PROGRESS -> COMPLETED may grant XP or streak.
-- The second request returns the committed result without changing totals.
-- p_requested_xp MUST be derived by trusted service from server-side answers;
-- this routine additionally enforces a per-session and daily limit.
CREATE OR REPLACE FUNCTION vocabstudy_complete_study_session(
  p_session_id uuid,
  p_actor_user_id uuid,
  p_elapsed_ms integer,
  p_requested_xp integer
) RETURNS TABLE(completed_session_id uuid, was_newly_completed boolean, xp_granted integer)
LANGUAGE plpgsql AS $$
DECLARE
  v_session study_sessions%ROWTYPE;
  v_count integer;
  v_answered integer;
  v_correct integer;
  v_today date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_effective_at timestamptz;
  v_total_today integer;
  v_grant integer;
  v_daily_cap integer := 200;
BEGIN
  IF p_elapsed_ms IS NULL OR p_elapsed_ms < 0 OR
     p_requested_xp IS NULL OR p_requested_xp < 0 OR p_requested_xp > 200 THEN
    RAISE EXCEPTION 'Invalid completion metrics';
  END IF;
  -- Row lock serializes all attempts to complete this particular session.
  IF NOT EXISTS (SELECT 1 FROM users u
                 WHERE u.id = p_actor_user_id AND u.status = 'ACTIVE') THEN
    RAISE EXCEPTION 'Only active users can complete a session';
  END IF;
  SELECT * INTO v_session FROM study_sessions s
    WHERE s.id = p_session_id AND s.user_id = p_actor_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found or not owned by user'; END IF;
  IF v_session.status = 'COMPLETED' THEN
    RETURN QUERY SELECT p_session_id, false,
      COALESCE((SELECT x.delta FROM xp_events x
                WHERE x.study_session_id = p_session_id), 0);
    RETURN;
  END IF;
  IF v_session.status <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'Only an in-progress session may be completed';
  END IF;

  SELECT count(*)::integer,
         count(a.id)::integer,
         count(*) FILTER (WHERE a.is_correct = true OR
           (a.is_correct IS NULL AND a.recall_rating IN ('GOOD','EASY')))::integer
  INTO v_count, v_answered, v_correct
    FROM study_session_items i LEFT JOIN study_answers a ON a.session_item_id = i.id
    WHERE i.session_id = p_session_id;
  IF v_count = 0 OR v_session.item_count <> v_count OR v_answered <> v_count THEN
    RAISE EXCEPTION 'Session items must all be answered before completion';
  END IF;

  -- Serialize XP cap/streak and session counter for this user (including
  -- completions of DIFFERENT sessions concurrently).
  -- Lock order: session row first, then user_stats; service must follow it.
  INSERT INTO user_stats(user_id, updated_at) VALUES(p_actor_user_id, clock_timestamp())
    ON CONFLICT (user_id) DO NOTHING;
  PERFORM 1 FROM user_stats WHERE user_id = p_actor_user_id FOR UPDATE;

  -- now() is the TRANSACTION start timestamp and can be stale after waiting
  -- on user_stats. Capture one wall-clock timestamp only AFTER the lock.
  v_effective_at := clock_timestamp();
  v_today := (v_effective_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_day_start := (v_today::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');
  v_day_end := ((v_today + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');

  UPDATE study_sessions s SET status = 'COMPLETED', completed_at = v_effective_at,
    elapsed_ms = p_elapsed_ms, correct_count = v_correct, updated_at = v_effective_at
    WHERE s.id = p_session_id AND s.user_id = p_actor_user_id
      AND s.status = 'IN_PROGRESS';
  IF NOT FOUND THEN RAISE EXCEPTION 'Session transition was lost'; END IF;
  SELECT COALESCE(sum(x.delta), 0)::integer INTO v_total_today
    FROM xp_events x WHERE x.user_id = p_actor_user_id
      AND x.source = 'STUDY_SESSION'
      AND x.occurred_at >= v_day_start
      AND x.occurred_at < v_day_end;
  v_grant := LEAST(p_requested_xp, GREATEST(0, v_daily_cap - v_total_today));
  IF v_grant > 0 THEN
    INSERT INTO xp_events (id, user_id, source, study_session_id, delta, occurred_at)
      VALUES (gen_random_uuid(), p_actor_user_id, 'STUDY_SESSION', p_session_id,
        v_grant, v_effective_at);
  END IF;

  INSERT INTO user_daily_activity
    (user_id, activity_date, qualifying_sessions, qualifying_review_count,
     first_qualified_at, last_qualified_at)
    VALUES (p_actor_user_id, v_today, 1, 0, v_effective_at, v_effective_at)
    ON CONFLICT (user_id, activity_date) DO UPDATE
    SET qualifying_sessions = user_daily_activity.qualifying_sessions + 1,
        first_qualified_at = LEAST(user_daily_activity.first_qualified_at,
                                   EXCLUDED.first_qualified_at),
        last_qualified_at = GREATEST(user_daily_activity.last_qualified_at,
                                    EXCLUDED.last_qualified_at);

  UPDATE user_stats SET
    xp_total = xp_total + v_grant,
    completed_sessions = completed_sessions + 1,
    current_streak = CASE
      WHEN last_qualified_date >= v_today THEN current_streak
      WHEN last_qualified_date = v_today - 1 THEN current_streak + 1
      ELSE 1 END,
    longest_streak = GREATEST(longest_streak,
      CASE WHEN last_qualified_date >= v_today THEN current_streak
           WHEN last_qualified_date = v_today - 1 THEN current_streak + 1
           ELSE 1 END),
    last_qualified_date = GREATEST(last_qualified_date, v_today),
    updated_at = v_effective_at
  WHERE user_id = p_actor_user_id;
  RETURN QUERY SELECT p_session_id, true, v_grant;
END; $$;

-- DB migration owner must explicitly grant EXECUTE on these workflows only
-- to the trusted application DB role, not to an untrusted/public SQL user.
REVOKE ALL ON FUNCTION vocabstudy_copy_sense_for_owner(uuid,uuid,"VocabularyVisibility",boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_add_sense_to_user_deck(uuid,uuid,uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_publish_deck_copy(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_republish_deck_copy(uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_transfer_official_deck(uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION vocabstudy_complete_study_session(uuid,uuid,integer,integer) FROM PUBLIC;

-- 4. Administrative account deletion: anonymize instead of DELETE.
-- Must be called by a trusted backend workflow in a transaction.
--
-- Retention policy (reflect it in the privacy policy):
--   Cleared or removed: credentials, sessions, OTP challenges, OAuth links, preferences, personal notes,
--     deck and folder titles/descriptions/covers, entry source notes, free text of closed reports,
--     deck titles snapshotted in study sessions.
--   Taken out of public view: the user's decks become PRIVATE and archived; the user's vocabulary entries
--     are archived and made PRIVATE unless another owner's deck still references them.
--   Kept (pseudonymous, attached to the 'Deleted user' record): study history, SRS progress, XP,
--     review logs, and the text of vocabulary entries/senses/examples the user wrote.
--   Full erasure of the kept rows (e.g. a legal erasure request) needs a separate, audited purge workflow.
CREATE OR REPLACE FUNCTION vocabstudy_anonymize_user(p_user_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  original_email text;
BEGIN
  SELECT email INTO original_email FROM users WHERE id = p_user_id FOR UPDATE;
  IF original_email IS NULL THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  -- If the user owns official decks, reassign them in a separate admin workflow first.
  IF EXISTS (SELECT 1 FROM decks d WHERE d.owner_user_id = p_user_id AND d.kind = 'OFFICIAL') THEN
    RAISE EXCEPTION 'Transfer OFFICIAL decks before anonymizing this account';
  END IF;

  UPDATE auth_sessions SET
      revoked_at = COALESCE(revoked_at, now()),
      ip_address = NULL,
      user_agent = NULL
    WHERE user_id = p_user_id;
  DELETE FROM auth_challenges WHERE user_id = p_user_id OR lower(target_email) = lower(original_email);
  DELETE FROM oauth_accounts WHERE user_id = p_user_id;
  DELETE FROM user_preferences WHERE user_id = p_user_id;
  UPDATE user_vocabulary SET personal_note = NULL WHERE user_id = p_user_id;

  -- User-authored content: strip free text and remove it from public view.
  UPDATE decks SET
      title = 'Deleted deck',
      description = NULL,
      cover_url = NULL,
      visibility = 'PRIVATE',
      archived_at = COALESCE(archived_at, now()),
      updated_at = now()
    WHERE owner_user_id = p_user_id;
  UPDATE deck_folders SET name = 'Deleted folder', updated_at = now()
    WHERE owner_user_id = p_user_id;
  UPDATE study_sessions SET deck_title_snapshot = 'Deleted deck'
    WHERE user_id = p_user_id AND deck_title_snapshot IS NOT NULL;
  UPDATE content_reports SET details = NULL
    WHERE reporter_id = p_user_id AND status IN ('RESOLVED', 'REJECTED');

  -- Archive first (frees the partial unique indexes), then hide from public use when safe.
  UPDATE vocabulary_entries SET
      source_note = NULL,
      archived_at = COALESCE(archived_at, now()),
      updated_at = now()
    WHERE owner_user_id = p_user_id;
  UPDATE vocabulary_entries ve SET visibility = 'PRIVATE'
    WHERE ve.owner_user_id = p_user_id AND ve.visibility = 'PUBLIC'
      AND NOT EXISTS (
        SELECT 1 FROM vocabulary_senses vs
        JOIN deck_items di ON di.sense_id = vs.id
        JOIN decks d ON d.id = di.deck_id
        WHERE vs.entry_id = ve.id AND d.owner_user_id <> p_user_id
      );

  UPDATE users SET
    email = 'deleted+' || p_user_id::text || '@vocabstudy.invalid',
    display_name = 'Deleted user',
    password_hash = NULL,
    avatar_url = NULL,
    email_verified_at = NULL,
    status = 'DELETED',
    deleted_at = COALESCE(deleted_at, now()),
    updated_at = now()
  WHERE id = p_user_id;
END; $$;

-- Restrict direct execution: application DB role must explicitly receive EXECUTE.
REVOKE ALL ON FUNCTION vocabstudy_anonymize_user(uuid) FROM PUBLIC;

