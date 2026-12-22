export interface AchievementUserMetrics {
  completedSessions: number;
  currentStreak: number;
  longestStreak: number;
  completedDecks: number;
  totalReviews: number;
  masteredWords: number;
}

export interface AchievementRuleDefinition {
  ruleKind: string;
  ruleConfig: unknown;
}

function readPositiveIntThreshold(config: unknown, key: string): number | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return null;
  }
  const value = (config as Record<string, unknown>)[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.floor(value);
}

/**
 * Evaluates whether a user's verified database metrics satisfy an active `Achievement` rule.
 * Supports all seeded rule kinds in `prisma/seed.ts`:
 * - `COMPLETED_SESSIONS` (`ruleConfig.minSessions`)
 * - `STREAK_DAYS` (`ruleConfig.minStreak`)
 * - `DECKS_COMPLETED` (`ruleConfig.minDecks`)
 * - `REVIEW_COUNT` (`ruleConfig.minReviews`)
 * - `MASTERED_WORDS` (`ruleConfig.minMastered`)
 */
export function isAchievementRuleSatisfied(
  achievement: AchievementRuleDefinition,
  metrics: AchievementUserMetrics,
): boolean {
  switch (achievement.ruleKind) {
    case 'COMPLETED_SESSIONS': {
      const minSessions = readPositiveIntThreshold(achievement.ruleConfig, 'minSessions');
      return minSessions !== null && metrics.completedSessions >= minSessions;
    }
    case 'STREAK_DAYS': {
      const minStreak = readPositiveIntThreshold(achievement.ruleConfig, 'minStreak');
      return (
        minStreak !== null && Math.max(metrics.currentStreak, metrics.longestStreak) >= minStreak
      );
    }
    case 'DECKS_COMPLETED': {
      const minDecks = readPositiveIntThreshold(achievement.ruleConfig, 'minDecks');
      return minDecks !== null && metrics.completedDecks >= minDecks;
    }
    case 'REVIEW_COUNT': {
      const minReviews = readPositiveIntThreshold(achievement.ruleConfig, 'minReviews');
      return minReviews !== null && metrics.totalReviews >= minReviews;
    }
    case 'MASTERED_WORDS': {
      const minMastered = readPositiveIntThreshold(achievement.ruleConfig, 'minMastered');
      return minMastered !== null && metrics.masteredWords >= minMastered;
    }
    default:
      return false;
  }
}
