import { randomInt } from 'node:crypto';
import type { RecallRating, StudyMode, StudySource } from '../../../generated/prisma/enums';

export const LEARNING_DEFAULT_SESSION_LIMIT = 20;
export const LEARNING_MAX_SESSION_LIMIT = 50;
export const LEARNING_MAX_SESSION_XP = 200;
export const LEARNING_MAX_ELAPSED_MS = 86_400_000; // 24 hours cap for server elapsedMs
export const LEARNING_MAX_TYPING_LENGTH = 200;
export const MATCHING_MAX_BOARD_SIZE = 6;
export const QUIZ_TARGET_OPTIONS = 4;

export interface LearningSenseExample {
  sentenceEn: string;
  translationVi: string | null;
}

export interface LearningSenseCandidate {
  senseId: string;
  entryId: string;
  term: string;
  normalizedTerm: string;
  language: string;
  ipa: string | null;
  audioUrl: string | null;
  partOfSpeech: string | null;
  meaningVi: string | null;
  definitionEn: string | null;
  synonyms: string[];
  antonyms: string[];
  examples: LearningSenseExample[];
}

export interface LearningDistractorCandidate {
  senseId: string;
  term: string;
  normalizedTerm: string;
  meaningVi: string | null;
  definitionEn: string | null;
}

export interface ChoiceOption {
  id: string;
  label: string;
}

export interface MatchingRightCard {
  matchId: string;
  meaning: string;
}

export type StudyPromptSnapshot =
  | {
      kind: 'FLASHCARD';
      front: {
        term: string;
        language: string;
        ipa: string | null;
        audioUrl: string | null;
      };
      back: {
        partOfSpeech: string | null;
        meaningVi: string | null;
        definitionEn: string | null;
        synonyms: string[];
        antonyms: string[];
        examples: LearningSenseExample[];
      };
    }
  | {
      kind: 'QUIZ';
      prompt: {
        term: string;
        language: string;
        ipa: string | null;
        partOfSpeech: string | null;
        audioUrl: string | null;
      };
      options: ChoiceOption[];
    }
  | {
      kind: 'LISTENING';
      audioUrl: string | null;
      audioAvailable: boolean;
      language: string;
      partOfSpeech: string | null;
      fallbackHint: {
        meaningVi: string | null;
        definitionEn: string | null;
      } | null;
      options: ChoiceOption[];
    }
  | {
      kind: 'TYPING';
      prompt: {
        meaningVi: string | null;
        definitionEn: string | null;
        partOfSpeech: string | null;
        language: string;
        hintLength: number;
        firstLetterHint: string | null;
      };
    }
  | {
      kind: 'MATCHING';
      boardIndex: number;
      leftCard: {
        term: string;
        language: string;
        partOfSpeech: string | null;
      };
      boardRightCards: MatchingRightCard[];
    };

export type StudyAnswerSpec =
  | {
      kind: 'FLASHCARD';
      expectedTerm: string;
      expectedMeaning: string;
    }
  | {
      kind: 'QUIZ';
      correctOptionId: string;
      correctLabel: string;
      expectedTerm: string;
    }
  | {
      kind: 'LISTENING';
      correctOptionId: string;
      expectedTerm: string;
      ipa: string | null;
      meaningVi: string | null;
      definitionEn: string | null;
    }
  | {
      kind: 'TYPING';
      expectedTerm: string;
      normalizedExpected: string;
      acceptedNormalized: string[];
      ipa: string | null;
    }
  | {
      kind: 'MATCHING';
      correctMatchId: string;
      expectedTerm: string;
      expectedMeaning: string;
    };

export interface GeneratedStudyItem {
  senseId: string;
  position: number;
  promptSnapshot: StudyPromptSnapshot;
  answerSpec: StudyAnswerSpec;
}

export type TypingFeedbackCode = 'EXACT' | 'NEAR_MISS_SPELLING' | 'INCORRECT';

