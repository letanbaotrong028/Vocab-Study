import { calculateLevel, getLevelProgress, xpForLevel } from './level.util';

describe('level.util (Unit)', () => {
  it.each([
    [0, 1],
    [99, 1],
    [100, 2],
    [200, 2],
    [299, 2],
    [300, 3],
    [599, 3],
    [600, 4],
    [999, 4],
    [1000, 5],
  ])('calculates level correctly for %i XP -> Level %i', (xp, expectedLevel) => {
    expect(calculateLevel(xp)).toBe(expectedLevel);
  });

  it('guards against negative XP safely', () => {
    expect(calculateLevel(-50)).toBe(1);
    expect(xpForLevel(0)).toBe(0);
  });

  it('returns consistent LevelProgress boundaries', () => {
    expect(getLevelProgress(200)).toEqual({
      xpTotal: 200,
      level: 2,
      currentLevelXp: 100,
      nextLevelXp: 300,
      xpToNextLevel: 100,
    });

    expect(getLevelProgress(300)).toEqual({
      xpTotal: 300,
      level: 3,
      currentLevelXp: 300,
      nextLevelXp: 600,
      xpToNextLevel: 300,
    });
  });
});

