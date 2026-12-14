import { DAY, type GameTime } from "./time";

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
