import {
  calculateServerSessionXp,
  generateStudySessionItems,
  gradeObjectiveAnswer,
  isAnswerCountedCorrect,
  LEARNING_MAX_SESSION_XP,
  levenshteinDistance,
  maskTermInDefinition,
  normalizeTypingInput,
  partitionMatchingBoardSizes,
  selectUnambiguousMatchingSenses,
  type LearningDistractorCandidate,
  type LearningSenseCandidate,
} from './learning-engine.util';

const deterministicRng = (maxExclusive: number): number => maxExclusive - 1;

function makeSense(
  id: string,
  term: string,
  meaningVi: string,
  overrides?: Partial<LearningSenseCandidate>,
): LearningSenseCandidate {
  return {
    senseId: id,
    entryId: `entry-${id}`,
    term,
    normalizedTerm: term.toLowerCase(),
    language: 'en',
    ipa: `/${term}/`,
    audioUrl: null,
    partOfSpeech: 'noun',
    meaningVi,
    definitionEn: `English definition of ${term}.`,
    synonyms: [],
    antonyms: [],
    examples: [{ sentenceEn: `Use ${term} in context.`, translationVi: `Dùng ${term}.` }],
    ...overrides,
  };
}

describe('learning-engine.util', () => {
  describe('normalizeTypingInput & levenshteinDistance', () => {
    it('normalizes case, whitespace, curly apostrophes, unicode dashes, and trailing punctuation', () => {
      expect(normalizeTypingInput('  Don’t   give—up!  ')).toBe("don't give-up");
      expect(normalizeTypingInput('EMPIRICAL...')).toBe('empirical');
    });

    it('computes exact Levenshtein distance for spelling near-misses', () => {
      expect(levenshteinDistance('empirical', 'empirical')).toBe(0);
      expect(levenshteinDistance('empiricl', 'empirical')).toBe(1);
      expect(levenshteinDistance('emprical', 'empirical')).toBe(1);
      expect(levenshteinDistance('completely', 'empirical')).toBeGreaterThan(2);
    });

    it('masks target term inside definitionEn including punctuation/symbol/Unicode terms (C++, .NET, A+, café)', () => {
      expect(maskTermInDefinition('An empirical study tests empirical data.', 'empirical')).toBe(
        'An _____ study tests _____ data.',
      );
      expect(maskTermInDefinition('Nonempirical data stays intact.', 'empirical')).toBe(
        'Nonempirical data stays intact.',
      );
      expect(maskTermInDefinition('A C++ programmer uses C++ daily.', 'C++')).toBe(
        'A _____ programmer uses _____ daily.',
      );
      expect(maskTermInDefinition('Wrapped in parentheses (C++).', 'C++')).toBe(
        'Wrapped in parentheses (_____).',
      );
      expect(maskTermInDefinition('Build APIs with .NET and .net core.', '.NET')).toBe(
        'Build APIs with _____ and _____ core.',
      );
      expect(maskTermInDefinition('She earned an A+ grade (A+!) not A+B.', 'A+')).toBe(
        'She earned an _____ grade (_____!) not A+B.',
      );
      expect(maskTermInDefinition('A cozy café near the plaza.', 'café')).toBe(
        'A cozy _____ near the plaza.',
      );
    });
  });

  describe('selectUnambiguousMatchingSenses & partitionMatchingBoardSizes', () => {
    it('deduplicates senses with duplicate normalizedTerm OR duplicate meaning', () => {
      const candidates = [
        makeSense('s1', 'empirical', 'dựa trên thực nghiệm'),
        makeSense('s2', 'EMPIRICAL', 'nghĩa khác'),
        makeSense('s3', 'experimental', 'Dựa trên thực nghiệm'),
        makeSense('s4', 'hypothesis', 'giả thuyết'),
      ];
      const selected = selectUnambiguousMatchingSenses(candidates, 10);
      expect(selected.map((s) => s.senseId)).toEqual(['s1', 's4']);
    });

    it('never creates a trailing 1-card board', () => {
      expect(partitionMatchingBoardSizes(1)).toEqual([]);
      expect(partitionMatchingBoardSizes(2)).toEqual([2]);
      expect(partitionMatchingBoardSizes(6)).toEqual([6]);
      expect(partitionMatchingBoardSizes(7)).toEqual([4, 3]);
      expect(partitionMatchingBoardSizes(12)).toEqual([6, 6]);
      expect(partitionMatchingBoardSizes(13)).toEqual([6, 4, 3]);
    });
  });

  describe('generateStudySessionItems & gradeObjectiveAnswer', () => {
    const senses = [
      makeSense('s1', 'empirical', 'dựa trên thực nghiệm', {
        audioUrl: 'https://cdn.example.com/empirical.mp3',
      }),
      makeSense('s2', 'hypothesis', 'giả thuyết nghiên cứu', { audioUrl: null }),
      makeSense('s3', 'curriculum', 'chương trình giảng dạy'),
      makeSense('s4', 'mitigate', 'giảm nhẹ'),
    ];
    const distractors: LearningDistractorCandidate[] = senses.map((s) => ({
      senseId: s.senseId,
      term: s.term,
      normalizedTerm: s.normalizedTerm,
      meaningVi: s.meaningVi,
      definitionEn: s.definitionEn,
    }));

    it('QUIZ: creates 4 distinct options without leaking correctOptionId in promptSnapshot and grades accurately', () => {
      const items = generateStudySessionItems({
        mode: 'QUIZ',
        selectedSenses: senses,
        distractorPool: distractors,
        rng: deterministicRng,
      });

      expect(items).toHaveLength(4);
      const first = items[0];
      expect(first.promptSnapshot.kind).toBe('QUIZ');
      expect(first.answerSpec.kind).toBe('QUIZ');
      if (first.promptSnapshot.kind === 'QUIZ' && first.answerSpec.kind === 'QUIZ') {
        const { correctOptionId } = first.answerSpec;
        expect(first.promptSnapshot.options).toHaveLength(4);
        const uniqueLabels = new Set(first.promptSnapshot.options.map((o) => o.label));
        expect(uniqueLabels.size).toBe(4);
        expect(JSON.stringify(first.promptSnapshot)).not.toContain('correctOptionId');

        const correctGrade = gradeObjectiveAnswer({
          mode: 'QUIZ',
          source: 'DAILY_REVIEW',
          promptSnapshot: first.promptSnapshot,
          answerSpec: first.answerSpec,
          submittedAnswer: { selectedOptionId: correctOptionId },
        });
        expect(correctGrade.ok).toBe(true);
        if (correctGrade.ok) {
          expect(correctGrade.result.isCorrect).toBe(true);
          expect(correctGrade.result.recallRating).toBe('GOOD');
        }

        const wrongOpt = first.promptSnapshot.options.find((o) => o.id !== correctOptionId)!;
        const wrongGrade = gradeObjectiveAnswer({
          mode: 'QUIZ',
          source: 'DECK',
          promptSnapshot: first.promptSnapshot,
          answerSpec: first.answerSpec,
          submittedAnswer: { selectedOptionId: wrongOpt.id },
        });
        expect(wrongGrade.ok).toBe(true);
        if (wrongGrade.ok) {
          expect(wrongGrade.result.isCorrect).toBe(false);
          expect(wrongGrade.result.recallRating).toBeNull();
        }

        const bogusGrade = gradeObjectiveAnswer({
          mode: 'QUIZ',
          source: 'DECK',
          promptSnapshot: first.promptSnapshot,
          answerSpec: first.answerSpec,
          submittedAnswer: { selectedOptionId: 'opt_999' },
        });
        expect(bogusGrade.ok).toBe(false);
      }
    });

    it('LISTENING: hides answer, handles available audio vs null audio fallbackHint cleanly', () => {
      const items = generateStudySessionItems({
        mode: 'LISTENING',
        selectedSenses: [senses[0], senses[1]],
        distractorPool: distractors,
        rng: deterministicRng,
      });

      const withAudio = items[0];
      const withoutAudio = items[1];
      if (
        withAudio.promptSnapshot.kind === 'LISTENING' &&
        withoutAudio.promptSnapshot.kind === 'LISTENING'
      ) {
        expect(withAudio.promptSnapshot.audioAvailable).toBe(true);
        expect(withAudio.promptSnapshot.fallbackHint).toBeNull();

        expect(withoutAudio.promptSnapshot.audioAvailable).toBe(false);
        expect(withoutAudio.promptSnapshot.fallbackHint?.meaningVi).toBe('giả thuyết nghiên cứu');
        expect(withoutAudio.promptSnapshot.fallbackHint?.definitionEn).not.toContain('hypothesis');
      }

      // Symbol term (C++) must also be masked in LISTENING fallbackHint when audio is unavailable
      const cppSense = makeSense('s-cpp', 'C++', 'ngôn ngữ lập trình C++', {
        audioUrl: null,
        definitionEn: 'A C++ compiler compiles C++ programs.',
      });
      const cppListen = generateStudySessionItems({
        mode: 'LISTENING',
        selectedSenses: [cppSense],
        distractorPool: distractors,
        rng: deterministicRng,
      })[0];
      if (cppListen.promptSnapshot.kind === 'LISTENING') {
        expect(cppListen.promptSnapshot.fallbackHint?.definitionEn).toBe(
          'A _____ compiler compiles _____ programs.',
        );
      }
    });

    it('TYPING: hides term in promptSnapshot, accepts normalized variants, rejects typos as NEAR_MISS_SPELLING', () => {
      const items = generateStudySessionItems({
        mode: 'TYPING',
        selectedSenses: [senses[0]],
        distractorPool: distractors,
      });
      const item = items[0];
      expect(JSON.stringify(item.promptSnapshot).toLowerCase()).not.toContain('empirical');

      const exact = gradeObjectiveAnswer({
        mode: 'TYPING',
        source: 'DAILY_REVIEW',
        promptSnapshot: item.promptSnapshot,
        answerSpec: item.answerSpec,
        submittedAnswer: { text: '  EMPIRICAL!  ' },
      });
      expect(exact.ok).toBe(true);
      if (exact.ok) {
        expect(exact.result.isCorrect).toBe(true);
        expect(exact.result.recallRating).toBe('GOOD');
        expect(exact.result.feedbackCode).toBe('EXACT');
      }

      const typo = gradeObjectiveAnswer({
        mode: 'TYPING',
        source: 'DAILY_REVIEW',
        promptSnapshot: item.promptSnapshot,
        answerSpec: item.answerSpec,
        submittedAnswer: { text: 'empiricl' },
      });
      expect(typo.ok).toBe(true);
      if (typo.ok) {
        expect(typo.result.isCorrect).toBe(false);
        expect(typo.result.recallRating).toBe('AGAIN');
        expect(typo.result.feedbackCode).toBe('NEAR_MISS_SPELLING');
      }
    });

    it('MATCHING: shares boardRightCards across board items without leaking correctMatchId', () => {
      const items = generateStudySessionItems({
        mode: 'MATCHING',
        selectedSenses: senses,
        distractorPool: distractors,
        rng: deterministicRng,
      });
      expect(items).toHaveLength(4);
      const first = items[0];
      expect(JSON.stringify(first.promptSnapshot)).not.toContain('correctMatchId');

      if (first.promptSnapshot.kind === 'MATCHING' && first.answerSpec.kind === 'MATCHING') {
        expect(first.promptSnapshot.boardIndex).toBe(1);
        expect(first.promptSnapshot.boardRightCards).toHaveLength(4);
        const matchOk = gradeObjectiveAnswer({
          mode: 'MATCHING',
          source: 'DAILY_REVIEW',
          promptSnapshot: first.promptSnapshot,
          answerSpec: first.answerSpec,
          submittedAnswer: { selectedMatchId: first.answerSpec.correctMatchId },
        });
        expect(matchOk.ok).toBe(true);
        if (matchOk.ok) {
          expect(matchOk.result.isCorrect).toBe(true);
          expect(matchOk.result.recallRating).toBe('GOOD');
        }
      }
    });
  });

  describe('calculateServerSessionXp & isAnswerCountedCorrect', () => {
    it('computes deterministic XP including perfect & DAILY_REVIEW bonuses and clamps at 200', () => {
      expect(calculateServerSessionXp({ source: 'DECK', itemCount: 0, correctCount: 0 })).toBe(0);
      expect(calculateServerSessionXp({ source: 'DECK', itemCount: 10, correctCount: 8 })).toBe(26);
      expect(calculateServerSessionXp({ source: 'DECK', itemCount: 5, correctCount: 5 })).toBe(25);
      expect(
        calculateServerSessionXp({ source: 'DAILY_REVIEW', itemCount: 5, correctCount: 5 }),
      ).toBe(30);
      expect(
        calculateServerSessionXp({ source: 'DAILY_REVIEW', itemCount: 150, correctCount: 150 }),
      ).toBe(LEARNING_MAX_SESSION_XP);
    });

    it('counts FLASHCARD GOOD/EASY as correct and AGAIN/HARD as incorrect (matching SQL)', () => {
      expect(isAnswerCountedCorrect({ isCorrect: true, recallRating: null })).toBe(true);
      expect(isAnswerCountedCorrect({ isCorrect: false, recallRating: 'AGAIN' })).toBe(false);
      expect(isAnswerCountedCorrect({ isCorrect: null, recallRating: 'GOOD' })).toBe(true);
      expect(isAnswerCountedCorrect({ isCorrect: null, recallRating: 'EASY' })).toBe(true);
      expect(isAnswerCountedCorrect({ isCorrect: null, recallRating: 'HARD' })).toBe(false);
      expect(isAnswerCountedCorrect({ isCorrect: null, recallRating: 'AGAIN' })).toBe(false);
    });
  });
});
