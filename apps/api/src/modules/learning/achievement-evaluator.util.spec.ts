import {
  isAchievementRuleSatisfied,
  type AchievementUserMetrics,
} from './achievement-evaluator.util';

const BASE_METRICS: AchievementUserMetrics = {
  completedSessions: 0,
  currentStreak: 0,
  longestStreak: 0,
  completedDecks: 0,
  totalReviews: 0,
  masteredWords: 0,
};

describe('achievement-evaluator.util', () => {
  it('evaluates COMPLETED_SESSIONS accurately', () => {
    const rule = { ruleKind: 'COMPLETED_SESSIONS', ruleConfig: { minSessions: 1 } };
    expect(isAchievementRuleSatisfied(rule, BASE_METRICS)).toBe(false);
    expect(isAchievementRuleSatisfied(rule, { ...BASE_METRICS, completedSessions: 1 })).toBe(true);
  });

  it('evaluates STREAK_DAYS using max(currentStreak, longestStreak)', () => {
    const rule = { ruleKind: 'STREAK_DAYS', ruleConfig: { minStreak: 7 } };
    expect(isAchievementRuleSatisfied(rule, { ...BASE_METRICS, currentStreak: 6 })).toBe(false);
    expect(isAchievementRuleSatisfied(rule, { ...BASE_METRICS, currentStreak: 7 })).toBe(true);
    expect(
      isAchievementRuleSatisfied(rule, { ...BASE_METRICS, currentStreak: 1, longestStreak: 7 }),
    ).toBe(true);
  });

  it('evaluates DECKS_COMPLETED, REVIEW_COUNT, and MASTERED_WORDS accurately', () => {
    expect(
      isAchievementRuleSatisfied(
        { ruleKind: 'DECKS_COMPLETED', ruleConfig: { minDecks: 1 } },
        { ...BASE_METRICS, completedDecks: 1 },
      ),
    ).toBe(true);
    expect(
      isAchievementRuleSatisfied(
        { ruleKind: 'REVIEW_COUNT', ruleConfig: { minReviews: 100 } },
        { ...BASE_METRICS, totalReviews: 99 },
      ),
    ).toBe(false);
    expect(
      isAchievementRuleSatisfied(
        { ruleKind: 'REVIEW_COUNT', ruleConfig: { minReviews: 100 } },
        { ...BASE_METRICS, totalReviews: 100 },
      ),
    ).toBe(true);
    expect(
      isAchievementRuleSatisfied(
        { ruleKind: 'MASTERED_WORDS', ruleConfig: { minMastered: 50 } },
        { ...BASE_METRICS, masteredWords: 50 },
      ),
    ).toBe(true);
  });

  it('safely rejects malformed ruleConfig or unknown ruleKind', () => {
    expect(
      isAchievementRuleSatisfied(
        { ruleKind: 'COMPLETED_SESSIONS', ruleConfig: { minSessions: 0 } },
        { ...BASE_METRICS, completedSessions: 10 },
      ),
    ).toBe(false);
    expect(
      isAchievementRuleSatisfied(
        { ruleKind: 'UNKNOWN_RULE', ruleConfig: { min: 1 } },
        { ...BASE_METRICS, completedSessions: 10 },
      ),
    ).toBe(false);
  });
});
