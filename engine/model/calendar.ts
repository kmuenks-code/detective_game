import { DAY, formatGameTime, type GameTime } from "./time";

/**
 * Maps game time (minutes relative to T0) onto the calendar, using the manifest's `t0Calendar`.
 * Integer arithmetic only, so it gives the same answer on every platform.
 */

export interface CalendarAnchor {
  /** Minutes since midnight at T0. */
  t0MinuteOfDay: number;
  /** Day of the week at T0, 0 = Sunday. */
  t0Weekday: number;
}

export interface ClockReading {
  /** Whole days since T0's calendar day (negative = earlier days). */
  day: number;
  minuteOfDay: number;
  hour: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
}

const T0_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/** Parses `2026-12-14T08:00` (seconds, if present, are ignored). */
export function parseT0Calendar(t0Calendar: string): CalendarAnchor {
  const m = T0_RE.exec(t0Calendar);
  if (!m) throw new Error(`Not a calendar time: ${t0Calendar}`);
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  return { t0MinuteOfDay: h * 60 + mi, t0Weekday: weekdayOf(y, mo, d) };
}

/** Minutes from one calendar time to another, both like `2026-12-14T08:00`. */
export function minutesBetween(from: string, to: string): GameTime {
  const at = (s: string) => {
    const m = T0_RE.exec(s);
    if (!m) throw new Error(`Not a calendar time: ${s}`);
    const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
    return daysSinceEpoch(y, mo, d) * DAY + h * 60 + mi;
  };
  return at(to) - at(from);
}

/** Days from 1970-01-01, by counting years from March so that a leap day comes last. */
function daysSinceEpoch(year: number, month: number, day: number): number {
  const y = month < 3 ? year - 1 : year;
  const dayOfYear = Math.floor((153 * (month + (month < 3 ? 9 : -3)) + 2) / 5) + day - 1;
  return y * 365 + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + dayOfYear - 719468;
}

/** Sakamoto's algorithm. 0 = Sunday. */
export function weekdayOf(year: number, month: number, day: number): number {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = month < 3 ? year - 1 : year;
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1]! + day) % 7;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

export function clockAt(t: GameTime, anchor: CalendarAnchor): ClockReading {
  const sinceMidnightOfT0Day = anchor.t0MinuteOfDay + t;
  const day = Math.floor(sinceMidnightOfT0Day / DAY);
  const minuteOfDay = mod(sinceMidnightOfT0Day, DAY);
  return { day, minuteOfDay, hour: Math.floor(minuteOfDay / 60), weekday: mod(anchor.t0Weekday + day, 7) };
}

export function isWeekend(weekday: number): boolean {
  return weekday === 0 || weekday === 6;
}

/**
 * Formats game times for debug output and validator messages. When the case numbers its days
 * (`t0DayNumber` with a `t0Calendar`), times read as in the case's bible: `D-1 23:30 (T-1d 08:30)`.
 * Otherwise as offsets from T0: `T-1d 08:30`.
 */
export function caseTimeFormatter(m: { t0Calendar?: string | undefined; t0DayNumber?: number | undefined }): (t: GameTime) => string {
  if (m.t0Calendar === undefined || m.t0DayNumber === undefined) return formatGameTime;
  const anchor = parseT0Calendar(m.t0Calendar);
  const dayNumber = m.t0DayNumber;
  return (t) => {
    const c = clockAt(t, anchor);
    const hh = String(c.hour).padStart(2, "0");
    const mm = String(c.minuteOfDay % 60).padStart(2, "0");
    return `D${c.day + dayNumber} ${hh}:${mm} (${formatGameTime(t)})`;
  };
}