export interface GradeAnswerResult {
  isCorrect: boolean | null;
  recallRating: RecallRating | null;
  canonicalSubmittedAnswer: Record<string, unknown> | null;
  feedbackCode?: TypingFeedbackCode;
}

/**
 * Cryptographically unbiased Fisher-Yates shuffle (accepts custom randomInt for deterministic tests).
 */
export function shuffleArray<T>(
  items: readonly T[],
  rng: (maxExclusive: number) => number = (max) => randomInt(max),
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = rng(i + 1);
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

export function getPrimaryMeaningLabel(candidate: {
  meaningVi: string | null;
  definitionEn: string | null;
}): string {
  const vi = candidate.meaningVi?.trim();
  if (vi && vi.length > 0) {
    return vi;
  }
  const en = candidate.definitionEn?.trim();
  if (en && en.length > 0) {
    return en;
  }
  return '';
}

/**
 * Normalizes a typed English vocabulary answer per PRD Section 8.5:
 * - Trims surrounding whitespace
 * - Lowercases
 * - Normalizes curly quotes/apostrophes and unicode dashes
 * - Collapses repeated internal whitespace
 * - Strips trailing sentence punctuation (. ! ?)
 * Spelling errors are NOT forgiven — exact normalized equality is required.
 */
export function normalizeTypingInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/g, '')
    .trim();
}

/**
 * Masks occurrences of the target term inside an English definition so TYPING prompts
 * and LISTENING fallback hints never accidentally leak the answer verbatim.
 * Uses Unicode word-character lookarounds (`[\p{L}\p{N}_]`) instead of `\b` so terms
 * starting/ending with punctuation or symbols (e.g. `C++`, `.NET`, `A+`) are masked reliably.
 */
export function maskTermInDefinition(definitionEn: string | null, term: string): string | null {
  if (!definitionEn) {
    return null;
  }
  const trimmedTerm = term.trim();
  if (!trimmedTerm) {
    return definitionEn;
  }
  const escaped = trimmedTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'giu');
  return definitionEn.replace(pattern, '_____');
}

/**
 * Standard Levenshtein edit distance (used strictly for feedback metadata on TYPING,
 * never to forgive spelling errors).
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (a.length === 0) {
    return b.length;
  }
  if (b.length === 0) {
    return a.length;
  }

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }

  return prev[b.length];
}

/**
 * Selects strictly unambiguous senses for MATCHING mode (PRD 8.6):
 * no two selected senses may share the same normalizedTerm OR normalized meaning label.
 */
export function selectUnambiguousMatchingSenses(
  candidates: readonly LearningSenseCandidate[],
  limit: number,
): LearningSenseCandidate[] {
  const selected: LearningSenseCandidate[] = [];
  const usedTerms = new Set<string>();
  const usedMeanings = new Set<string>();

  for (const candidate of candidates) {
    const termKey = candidate.normalizedTerm.trim().toLowerCase();
    const meaningKey = getPrimaryMeaningLabel(candidate).toLowerCase();
    if (!termKey || !meaningKey) {
      continue;
    }
    if (usedTerms.has(termKey) || usedMeanings.has(meaningKey)) {
      continue;
    }
    usedTerms.add(termKey);
    usedMeanings.add(meaningKey);
    selected.push(candidate);
    if (selected.length >= limit) {
      break;
    }
  }

  return selected;
}

/**
 * Partitions N >= 2 matching items into boards of size [2..MATCHING_MAX_BOARD_SIZE]
 * so a trailing 1-card board can NEVER occur (e.g., 7 -> [4, 3], 13 -> [6, 4, 3]).
 */
