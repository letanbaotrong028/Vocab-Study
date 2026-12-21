import { type SrsState, StudyMode } from '../../../generated/prisma/enums';

export const ROADMAP_DECK_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'] as const;
export type RoadmapDeckStatus = (typeof ROADMAP_DECK_STATUSES)[number];

export interface SenseProgressSnapshot {
  state: SrsState;
  reviewCount: number;
}

export interface RoadmapDeckProgress {
  status: RoadmapDeckStatus;
  learnedCount: number;
  qualifiedCount: number;
  masteredCount: number;
  totalCount: number;
  completionPercent: number;
}

export interface RoadmapAggregateProgress {
  completedDecks: number;
  inProgressDecks: number;
  totalDecks: number;
  completionPercent: number;
}

export const SRS_STATE_SORT_RANK: Record<SrsState, number> = {
  NEW: 0,
  LEARNING: 1,
  REVIEW: 2,
  MASTERED: 3,
};

/**
 * Computes progress for a single OFFICIAL deck inside a roadmap per API_SPEC.md Section 3.7:
 * - learnedCount: senses with reviewCount > 0 or state !== 'NEW'
 * - qualifiedCount: senses with state IN ('REVIEW', 'MASTERED')
 * - NOT_STARTED: totalCount === 0 OR learnedCount === 0
 * - COMPLETED: totalCount > 0 AND qualifiedCount === totalCount
 * - IN_PROGRESS: all other cases (learnedCount > 0 AND qualifiedCount < totalCount)
 */
export function computeRoadmapDeckProgress(
  senseIds: readonly string[],
  progressBySenseId: ReadonlyMap<string, SenseProgressSnapshot>,
): RoadmapDeckProgress {
  const totalCount = senseIds.length;
  if (totalCount === 0) {
    return {
      status: 'NOT_STARTED',
      learnedCount: 0,
      qualifiedCount: 0,
      masteredCount: 0,
      totalCount: 0,
      completionPercent: 0,
    };
  }

  let learnedCount = 0;
  let qualifiedCount = 0;
  let masteredCount = 0;

  for (const senseId of senseIds) {
    const progress = progressBySenseId.get(senseId);
    if (!progress) {
      continue;
    }

    const isQualified = progress.state === 'REVIEW' || progress.state === 'MASTERED';
    const isLearned = isQualified || progress.reviewCount > 0 || progress.state !== 'NEW';

    if (isLearned) {
      learnedCount += 1;
    }
    if (isQualified) {
      qualifiedCount += 1;
    }
    if (progress.state === 'MASTERED') {
      masteredCount += 1;
    }
  }

  let status: RoadmapDeckStatus;
  if (qualifiedCount === totalCount) {
    status = 'COMPLETED';
  } else if (learnedCount === 0) {
    status = 'NOT_STARTED';
  } else {
    status = 'IN_PROGRESS';
  }

  const completionPercent = Math.round((qualifiedCount / totalCount) * 100);

  return {
    status,
    learnedCount,
    qualifiedCount,
    masteredCount,
    totalCount,
    completionPercent,
  };
}

export interface StudyModeItemCandidate {
  normalizedTerm: string;
  meaningVi: string | null;
  definitionEn: string | null;
}

/**
 * Determines which study modes can be launched cleanly for a roadmap deck per PRD Section 8:
 * - Empty deck (0 items): no modes available.
 * - >= 1 item: FLASHCARD, QUIZ, LISTENING (supports audioUrl or browser TTS fallback), TYPING.
 * - MATCHING (PRD 8.6): requires at least 2 distinct normalized terms AND 2 distinct non-empty
 *   meanings/definitions so pairs are never ambiguous or single-card.
 */
export function computeAvailableStudyModes(items: readonly StudyModeItemCandidate[]): StudyMode[] {
  if (items.length === 0) {
    return [];
  }

  const modes: StudyMode[] = [
    StudyMode.FLASHCARD,
    StudyMode.QUIZ,
    StudyMode.LISTENING,
    StudyMode.TYPING,
  ];

  const distinctTerms = new Set<string>();
  const distinctMeanings = new Set<string>();
  for (const item of items) {
    const term = item.normalizedTerm.trim().toLowerCase();
    const label = (item.meaningVi ?? item.definitionEn ?? '').trim().toLowerCase();
    if (term && label) {
      distinctTerms.add(term);
      distinctMeanings.add(label);
    }
  }

  if (distinctTerms.size >= 2 && distinctMeanings.size >= 2) {
    modes.push(StudyMode.MATCHING);
  }

  return modes;
}

/**
 * Aggregates deck statuses into roadmap-level completion metrics.
 */
export function computeRoadmapAggregateProgress(
  deckStatuses: readonly RoadmapDeckStatus[],
): RoadmapAggregateProgress {
  const totalDecks = deckStatuses.length;
  if (totalDecks === 0) {
    return {
      completedDecks: 0,
      inProgressDecks: 0,
      totalDecks: 0,
      completionPercent: 0,
    };
  }

  let completedDecks = 0;
  let inProgressDecks = 0;

  for (const status of deckStatuses) {
    if (status === 'COMPLETED') {
      completedDecks += 1;
    } else if (status === 'IN_PROGRESS') {
      inProgressDecks += 1;
    }
  }

  return {
    completedDecks,
    inProgressDecks,
    totalDecks,
    completionPercent: Math.round((completedDecks / totalDecks) * 100),
  };
}
