import {
  computeAvailableStudyModes,
  computeRoadmapAggregateProgress,
  computeRoadmapDeckProgress,
  type SenseProgressSnapshot,
} from './roadmap-progress.util';

describe('roadmap-progress.util', () => {
  describe('computeRoadmapDeckProgress', () => {
    it('returns NOT_STARTED and all zeros for an empty deck (N = 0)', () => {
      const result = computeRoadmapDeckProgress([], new Map());
      expect(result).toEqual({
        status: 'NOT_STARTED',
        learnedCount: 0,
        qualifiedCount: 0,
        masteredCount: 0,
        totalCount: 0,
        completionPercent: 0,
      });
    });

    it('returns NOT_STARTED when no senses have progress or all are untouched NEW', () => {
      const progress = new Map<string, SenseProgressSnapshot>([
        ['s1', { state: 'NEW', reviewCount: 0 }],
      ]);
      const result = computeRoadmapDeckProgress(['s1', 's2', 's3'], progress);
      expect(result).toEqual({
        status: 'NOT_STARTED',
        learnedCount: 0,
        qualifiedCount: 0,
        masteredCount: 0,
        totalCount: 3,
        completionPercent: 0,
      });
    });

    it('returns IN_PROGRESS when senses are LEARNING (learnedCount > 0, qualifiedCount = 0)', () => {
      const progress = new Map<string, SenseProgressSnapshot>([
        ['s1', { state: 'LEARNING', reviewCount: 1 }],
        ['s2', { state: 'LEARNING', reviewCount: 2 }],
      ]);
      const result = computeRoadmapDeckProgress(['s1', 's2'], progress);
      expect(result).toEqual({
        status: 'IN_PROGRESS',
        learnedCount: 2,
        qualifiedCount: 0,
        masteredCount: 0,
        totalCount: 2,
        completionPercent: 0,
      });
    });

    it('computes accurate IN_PROGRESS counts across mixed NEW, LEARNING, REVIEW, and MASTERED senses', () => {
      const progress = new Map<string, SenseProgressSnapshot>([
        ['s1', { state: 'MASTERED', reviewCount: 5 }],
        ['s2', { state: 'REVIEW', reviewCount: 2 }],
        ['s3', { state: 'LEARNING', reviewCount: 1 }],
        // s4 has no progress row -> NEW
      ]);
      const result = computeRoadmapDeckProgress(['s1', 's2', 's3', 's4'], progress);
      expect(result).toEqual({
        status: 'IN_PROGRESS',
        learnedCount: 3,
        qualifiedCount: 2,
        masteredCount: 1,
        totalCount: 4,
        completionPercent: 50,
      });
    });

    it('returns COMPLETED when 100% of senses are REVIEW or MASTERED', () => {
      const progress = new Map<string, SenseProgressSnapshot>([
        ['s1', { state: 'REVIEW', reviewCount: 2 }],
        ['s2', { state: 'MASTERED', reviewCount: 6 }],
        ['s3', { state: 'REVIEW', reviewCount: 3 }],
      ]);
      const result = computeRoadmapDeckProgress(['s1', 's2', 's3'], progress);
      expect(result).toEqual({
        status: 'COMPLETED',
        learnedCount: 3,
        qualifiedCount: 3,
        masteredCount: 1,
        totalCount: 3,
        completionPercent: 100,
      });
    });

    it('counts a sense with reviewCount > 0 even if state is NEW as learned (IN_PROGRESS)', () => {
      const progress = new Map<string, SenseProgressSnapshot>([
        ['s1', { state: 'NEW', reviewCount: 1 }],
      ]);
      const result = computeRoadmapDeckProgress(['s1', 's2'], progress);
      expect(result).toEqual({
        status: 'IN_PROGRESS',
        learnedCount: 1,
        qualifiedCount: 0,
        masteredCount: 0,
        totalCount: 2,
        completionPercent: 0,
      });
    });
  });

  describe('computeRoadmapAggregateProgress', () => {
    it('handles empty roadmaps cleanly', () => {
      expect(computeRoadmapAggregateProgress([])).toEqual({
        completedDecks: 0,
        inProgressDecks: 0,
        totalDecks: 0,
        completionPercent: 0,
      });
    });

    it('aggregates completed and in-progress decks with rounded completionPercent', () => {
      expect(computeRoadmapAggregateProgress(['COMPLETED', 'IN_PROGRESS', 'NOT_STARTED'])).toEqual({
        completedDecks: 1,
        inProgressDecks: 1,
        totalDecks: 3,
        completionPercent: 33,
      });

      expect(computeRoadmapAggregateProgress(['COMPLETED', 'COMPLETED'])).toEqual({
        completedDecks: 2,
        inProgressDecks: 0,
        totalDecks: 2,
        completionPercent: 100,
      });
    });
  });

  describe('computeAvailableStudyModes', () => {
    it('returns empty array for an empty deck', () => {
      expect(computeAvailableStudyModes([])).toEqual([]);
    });

    it('omits MATCHING for a single-word deck or when all meanings are identical', () => {
      expect(
        computeAvailableStudyModes([
          { normalizedTerm: 'empirical', meaningVi: 'thực nghiệm', definitionEn: null },
        ]),
      ).toEqual(['FLASHCARD', 'QUIZ', 'LISTENING', 'TYPING']);

      expect(
        computeAvailableStudyModes([
          { normalizedTerm: 'big', meaningVi: 'lớn', definitionEn: null },
          { normalizedTerm: 'large', meaningVi: '  LỚN  ', definitionEn: null },
        ]),
      ).toEqual(['FLASHCARD', 'QUIZ', 'LISTENING', 'TYPING']);
    });

    it('returns all 5 modes when at least 2 distinct terms and meanings exist', () => {
      expect(
        computeAvailableStudyModes([
          { normalizedTerm: 'empirical', meaningVi: 'thực nghiệm', definitionEn: null },
          { normalizedTerm: 'mitigate', meaningVi: null, definitionEn: 'make less severe' },
        ]),
      ).toEqual(['FLASHCARD', 'QUIZ', 'LISTENING', 'TYPING', 'MATCHING']);
    });
  });
});