export function partitionMatchingBoardSizes(total: number): number[] {
  if (total < 2) {
    return [];
  }
  const sizes: number[] = [];
  let remaining = total;

  while (remaining > 0) {
    if (remaining <= MATCHING_MAX_BOARD_SIZE) {
      sizes.push(remaining);
      break;
    }
    if (remaining === MATCHING_MAX_BOARD_SIZE + 1) {
      // Split 7 into 4 + 3 instead of 6 + 1
      sizes.push(4, 3);
      break;
    }
    sizes.push(MATCHING_MAX_BOARD_SIZE);
    remaining -= MATCHING_MAX_BOARD_SIZE;
  }

  return sizes;
}

/**
 * Generates sanitized `promptSnapshot` and secret `answerSpec` records for all 5 study modes.
 */
export function generateStudySessionItems(params: {
  mode: StudyMode;
  selectedSenses: readonly LearningSenseCandidate[];
  distractorPool: readonly LearningDistractorCandidate[];
  rng?: (maxExclusive: number) => number;
}): GeneratedStudyItem[] {
  const { mode, selectedSenses, distractorPool, rng } = params;

  if (mode === 'FLASHCARD') {
    return selectedSenses.map((sense, idx) => ({
      senseId: sense.senseId,
      position: idx + 1,
      promptSnapshot: {
        kind: 'FLASHCARD',
        front: {
          term: sense.term,
          language: sense.language,
          ipa: sense.ipa,
          audioUrl: sense.audioUrl,
        },
        back: {
          partOfSpeech: sense.partOfSpeech,
          meaningVi: sense.meaningVi,
          definitionEn: sense.definitionEn,
          synonyms: sense.synonyms,
          antonyms: sense.antonyms,
          examples: sense.examples,
        },
      },
      answerSpec: {
        kind: 'FLASHCARD',
        expectedTerm: sense.term,
        expectedMeaning: getPrimaryMeaningLabel(sense),
      },
    }));
  }

  if (mode === 'QUIZ') {
    return selectedSenses.map((sense, idx) => {
      const correctLabel = getPrimaryMeaningLabel(sense);
      const usedLabels = new Set<string>([correctLabel.toLowerCase()]);
      const distractorLabels: string[] = [];

      const shuffledPool = shuffleArray(distractorPool, rng);
      for (const d of shuffledPool) {
        if (d.senseId === sense.senseId) {
          continue;
        }
        const label = getPrimaryMeaningLabel(d);
        const key = label.toLowerCase();
        if (!label || usedLabels.has(key)) {
          continue;
        }
        usedLabels.add(key);
        distractorLabels.push(label);
        if (distractorLabels.length >= QUIZ_TARGET_OPTIONS - 1) {
          break;
        }
      }

      const rawOptions = shuffleArray(
        [
          { label: correctLabel, isTarget: true },
          ...distractorLabels.map((label) => ({ label, isTarget: false })),
        ],
        rng,
      );

      let correctOptionId = 'opt_1';
      const options: ChoiceOption[] = rawOptions.map((opt, optIdx) => {
        const id = `opt_${optIdx + 1}`;
        if (opt.isTarget) {
          correctOptionId = id;
        }
        return { id, label: opt.label };
      });

      return {
        senseId: sense.senseId,
        position: idx + 1,
        promptSnapshot: {
          kind: 'QUIZ',
          prompt: {
            term: sense.term,
            language: sense.language,
            ipa: sense.ipa,
            partOfSpeech: sense.partOfSpeech,
            audioUrl: sense.audioUrl,
          },
          options,
        },
        answerSpec: {
          kind: 'QUIZ',
          correctOptionId,
          correctLabel,
          expectedTerm: sense.term,
        },
      };
    });
  }

  if (mode === 'LISTENING') {
    return selectedSenses.map((sense, idx) => {
      const usedTerms = new Set<string>([sense.normalizedTerm.toLowerCase()]);
      const distractorTerms: string[] = [];

      const shuffledPool = shuffleArray(distractorPool, rng);
      for (const d of shuffledPool) {
        if (d.senseId === sense.senseId) {
          continue;
        }
        const termText = d.term.trim();
        const key = d.normalizedTerm.toLowerCase();
        if (!termText || usedTerms.has(key)) {
          continue;
        }
        usedTerms.add(key);
        distractorTerms.push(termText);
        if (distractorTerms.length >= QUIZ_TARGET_OPTIONS - 1) {
          break;
        }
      }

      const rawOptions = shuffleArray(
        [
          { label: sense.term, isTarget: true },
          ...distractorTerms.map((label) => ({ label, isTarget: false })),
        ],
        rng,
      );

      let correctOptionId = 'opt_1';
      const options: ChoiceOption[] = rawOptions.map((opt, optIdx) => {
        const id = `opt_${optIdx + 1}`;
        if (opt.isTarget) {
          correctOptionId = id;
        }
        return { id, label: opt.label };
      });

      const audioAvailable = Boolean(sense.audioUrl && sense.audioUrl.trim().length > 0);

      return {
        senseId: sense.senseId,
        position: idx + 1,
        promptSnapshot: {
          kind: 'LISTENING',
          audioUrl: audioAvailable ? sense.audioUrl : null,
          audioAvailable,
          language: sense.language,
          partOfSpeech: sense.partOfSpeech,
          // When audio is unavailable (PRD 8.4), provide meaning hint without leaking the English answer.
          fallbackHint: audioAvailable
            ? null
            : {
                meaningVi: sense.meaningVi,
                definitionEn: maskTermInDefinition(sense.definitionEn, sense.term),
              },
          options,
        },
        answerSpec: {
          kind: 'LISTENING',
          correctOptionId,
          expectedTerm: sense.term,
          ipa: sense.ipa,
          meaningVi: sense.meaningVi,
          definitionEn: sense.definitionEn,
        },
      };
    });
  }

  if (mode === 'TYPING') {
    return selectedSenses.map((sense, idx) => {
      const normalizedExpected = normalizeTypingInput(sense.term);
      const trimmedTerm = sense.term.trim();
      return {
        senseId: sense.senseId,
        position: idx + 1,
        promptSnapshot: {
          kind: 'TYPING',
          prompt: {
            meaningVi: sense.meaningVi,
            definitionEn: maskTermInDefinition(sense.definitionEn, sense.term),
            partOfSpeech: sense.partOfSpeech,
            language: sense.language,
            hintLength: trimmedTerm.length,
            firstLetterHint: trimmedTerm.length > 0 ? trimmedTerm[0].toLowerCase() : null,
          },
        },
        answerSpec: {
          kind: 'TYPING',
          expectedTerm: sense.term,
          normalizedExpected,
          acceptedNormalized: [normalizedExpected],
          ipa: sense.ipa,
        },
      };
    });
  }

  // MATCHING
  const boardSizes = partitionMatchingBoardSizes(selectedSenses.length);
  const items: GeneratedStudyItem[] = [];
  let cursor = 0;

  for (let bIdx = 0; bIdx < boardSizes.length; bIdx += 1) {
    const boardSize = boardSizes[bIdx];
    const boardNumber = bIdx + 1;
    const boardSlice = selectedSenses.slice(cursor, cursor + boardSize);
    cursor += boardSize;

    const shuffledRight = shuffleArray(
      boardSlice.map((sense) => ({
        senseId: sense.senseId,
        meaning: getPrimaryMeaningLabel(sense),
      })),
      rng,
    );

    const matchIdBySenseId = new Map<string, string>();
    const boardRightCards: MatchingRightCard[] = shuffledRight.map((entry, rIdx) => {
      const matchId = `m_${boardNumber}_${rIdx + 1}`;
      matchIdBySenseId.set(entry.senseId, matchId);
      return { matchId, meaning: entry.meaning };
    });

    const shuffledLeft = shuffleArray(boardSlice, rng);
    for (const sense of shuffledLeft) {
      const correctMatchId = matchIdBySenseId.get(sense.senseId)!;
      items.push({
        senseId: sense.senseId,
        position: items.length + 1,
        promptSnapshot: {
          kind: 'MATCHING',
          boardIndex: boardNumber,
          leftCard: {
            term: sense.term,
            language: sense.language,
            partOfSpeech: sense.partOfSpeech,
          },
          boardRightCards,
        },
        answerSpec: {
          kind: 'MATCHING',
          correctMatchId,
          expectedTerm: sense.term,
          expectedMeaning: getPrimaryMeaningLabel(sense),
        },
      });
    }
  }

  return items;
}

