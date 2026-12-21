import type {
  RecallRating,
  SrsState,
  StudyMode,
  StudySource,
} from '../../../generated/prisma/enums';

export const SM2_DEFAULT_EASE_FACTOR = 2.5;
export const SM2_MIN_EASE_FACTOR = 1.3;
export const SM2_MAX_EASE_FACTOR = 99.99; // Matches PostgreSQL DECIMAL(4, 2) ceiling
export const SM2_MAX_INTERVAL_DAYS = 36_500; // ~100 years, guards INT4 & Date overflow
export const SM2_MASTERED_MIN_REPETITIONS = 4;
export const SM2_MASTERED_MIN_INTERVAL_DAYS = 21;
export const SM2_MASTERED_MIN_EASE_FACTOR = 2.0;

const MS_PER_DAY = 86_400_000;

export const RECALL_RATING_QUALITY: Record<RecallRating, number> = {
  AGAIN: 0,
  HARD: 3,
  GOOD: 4,
  EASY: 5,
};

export interface Sm2ProgressInput {
  state: SrsState;
  repetitionCount: number;
  intervalDays: number;
  easeFactor: number;
  reviewCount: number;
  lapseCount: number;
}

export interface Sm2ProgressOutput {
  state: SrsState;
  repetitionCount: number;
  intervalDays: number;
  easeFactor: number;
  dueAt: Date;
  lastReviewedAt: Date;
  reviewCount: number;
  lapseCount: number;
}

export function roundTo2Decimals(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Maps objective quiz/listening/typing/matching correctness in DAILY_REVIEW sessions
 * to SM-2 RecallRating per API_SPEC.md Section 3.9.
 */
export function mapCorrectnessToRecallRating(isCorrect: boolean): RecallRating {
  return isCorrect ? 'GOOD' : 'AGAIN';
}

/**
 * Determines whether a study session is allowed to update SRS progress & append ReviewLog
 * per API_SPEC.md Sections 3.8 & 3.9:
 * - DAILY_REVIEW + any mode -> true
 * - DECK + FLASHCARD -> true
 * - DECK + QUIZ | LISTENING | TYPING | MATCHING -> false (pure practice only)
 */
export function isSessionEligibleForSrs(source: StudySource, mode: StudyMode): boolean {
  return source === 'DAILY_REVIEW' || mode === 'FLASHCARD';
}

/**
 * Computes the next SM-2 Ease Factor per API_SPEC.md Section 3.9:
 * EF' = clamp(round2(EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))), 1.30, 99.99)
 */
export function calculateNextEaseFactor(currentEaseFactor: number, rating: RecallRating): number {
  const q = RECALL_RATING_QUALITY[rating];
  const diff = 5 - q;
  const delta = 0.1 - diff * (0.08 + diff * 0.02);
  const rounded = roundTo2Decimals(currentEaseFactor + delta);
  return Math.min(SM2_MAX_EASE_FACTOR, Math.max(SM2_MIN_EASE_FACTOR, rounded));
}

/**
 * Deterministic SM-2 state transition per API_SPEC.md Section 3.9:
 * 1. rating === 'AGAIN' || repetitionCount' < 2 -> LEARNING
 * 2. else if repetitionCount' >= 4 && intervalDays' >= 21 && easeFactor' >= 2.00 -> MASTERED
 * 3. else -> REVIEW
 */
export function determineNextSrsState(params: {
  rating: RecallRating;
  nextRepetitionCount: number;
  nextIntervalDays: number;
  nextEaseFactor: number;
}): SrsState {
  if (params.rating === 'AGAIN' || params.nextRepetitionCount < 2) {
    return 'LEARNING';
  }
  if (
    params.nextRepetitionCount >= SM2_MASTERED_MIN_REPETITIONS &&
    params.nextIntervalDays >= SM2_MASTERED_MIN_INTERVAL_DAYS &&
    params.nextEaseFactor >= SM2_MASTERED_MIN_EASE_FACTOR
  ) {
    return 'MASTERED';
  }
  return 'REVIEW';
}

/**
 * Computes the complete deterministic SM-2 update for one review event.
 */
export function calculateSm2Review(
  current: Sm2ProgressInput,
  rating: RecallRating,
  reviewedAt: Date,
): Sm2ProgressOutput {
  const safeRep = Math.max(0, Math.floor(current.repetitionCount));
  const safeInterval = Math.max(0, Math.floor(current.intervalDays));
  const safeEf = Math.min(
    SM2_MAX_EASE_FACTOR,
    Math.max(
      SM2_MIN_EASE_FACTOR,
      Number.isFinite(current.easeFactor) ? current.easeFactor : SM2_DEFAULT_EASE_FACTOR,
    ),
  );

  const nextEaseFactor = calculateNextEaseFactor(safeEf, rating);
  const nextReviewCount = Math.max(0, Math.floor(current.reviewCount)) + 1;
  const nextLapseCount =
    rating === 'AGAIN'
      ? Math.max(0, Math.floor(current.lapseCount)) + 1
      : Math.max(0, Math.floor(current.lapseCount));
  const nextRepetitionCount = rating === 'AGAIN' ? 0 : safeRep + 1;

  let rawIntervalDays: number;
  if (rating === 'AGAIN') {
    rawIntervalDays = 1;
  } else if (rating === 'HARD') {
    if (safeRep === 0) {
      rawIntervalDays = 1;
    } else if (safeRep === 1) {
      rawIntervalDays = 4;
    } else {
      rawIntervalDays = Math.max(safeInterval + 1, Math.round(safeInterval * 1.2));
    }
  } else if (rating === 'GOOD') {
    if (safeRep === 0) {
      rawIntervalDays = 1;
    } else if (safeRep === 1) {
      rawIntervalDays = 6;
    } else {
      rawIntervalDays = Math.round(safeInterval * nextEaseFactor);
    }
  } else {
    // EASY
    if (safeRep === 0) {
      rawIntervalDays = 4;
    } else if (safeRep === 1) {
      rawIntervalDays = 10;
    } else {
      rawIntervalDays = Math.max(
        Math.round(safeInterval * nextEaseFactor * 1.3),
        Math.round(safeInterval * nextEaseFactor) + 1,
      );
    }
  }

  const nextIntervalDays = Math.min(SM2_MAX_INTERVAL_DAYS, Math.max(1, rawIntervalDays));
  const nextState = determineNextSrsState({
    rating,
    nextRepetitionCount,
    nextIntervalDays,
    nextEaseFactor,
  });

  const dueAt = new Date(reviewedAt.getTime() + nextIntervalDays * MS_PER_DAY);

  return {
    state: nextState,
    repetitionCount: nextRepetitionCount,
    intervalDays: nextIntervalDays,
    easeFactor: nextEaseFactor,
    dueAt,
    lastReviewedAt: new Date(reviewedAt.getTime()),
    reviewCount: nextReviewCount,
    lapseCount: nextLapseCount,
  };
}
