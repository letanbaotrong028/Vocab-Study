export interface LevelProgress {
  xpTotal: number;
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  xpToNextLevel: number;
}

/**
 * Cumulative XP required to reach a given level (L >= 1):
 *   xpForLevel(L) = 50 * (L - 1) * L
 * Level 1: 0, Level 2: 100, Level 3: 300, Level 4: 600, Level 5: 1000...
 */
export function xpForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return 50 * (safeLevel - 1) * safeLevel;
}

/**
 * Inverse of xpForLevel(L) = 50 * (L - 1) * L:
 *   50L^2 - 50L - xpTotal = 0  =>  L = floor((1 + sqrt(1 + (8 * xpTotal) / 100)) / 2)
 */
export function calculateLevel(xpTotal: number): number {
  const safeXp = Math.max(0, Math.floor(xpTotal));
  return Math.floor((1 + Math.sqrt(1 + (8 * safeXp) / 100)) / 2);
}

export function getLevelProgress(xpTotal: number): LevelProgress {
  const safeXp = Math.max(0, Math.floor(xpTotal));
  const level = calculateLevel(safeXp);
  const currentLevelXp = xpForLevel(level);
  const nextLevelXp = xpForLevel(level + 1);

  return {
    xpTotal: safeXp,
    level,
    currentLevelXp,
    nextLevelXp,
    xpToNextLevel: Math.max(0, nextLevelXp - safeXp),
  };
}

