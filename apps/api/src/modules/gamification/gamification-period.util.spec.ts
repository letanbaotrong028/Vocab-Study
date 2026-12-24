import {
  computeLevelProgressPercent,
  GAMIFICATION_TIMEZONE,
  getVietnamLeaderboardWindow,
  getVietnamRollingDateStrings,
} from './gamification-period.util';

describe('gamification-period.util', () => {
  describe('getVietnamLeaderboardWindow', () => {
    it('computes Monday 00:00 ICT -> next Monday 00:00 ICT for weekly period (including Sunday night & UTC boundary)', () => {
      // 2026-12-20 is Sunday in Vietnam: 2026-12-20T16:59:59Z = 2026-12-20T23:59:59+07:00 (still Sun Dec 20!)
      const sundayLateVn = new Date('2026-12-20T16:59:59.000Z');
      const weekEnd = getVietnamLeaderboardWindow('weekly', sundayLateVn);
      expect(weekEnd.timezone).toBe(GAMIFICATION_TIMEZONE);
      expect(weekEnd.periodStartIso).toBe('2026-12-14T00:00:00+07:00');
      expect(weekEnd.periodEndIso).toBe('2026-12-21T00:00:00+07:00');
      expect(weekEnd.periodStart?.toISOString()).toBe('2026-12-13T17:00:00.000Z');
      expect(weekEnd.periodEnd?.toISOString()).toBe('2026-12-20T17:00:00.000Z');

      // 1 second later: 2026-12-20T17:00:00Z = 2026-12-21T00:00:00+07:00 (Monday Dec 21 -> NEW week!)
      const mondayStartVn = new Date('2026-12-20T17:00:00.000Z');
      const nextWeek = getVietnamLeaderboardWindow('weekly', mondayStartVn);
      expect(nextWeek.periodStartIso).toBe('2026-12-21T00:00:00+07:00');
      expect(nextWeek.periodEndIso).toBe('2026-12-28T00:00:00+07:00');
    });

    it('computes 1st of month -> 1st of next month in ICT including December -> January year rollover', () => {
      // 2026-12-31T16:59:59Z = 2026-12-31T23:59:59+07:00 (still Dec 2026!)
      const decEnd = getVietnamLeaderboardWindow('monthly', new Date('2026-12-31T16:59:59.000Z'));
      expect(decEnd.periodStartIso).toBe('2026-12-01T00:00:00+07:00');
      expect(decEnd.periodEndIso).toBe('2027-01-01T00:00:00+07:00');

      // 1 second later: 2026-12-31T17:00:00Z = 2027-01-01T00:00:00+07:00 (Jan 2027!)
      const janStart = getVietnamLeaderboardWindow('monthly', new Date('2026-12-31T17:00:00.000Z'));
      expect(janStart.periodStartIso).toBe('2027-01-01T00:00:00+07:00');
      expect(janStart.periodEndIso).toBe('2027-02-01T00:00:00+07:00');
    });

    it('returns null bounds for all_time period', () => {
      const allTime = getVietnamLeaderboardWindow('all_time', new Date('2026-12-24T07:00:00.000Z'));
      expect(allTime).toEqual({
        period: 'all_time',
        timezone: GAMIFICATION_TIMEZONE,
        periodStart: null,
        periodEnd: null,
        periodStartIso: null,
        periodEndIso: null,
      });
    });
  });

  describe('getVietnamRollingDateStrings', () => {
    it('returns oldest -> newest consecutive Vietnam dates ending on todayVn', () => {
      // 2026-03-01T18:00:00Z = 2026-03-02T01:00:00+07:00 -> todayVn = 2026-03-02
      const dates = getVietnamRollingDateStrings(4, new Date('2026-03-01T18:00:00.000Z'));
      expect(dates).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);

      const single = getVietnamRollingDateStrings(1, new Date('2026-03-01T18:00:00.000Z'));
      expect(single).toEqual(['2026-03-02']);
    });
  });

  describe('computeLevelProgressPercent', () => {
    it('computes accurate percentage within level band and clamps safely to [0, 100]', () => {
      expect(computeLevelProgressPercent({ xpTotal: 0, currentLevelXp: 0, nextLevelXp: 100 })).toBe(
        0,
      );
      expect(
        computeLevelProgressPercent({ xpTotal: 50, currentLevelXp: 0, nextLevelXp: 100 }),
      ).toBe(50);
      expect(
        computeLevelProgressPercent({ xpTotal: 200, currentLevelXp: 100, nextLevelXp: 300 }),
      ).toBe(50);
      expect(
        computeLevelProgressPercent({ xpTotal: 350, currentLevelXp: 100, nextLevelXp: 300 }),
      ).toBe(100);
    });
  });
});
