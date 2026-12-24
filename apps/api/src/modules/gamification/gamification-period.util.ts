import {
  addCalendarDays,
  getVietnamDateString,
  isoDateToUtcDate,
} from '../../common/utils/streak.util';

export const GAMIFICATION_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const LEADERBOARD_PERIODS = ['weekly', 'monthly', 'all_time'] as const;
export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];

export const STREAK_DEFAULT_DAYS = 30;
export const STREAK_MAX_DAYS = 365;

export interface LeaderboardPeriodWindow {
  period: LeaderboardPeriod;
  timezone: typeof GAMIFICATION_TIMEZONE;
  /** Inclusive UTC start instant (`occurred_at >= periodStart`), or null for `all_time`. */
  periodStart: Date | null;
  /** Exclusive UTC end instant (`occurred_at < periodEnd`), or null for `all_time`. */
  periodEnd: Date | null;
  /** ISO-8601 timestamp with fixed +07:00 offset for API responses, or null for `all_time`. */
  periodStartIso: string | null;
  /** ISO-8601 timestamp with fixed +07:00 offset for API responses, or null for `all_time`. */
  periodEndIso: string | null;
}

function vietnamMidnightIso(isoDate: string): string {
  return `${isoDate}T00:00:00+07:00`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Computes half-open leaderboard period bounds `[periodStart, periodEnd)` in fixed
 * `Asia/Ho_Chi_Minh` (UTC+7, no DST) per API_SPEC.md Section 3.10:
 * - `weekly`: Monday 00:00:00+07:00 -> next Monday 00:00:00+07:00
 * - `monthly`: 1st of month 00:00:00+07:00 -> 1st of next month 00:00:00+07:00
 * - `all_time`: unbounded (`null` start/end)
 */
export function getVietnamLeaderboardWindow(
  period: LeaderboardPeriod,
  instant: Date = new Date(),
): LeaderboardPeriodWindow {
  if (period === 'all_time') {
    return {
      period,
      timezone: GAMIFICATION_TIMEZONE,
      periodStart: null,
      periodEnd: null,
      periodStartIso: null,
      periodEndIso: null,
    };
  }

  const todayVn = getVietnamDateString(instant);

  if (period === 'weekly') {
    const utcDay = isoDateToUtcDate(todayVn).getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
    const offsetFromMonday = utcDay === 0 ? 6 : utcDay - 1;
    const mondayIso = addCalendarDays(todayVn, -offsetFromMonday);
    const nextMondayIso = addCalendarDays(mondayIso, 7);
    const periodStartIso = vietnamMidnightIso(mondayIso);
    const periodEndIso = vietnamMidnightIso(nextMondayIso);

    return {
      period,
      timezone: GAMIFICATION_TIMEZONE,
      periodStart: new Date(periodStartIso),
      periodEnd: new Date(periodEndIso),
      periodStartIso,
      periodEndIso,
    };
  }

  // monthly
  const [yearStr, monthStr] = todayVn.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr); // 1..12
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;

  const startDateIso = `${year}-${pad2(month)}-01`;
  const endDateIso = `${nextYear}-${pad2(nextMonth)}-01`;
  const periodStartIso = vietnamMidnightIso(startDateIso);
  const periodEndIso = vietnamMidnightIso(endDateIso);

  return {
    period,
    timezone: GAMIFICATION_TIMEZONE,
    periodStart: new Date(periodStartIso),
    periodEnd: new Date(periodEndIso),
    periodStartIso,
    periodEndIso,
  };
}

/**
 * Generates an ordered (oldest -> newest) array of `days` consecutive Vietnam calendar dates
 * (`YYYY-MM-DD`) ending on today in `Asia/Ho_Chi_Minh`.
 */
export function getVietnamRollingDateStrings(days: number, instant: Date = new Date()): string[] {
  const safeDays = Math.min(STREAK_MAX_DAYS, Math.max(1, Math.floor(days)));
  const todayVn = getVietnamDateString(instant);
  const startIso = addCalendarDays(todayVn, -(safeDays - 1));

  return Array.from({ length: safeDays }, (_, i) => addCalendarDays(startIso, i));
}

/**
 * Computes percentage progress within the current level band (`0..100`).
 */
export function computeLevelProgressPercent(params: {
  xpTotal: number;
  currentLevelXp: number;
  nextLevelXp: number;
}): number {
  const span = params.nextLevelXp - params.currentLevelXp;
  if (span <= 0) {
    return 0;
  }
  const gainedInLevel = Math.max(0, params.xpTotal - params.currentLevelXp);
  return Math.min(100, Math.round((gainedInLevel / span) * 100));
}
