import {
  computeEffectiveCurrentStreak,
  getVietnamCurrentWeekDates,
  getVietnamDateString,
  isoDateToUtcDate,
} from './streak.util';

describe('Vietnam Streak & Weekly Calendar Utility (Unit)', () => {
  it('converts UTC instants to Asia/Ho_Chi_Minh (UTC+7) calendar dates accurately', () => {
    // 2026-12-18 16:59:59Z = 2026-12-18 23:59:59+07:00
    expect(getVietnamDateString(new Date('2026-12-18T16:59:59.000Z'))).toBe('2026-12-18');
    // 2026-12-18 17:00:00Z = 2026-12-19 00:00:00+07:00
    expect(getVietnamDateString(new Date('2026-12-18T17:00:00.000Z'))).toBe('2026-12-19');
  });

  it('returns Monday..Sunday dates for the current Vietnam week (including on Sunday)', () => {
    // 2026-12-20 is a Sunday in VN time -> week is Mon 2026-12-14 .. Sun 2026-12-20
    const sundayInstant = new Date('2026-12-20T05:00:00.000Z');
    expect(getVietnamCurrentWeekDates(sundayInstant)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
  });

  it('keeps streak active when qualified today or yesterday (VN), and resets to 0 when stale', () => {
    const now = new Date('2026-12-19T08:00:00.000Z'); // 2026-12-19 15:00+07:00

    expect(computeEffectiveCurrentStreak(5, isoDateToUtcDate('2026-12-19'), now)).toBe(5);
    expect(computeEffectiveCurrentStreak(5, isoDateToUtcDate('2026-12-18'), now)).toBe(5);
    expect(computeEffectiveCurrentStreak(5, isoDateToUtcDate('2026-12-17'), now)).toBe(0);
    expect(computeEffectiveCurrentStreak(5, null, now)).toBe(0);
    expect(computeEffectiveCurrentStreak(0, isoDateToUtcDate('2026-12-19'), now)).toBe(0);
  });
});
