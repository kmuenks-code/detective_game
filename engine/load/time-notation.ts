import { parseT0Calendar } from "../model/calendar";
import { DAY, HOUR } from "../model/time";
import { formatPath, type DataPath, type LoadError } from "./errors";

/**
 * Readable time notation for authored data (CASE_AUTHORING §3). A pure pre-pass over raw JSON,
 * run before schema parsing, that turns notation strings into minutes:
 *
 *   game times  "D-1 23:30"   day number + clock (needs manifest t0Calendar; t0DayNumber names T0's day)
 *               "T+2d 09:30"  offset from T0, the same form debug output uses ("T-0d 06:55")
 *   durations   "30m", "2h", "1d 6h", "1h30m"   (a leading "-" where a negative is allowed, e.g. `by`)
 *
 * Only the keys below are converted, and never inside free-form objects (payload, attrs...), except
 * a payload's own `departs` or a report's `occurred`.
 * Plain numbers keep working everywhere.
 */

export interface TimeAnchor {
  /** Minutes since midnight at T0. */
  t0MinuteOfDay: number;
  /** The day number the notation gives T0's calendar day. */
  t0DayNumber: number;
}

/** Keys whose value is a GameTime. A string there must be time notation. */
const TIME_KEYS = new Set(["t", "tEnd", "at", "timeBefore", "timeAfter", "before", "after", "since", "until", "absentFrom"]);
/** Keys that hold either a GameTime or something else (a location id): converted only if the string is notation. */
const MAYBE_TIME_KEYS = new Set(["from", "to"]);
/** Keys whose value is a Duration. */
const DURATION_KEYS = new Set(["offset", "duration", "delay", "withinLast", "timeLimit", "by", "minutes", "jitter", "every"]);
/** Free-form objects: their contents are case data, not schema fields. */
const OPAQUE_KEYS = new Set(["payload", "attrs", "distortion", "routine"]);

/** Keys of a payload itself that hold a GameTime (a ticket's departure). */
const PAYLOAD_TIME_KEYS = new Set(["departs", "occurred"]);

const DAY_FORM = /^D(-?\d+) (\d{2}):(\d{2})$/;
const OFFSET_FORM = /^T([+-])(\d+)d (\d{2}):(\d{2})$/;
const DURATION_FORM = /^(-)?(?:(\d+)d)? ?(?:(\d+)h)? ?(?:(\d+)m)?$/;

const NOTATION_HINT = `Use minutes from T0, "D-1 23:30" (day and clock) or "T+1d 06:00" (offset from T0)`;

/** The anchor for day notation, from raw manifest fields. Undefined without a valid t0Calendar. */
export function anchorFrom(t0Calendar: unknown, t0DayNumber: unknown): TimeAnchor | undefined {
  if (typeof t0Calendar !== "string") return undefined;
  try {
    const { t0MinuteOfDay } = parseT0Calendar(t0Calendar);
    return { t0MinuteOfDay, t0DayNumber: typeof t0DayNumber === "number" && Number.isInteger(t0DayNumber) ? t0DayNumber : 0 };
  } catch {
    return undefined;
  }
}

function clock(hh: string, mm: string): number | undefined {
  const h = Number(hh);
  const m = Number(mm);
  return h < 24 && m < 60 ? h * HOUR + m : undefined;
}

/** Parses a game time. Returns minutes, or an error message. */
export function parseGameTime(s: string, anchor: TimeAnchor | undefined): number | { error: string } {
  const d = DAY_FORM.exec(s);
  if (d) {
    if (!anchor) return { error: `"${s}" needs the manifest's t0Calendar (the time of day at T0) to place day ${d[1]}` };
    const c = clock(d[2]!, d[3]!);
    if (c === undefined) return { error: `"${s}" is not a clock time (00:00 to 23:59)` };
    return (Number(d[1]) - anchor.t0DayNumber) * DAY + c - anchor.t0MinuteOfDay;
  }
  const o = OFFSET_FORM.exec(s);
  if (o) {
    const c = clock(o[3]!, o[4]!);
    if (c === undefined) return { error: `"${s}": hours and minutes must be 00:00 to 23:59` };
    const abs = Number(o[2]) * DAY + c;
    return o[1] === "-" ? -abs : abs;
  }
  return { error: `Not a time: "${s}". ${NOTATION_HINT}` };
}

/** The inverse of the day form: `D-1 23:30` (round-trips through parseGameTime). */
export function formatDayTime(t: number, anchor: TimeAnchor): string {
  const abs = t + anchor.t0MinuteOfDay;
  const day = Math.floor(abs / DAY) + anchor.t0DayNumber;
  const m = ((abs % DAY) + DAY) % DAY;
  const two = (n: number) => String(n).padStart(2, "0");
  return `D${day} ${two(Math.floor(m / HOUR))}:${two(m % HOUR)}`;
}

/** Parses a duration ("1d 6h", "90m", "-2h"). Returns minutes, or an error message. */
export function parseDuration(s: string): number | { error: string } {
  const m = DURATION_FORM.exec(s);
  if (!m || (m[2] === undefined && m[3] === undefined && m[4] === undefined)) {
    return { error: `Not a duration: "${s}". Use minutes, or e.g. "45m", "2h", "1d 6h", "1h30m"` };
  }
  const total = Number(m[2] ?? 0) * DAY + Number(m[3] ?? 0) * HOUR + Number(m[4] ?? 0);
  return m[1] ? -total : total;
}

/**
 * Returns a copy of `data` with notation strings at time and duration keys replaced by minutes.
 * Unparseable strings at time and duration keys are reported (and left in place, so the schema
 * error that follows is not doubled: the caller should skip schema errors on reported paths).
 */
export function resolveTimeNotation(
  data: unknown,
  anchor: TimeAnchor | undefined,
  file: string,
  base: DataPath = [],
): { data: unknown; errors: LoadError[] } {
  const errors: LoadError[] = [];
  const walk = (v: unknown, path: DataPath): unknown => {
    if (Array.isArray(v)) return v.map((x, i) => walk(x, [...path, i]));
    if (typeof v !== "object" || v === null) return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const p = [...path, k];
      if (k === "payload" && typeof x === "object" && x !== null && !Array.isArray(x)) {
        out[k] = Object.fromEntries(
          Object.entries(x).map(([pk, pv]) => {
            if (!PAYLOAD_TIME_KEYS.has(pk) || typeof pv !== "string") return [pk, pv];
            const r = parseGameTime(pv, anchor);
            if (typeof r !== "number") errors.push({ file, path: formatPath([...p, pk]), message: r.error });
            return [pk, typeof r === "number" ? r : pv];
          }),
        );
      } else if (OPAQUE_KEYS.has(k)) out[k] = x;
      else if (typeof x === "string" && (TIME_KEYS.has(k) || (MAYBE_TIME_KEYS.has(k) && (DAY_FORM.test(x) || OFFSET_FORM.test(x))))) {
        const r = parseGameTime(x, anchor);
        if (typeof r === "number") out[k] = r;
        else {
          errors.push({ file, path: formatPath(p), message: r.error });
          out[k] = x;
        }
      } else if (typeof x === "string" && DURATION_KEYS.has(k)) {
        const r = parseDuration(x);
        if (typeof r === "number") out[k] = r;
        else {
          errors.push({ file, path: formatPath(p), message: r.error });
          out[k] = x;
        }
      } else out[k] = walk(x, p);
    }
    return out;
  };
  return { data: walk(data, base), errors };
}