/**
 * Pure server-side answer grader for objective modes (`QUIZ`, `LISTENING`, `TYPING`, `MATCHING`).
 * Returns `{ ok: true, result }` or `{ ok: false, error }` for invalid input shapes.
 */
export function gradeObjectiveAnswer(params: {
  mode: Exclude<StudyMode, 'FLASHCARD'>;
  source: StudySource;
  promptSnapshot: StudyPromptSnapshot;
  answerSpec: StudyAnswerSpec;
  submittedAnswer: unknown;
}): { ok: true; result: GradeAnswerResult } | { ok: false; error: string } {
  const { mode, source, promptSnapshot, answerSpec, submittedAnswer } = params;

  if (!submittedAnswer || typeof submittedAnswer !== 'object' || Array.isArray(submittedAnswer)) {
    return { ok: false, error: 'submittedAnswer phải là một JSON object hợp lệ' };
  }

  const body = submittedAnswer as Record<string, unknown>;

  if (mode === 'QUIZ') {
    if (promptSnapshot.kind !== 'QUIZ' || answerSpec.kind !== 'QUIZ') {
      return { ok: false, error: 'Dữ liệu câu hỏi QUIZ không nhất quán' };
    }
    const selectedOptionId =
      typeof body.selectedOptionId === 'string' ? body.selectedOptionId.trim() : '';
    if (!selectedOptionId) {
      return { ok: false, error: 'Chế độ QUIZ yêu cầu submittedAnswer.selectedOptionId' };
    }
    const validIds = new Set(promptSnapshot.options.map((opt) => opt.id));
    if (!validIds.has(selectedOptionId)) {
      return { ok: false, error: 'selectedOptionId không thuộc danh sách lựa chọn của câu hỏi' };
    }
    const isCorrect = selectedOptionId === answerSpec.correctOptionId;
    return {
      ok: true,
      result: {
        isCorrect,
        recallRating: source === 'DAILY_REVIEW' ? (isCorrect ? 'GOOD' : 'AGAIN') : null,
        canonicalSubmittedAnswer: { selectedOptionId },
      },
    };
  }

  if (mode === 'LISTENING') {
    if (promptSnapshot.kind !== 'LISTENING' || answerSpec.kind !== 'LISTENING') {
      return { ok: false, error: 'Dữ liệu câu hỏi LISTENING không nhất quán' };
    }
    const selectedOptionId =
      typeof body.selectedOptionId === 'string' ? body.selectedOptionId.trim() : '';
    if (!selectedOptionId) {
      return { ok: false, error: 'Chế độ LISTENING yêu cầu submittedAnswer.selectedOptionId' };
    }
    const validIds = new Set(promptSnapshot.options.map((opt) => opt.id));
    if (!validIds.has(selectedOptionId)) {
      return { ok: false, error: 'selectedOptionId không thuộc danh sách lựa chọn của câu hỏi' };
    }
    const isCorrect = selectedOptionId === answerSpec.correctOptionId;
    return {
      ok: true,
      result: {
        isCorrect,
        recallRating: source === 'DAILY_REVIEW' ? (isCorrect ? 'GOOD' : 'AGAIN') : null,
        canonicalSubmittedAnswer: { selectedOptionId },
      },
    };
  }

  if (mode === 'TYPING') {
    if (promptSnapshot.kind !== 'TYPING' || answerSpec.kind !== 'TYPING') {
      return { ok: false, error: 'Dữ liệu câu hỏi TYPING không nhất quán' };
    }
    const rawText = typeof body.text === 'string' ? body.text : '';
    const trimmed = rawText.trim();
    if (!trimmed) {
      return { ok: false, error: 'Chế độ TYPING yêu cầu submittedAnswer.text không được để trống' };
    }
    if (trimmed.length > LEARNING_MAX_TYPING_LENGTH) {
      return {
        ok: false,
        error: `submittedAnswer.text không được vượt quá ${LEARNING_MAX_TYPING_LENGTH} ký tự`,
      };
    }

    const normalized = normalizeTypingInput(trimmed);
    const isCorrect = answerSpec.acceptedNormalized.includes(normalized);
    let feedbackCode: TypingFeedbackCode = 'INCORRECT';
    if (isCorrect) {
      feedbackCode = 'EXACT';
    } else if (
      answerSpec.normalizedExpected.length >= 4 &&
      levenshteinDistance(normalized, answerSpec.normalizedExpected) === 1
    ) {
      feedbackCode = 'NEAR_MISS_SPELLING';
    }

    return {
      ok: true,
      result: {
        isCorrect,
        recallRating: source === 'DAILY_REVIEW' ? (isCorrect ? 'GOOD' : 'AGAIN') : null,
        canonicalSubmittedAnswer: { text: trimmed, normalized },
        feedbackCode,
      },
    };
  }

  // MATCHING
  if (promptSnapshot.kind !== 'MATCHING' || answerSpec.kind !== 'MATCHING') {
    return { ok: false, error: 'Dữ liệu câu hỏi MATCHING không nhất quán' };
  }
  const selectedMatchId =
    typeof body.selectedMatchId === 'string' ? body.selectedMatchId.trim() : '';
  if (!selectedMatchId) {
    return { ok: false, error: 'Chế độ MATCHING yêu cầu submittedAnswer.selectedMatchId' };
  }
  const validMatchIds = new Set(promptSnapshot.boardRightCards.map((card) => card.matchId));
  if (!validMatchIds.has(selectedMatchId)) {
    return { ok: false, error: 'selectedMatchId không thuộc danh sách thẻ ghép của bảng hiện tại' };
  }
  const isCorrect = selectedMatchId === answerSpec.correctMatchId;
  return {
    ok: true,
    result: {
      isCorrect,
      recallRating: source === 'DAILY_REVIEW' ? (isCorrect ? 'GOOD' : 'AGAIN') : null,
      canonicalSubmittedAnswer: { selectedMatchId },
    },
  };
}

