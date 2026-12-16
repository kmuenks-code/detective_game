import { z } from "zod";

/**
 * Game time is an integer number of minutes relative to T0 (the moment the case opens).
 * Negative values are the past: the ground-truth timeline usually starts well before T0.
 */
export const GameTime = z.number().int("Game time is a whole number of minutes relative to T0");
export type GameTime = z.infer<typeof GameTime>;

/** A non-negative span of minutes. */
export const Duration = z.number().int("Durations are whole minutes").nonnegative("Durations cannot be negative");
export type Duration = z.infer<typeof Duration>;

export const MINUTE = 1;
export const HOUR = 60;
export const DAY = 24 * HOUR;

export const hours = (n: number): number => Math.round(n * HOUR);
export const days = (n: number): number => Math.round(n * DAY);

/** Debug formatting: `T+1d 02:30`, `T-0d 07:00`. */
export function formatGameTime(t: GameTime): string {
  const sign = t < 0 ? "-" : "+";
  const abs = Math.abs(t);
  const d = Math.floor(abs / DAY);
  const h = Math.floor((abs % DAY) / HOUR);
  const m = abs % HOUR;
  return `T${sign}${d}d ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Clock time, `"HH:MM"`. */
export const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a clock time like "08:30"');
