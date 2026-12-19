const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Formats a UTC instant into a YYYY-MM-DD calendar date in fixed Asia/Ho_Chi_Minh (UTC+7).
 * Vietnam does not observe DST, so fixed +07:00 matches PostgreSQL `AT TIME ZONE 'Asia/Ho_Chi_Minh'`.
 */
export function getVietnamDateString(instant: Date = new Date()): string {
  const vnTime = new Date(instant.getTime() + VIETNAM_UTC_OFFSET_MS);
  return vnTime.toISOString().slice(0, 10);
}

/**
 * Formats a PostgreSQL `@db.Date` value (returned by Prisma as UTC midnight) into YYYY-MM-DD.
 */
export function formatPgDateToIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Parses a YYYY-MM-DD string into a UTC-midnight Date suitable for Prisma `@db.Date` filters.
 */
export function isoDateToUtcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

/**
 * Adds a whole number of calendar days to an ISO YYYY-MM-DD date string.
 */
export function addCalendarDays(isoDate: string, deltaDays: number): string {
  const base = isoDateToUtcDate(isoDate);
  return new Date(base.getTime() + deltaDays * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Returns the 7 calendar dates (Monday..Sunday) of the Vietnam week containing `instant`.
 */
export function getVietnamCurrentWeekDates(instant: Date = new Date()): string[] {
  const todayVn = getVietnamDateString(instant);
  const utcDay = isoDateToUtcDate(todayVn).getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offsetFromMonday = utcDay === 0 ? 6 : utcDay - 1;
  const monday = addCalendarDays(todayVn, -offsetFromMonday);

  return Array.from({ length: 7 }, (_, i) => addCalendarDays(monday, i));
}

/**
 * Computes the effective live current streak relative to today in Asia/Ho_Chi_Minh.
 * A stored streak remains active only if `lastQualifiedDate` is today or yesterday (VN time);
 * otherwise the user has missed at least one full calendar day and their live streak is 0.
 */
export function computeEffectiveCurrentStreak(
  storedStreak: number,
  lastQualifiedDate: Date | null,
  instant: Date = new Date(),
): number {
  if (storedStreak <= 0 || !lastQualifiedDate) {
    return 0;
  }

  const todayVn = getVietnamDateString(instant);
  const yesterdayVn = addCalendarDays(todayVn, -1);
  const lastQualifiedIso = formatPgDateToIso(lastQualifiedDate);

  if (lastQualifiedIso === todayVn || lastQualifiedIso === yesterdayVn) {
    return storedStreak;
  }

  return 0;
}
