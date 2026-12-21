import type { StudyMode } from '../../../generated/prisma/enums';
import {
  calculateNextEaseFactor,
  calculateSm2Review,
  determineNextSrsState,
  isSessionEligibleForSrs,
  mapCorrectnessToRecallRating,
  SM2_DEFAULT_EASE_FACTOR,
  SM2_MAX_EASE_FACTOR,
  SM2_MAX_INTERVAL_DAYS,
  SM2_MIN_EASE_FACTOR,
  type Sm2ProgressInput,
} from './sm2.util';

const BASE_TIME = new Date('2026-12-21T12:00:00.000Z');
const MS_PER_DAY = 86_400_000;

function initialProgress(): Sm2ProgressInput {
  return {
    state: 'NEW',
    repetitionCount: 0,
    intervalDays: 0,
    easeFactor: SM2_DEFAULT_EASE_FACTOR,
    reviewCount: 0,
    lapseCount: 0,
  };
}

describe('sm2.util (API_SPEC.md Section 3.9)', () => {
  describe('calculateNextEaseFactor', () => {
    it('applies exact EF deltas for AGAIN (-0.80), HARD (-0.14), GOOD (0.00), EASY (+0.10)', () => {
      expect(calculateNextEaseFactor(2.5, 'AGAIN')).toBe(1.7);
      expect(calculateNextEaseFactor(2.5, 'HARD')).toBe(2.36);
      expect(calculateNextEaseFactor(2.5, 'GOOD')).toBe(2.5);
      expect(calculateNextEaseFactor(2.5, 'EASY')).toBe(2.6);
    });

    it('clamps EF at floor 1.30 and PostgreSQL DECIMAL(4,2) ceiling 99.99', () => {
      expect(calculateNextEaseFactor(1.5, 'AGAIN')).toBe(SM2_MIN_EASE_FACTOR);
      expect(calculateNextEaseFactor(1.3, 'HARD')).toBe(SM2_MIN_EASE_FACTOR);
      expect(calculateNextEaseFactor(99.95, 'EASY')).toBe(SM2_MAX_EASE_FACTOR);
    });
  });

  describe('mapCorrectnessToRecallRating', () => {
    it('maps true -> GOOD and false -> AGAIN', () => {
      expect(mapCorrectnessToRecallRating(true)).toBe('GOOD');
      expect(mapCorrectnessToRecallRating(false)).toBe('AGAIN');
    });
  });

  describe('isSessionEligibleForSrs', () => {
    const allModes: StudyMode[] = ['FLASHCARD', 'QUIZ', 'LISTENING', 'TYPING', 'MATCHING'];

    it('allows DAILY_REVIEW across all 5 study modes', () => {
      for (const mode of allModes) {
        expect(isSessionEligibleForSrs('DAILY_REVIEW', mode)).toBe(true);
      }
    });

    it('allows DECK only for FLASHCARD and rejects QUIZ/LISTENING/TYPING/MATCHING', () => {
      expect(isSessionEligibleForSrs('DECK', 'FLASHCARD')).toBe(true);
      expect(isSessionEligibleForSrs('DECK', 'QUIZ')).toBe(false);
      expect(isSessionEligibleForSrs('DECK', 'LISTENING')).toBe(false);
      expect(isSessionEligibleForSrs('DECK', 'TYPING')).toBe(false);
      expect(isSessionEligibleForSrs('DECK', 'MATCHING')).toBe(false);
    });
  });

  describe('calculateSm2Review progressions', () => {
    it('follows exact GOOD sequence: 1d (LEARNING) -> 6d (REVIEW) -> 15d (REVIEW) -> 38d (MASTERED)', () => {
      let state = initialProgress();

      const r1 = calculateSm2Review(state, 'GOOD', BASE_TIME);
      expect(r1).toMatchObject({
        state: 'LEARNING',
        repetitionCount: 1,
        intervalDays: 1,
        easeFactor: 2.5,
        reviewCount: 1,
        lapseCount: 0,
      });
      expect(r1.dueAt.getTime()).toBe(BASE_TIME.getTime() + 1 * MS_PER_DAY);

      state = r1;
      const r2 = calculateSm2Review(state, 'GOOD', BASE_TIME);
      expect(r2).toMatchObject({
        state: 'REVIEW',
        repetitionCount: 2,
        intervalDays: 6,
        easeFactor: 2.5,
        reviewCount: 2,
        lapseCount: 0,
      });

      state = r2;
      const r3 = calculateSm2Review(state, 'GOOD', BASE_TIME);
      expect(r3).toMatchObject({
        state: 'REVIEW',
        repetitionCount: 3,
        intervalDays: 15,
        easeFactor: 2.5,
        reviewCount: 3,
        lapseCount: 0,
      });

      state = r3;
      const r4 = calculateSm2Review(state, 'GOOD', BASE_TIME);
      expect(r4).toMatchObject({
        state: 'MASTERED',
        repetitionCount: 4,
        intervalDays: 38,
        easeFactor: 2.5,
        reviewCount: 4,
        lapseCount: 0,
      });
      expect(r4.dueAt.getTime()).toBe(BASE_TIME.getTime() + 38 * MS_PER_DAY);
    });

    it('follows exact EASY sequence and keeps rep=3 with interval>=21 in REVIEW (not MASTERED yet)', () => {
      let state = initialProgress();

      const r1 = calculateSm2Review(state, 'EASY', BASE_TIME);
      expect(r1).toMatchObject({
        state: 'LEARNING',
        repetitionCount: 1,
        intervalDays: 4,
        easeFactor: 2.6,
      });

      state = r1;
      const r2 = calculateSm2Review(state, 'EASY', BASE_TIME);
      expect(r2).toMatchObject({
        state: 'REVIEW',
        repetitionCount: 2,
        intervalDays: 10,
        easeFactor: 2.7,
      });

      state = r2;
      const r3 = calculateSm2Review(state, 'EASY', BASE_TIME);
      // prevInterval=10, EF'=2.80 -> max(round(10*2.8*1.3)=36, round(10*2.8)+1=29) = 36
      expect(r3).toMatchObject({
        state: 'REVIEW', // intervalDays=36 >= 21, but repetitionCount=3 < 4 -> stays REVIEW!
        repetitionCount: 3,
        intervalDays: 36,
        easeFactor: 2.8,
      });

      state = r3;
      const r4 = calculateSm2Review(state, 'EASY', BASE_TIME);
      // prevInterval=36, EF'=2.90 -> max(round(36*2.9*1.3)=136, round(36*2.9)+1=105) = 136
      expect(r4).toMatchObject({
        state: 'MASTERED',
        repetitionCount: 4,
        intervalDays: 136,
        easeFactor: 2.9,
      });
    });

    it('follows exact HARD sequence: 1d -> 4d -> max(prev+1, round(prev*1.2))', () => {
      let state = initialProgress();

      const r1 = calculateSm2Review(state, 'HARD', BASE_TIME);
      expect(r1).toMatchObject({
        state: 'LEARNING',
        repetitionCount: 1,
        intervalDays: 1,
        easeFactor: 2.36,
      });

      state = r1;
      const r2 = calculateSm2Review(state, 'HARD', BASE_TIME);
      expect(r2).toMatchObject({
        state: 'REVIEW',
        repetitionCount: 2,
        intervalDays: 4,
        easeFactor: 2.22,
      });

      state = r2;
      const r3 = calculateSm2Review(state, 'HARD', BASE_TIME);
      // max(4+1=5, round(4*1.2)=5) = 5
      expect(r3).toMatchObject({
        state: 'REVIEW',
        repetitionCount: 3,
        intervalDays: 5,
        easeFactor: 2.08,
      });

      // Verify HARD with prevInterval=20 gives max(21, round(24)) = 24
      const rLarge = calculateSm2Review(
        {
          state: 'REVIEW',
          repetitionCount: 3,
          intervalDays: 20,
          easeFactor: 2.2,
          reviewCount: 3,
          lapseCount: 0,
        },
        'HARD',
        BASE_TIME,
      );
      expect(rLarge).toMatchObject({
        state: 'MASTERED', // rep=4, interval=24 >= 21, EF'=2.06 >= 2.00
        repetitionCount: 4,
        intervalDays: 24,
        easeFactor: 2.06,
      });
    });

    it('keeps state in REVIEW (not MASTERED) when rep>=4 and interval>=21 but EF < 2.00', () => {
      const state = determineNextSrsState({
        rating: 'GOOD',
        nextRepetitionCount: 5,
        nextIntervalDays: 30,
        nextEaseFactor: 1.99,
      });
      expect(state).toBe('REVIEW');
    });

    it('resets MASTERED word back to LEARNING on AGAIN, increments lapseCount, drops EF by 0.80, interval=1d', () => {
      const mastered: Sm2ProgressInput = {
        state: 'MASTERED',
        repetitionCount: 6,
        intervalDays: 45,
        easeFactor: 2.4,
        reviewCount: 6,
        lapseCount: 0,
      };
      const lapsed = calculateSm2Review(mastered, 'AGAIN', BASE_TIME);
      expect(lapsed).toMatchObject({
        state: 'LEARNING',
        repetitionCount: 0,
        intervalDays: 1,
        easeFactor: 1.6,
        reviewCount: 7,
        lapseCount: 1,
      });
      expect(lapsed.dueAt.getTime()).toBe(BASE_TIME.getTime() + 1 * MS_PER_DAY);
    });

    it('caps intervalDays at SM2_MAX_INTERVAL_DAYS to avoid INT4 or Date overflow', () => {
      const huge: Sm2ProgressInput = {
        state: 'MASTERED',
        repetitionCount: 30,
        intervalDays: 30_000,
        easeFactor: 3.0,
        reviewCount: 30,
        lapseCount: 0,
      };
      const result = calculateSm2Review(huge, 'EASY', BASE_TIME);
      expect(result.intervalDays).toBe(SM2_MAX_INTERVAL_DAYS);
      expect(Number.isNaN(result.dueAt.getTime())).toBe(false);
    });
  });
});