/**
 * Deterministic server-side session XP calculation (clamped to [0, 200] to satisfy
 * `vocabstudy_complete_study_session` per-session & daily 200 XP cap).
 * - Base completion bonus: 10 XP
 * - Per correct answer: +2 XP
 * - Perfect score bonus (>= 3 items, 100% correct): +5 XP
 * - DAILY_REVIEW SRS bonus (at least 1 correct): +5 XP
 */
export function calculateServerSessionXp(params: {
  source: StudySource;
  itemCount: number;
  correctCount: number;
}): number {
  const safeItems = Math.max(0, Math.floor(params.itemCount));
  const safeCorrect = Math.min(safeItems, Math.max(0, Math.floor(params.correctCount)));
  if (safeItems === 0) {
    return 0;
  }

  let xp = 10 + safeCorrect * 2;
  if (safeItems >= 3 && safeCorrect === safeItems) {
    xp += 5;
  }
  if (params.source === 'DAILY_REVIEW' && safeCorrect > 0) {
    xp += 5;
  }

  return Math.min(LEARNING_MAX_SESSION_XP, Math.max(0, xp));
}

export function isAnswerCountedCorrect(answer: {
  isCorrect: boolean | null;
  recallRating: RecallRating | null;
}): boolean {
  if (answer.isCorrect !== null) {
    return answer.isCorrect;
  }
  return answer.recallRating === 'GOOD' || answer.recallRating === 'EASY';
}
