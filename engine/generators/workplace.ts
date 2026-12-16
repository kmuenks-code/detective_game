import { z } from "zod";
import { clockAt } from "../model/calendar";
import { deathsIn } from "../model/death";
import type { WorldEvent } from "../model/event";
import { placementsOf } from "../model/event-types";
import type { CharId } from "../model/ids";
import { ClockTime, GameTime } from "../model/time";
import type { GeneratorContext } from "./types";

/** What the generators of workplace records share: clock hours, the calendar, names, and who is free. */

export const minuteOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export const Weekdays = z.array(z.number().int().min(0).max(6)).min(1);

/** Hours on certain weekdays (0 = Sunday), for a while or always. */
export const hoursShape = {
  days: Weekdays,
  from: ClockTime,
  to: ClockTime,
  /** Only days from this time on. */
  since: GameTime.optional(),
  /** Only days before this time. */
  until: GameTime.optional(),
};

export interface Hours {
  days: readonly number[];
  from: string;
  to: string;
  since?: GameTime | undefined;
  until?: GameTime | undefined;
}

export const endsAfterItStarts = (h: { from: string; to: string }) => minuteOf(h.to) > minuteOf(h.from);

/** Every day that touches a window: its weekday and the game time of its midnight. */
export function daysOf(window: { from: GameTime; to: GameTime }, ctx: GeneratorContext): { midnight: GameTime; weekday: number }[] {
  const out: { midnight: GameTime; weekday: number }[] = [];
  const first = clockAt(window.from, ctx.anchor);
  for (let t = window.from - first.minuteOfDay; t < window.to; t += 1440) out.push({ midnight: t, weekday: clockAt(t, ctx.anchor).weekday });
  return out;
}

/** Those hours on that day, as game time, or undefined if they don't apply. */
export function hoursOn(h: Hours, day: { midnight: GameTime; weekday: number }): { from: GameTime; to: GameTime } | undefined {
  if (!h.days.includes(day.weekday)) return undefined;
  const from = day.midnight + minuteOf(h.from);
  if ((h.since !== undefined && from < h.since) || (h.until !== undefined && from >= h.until)) return undefined;
  return { from, to: day.midnight + minuteOf(h.to) };
}

/**
 * Where the log puts people so far. Background records may name an authored character only when they
 * could have been there: volume must never contradict the story.
 */
export class Whereabouts {
  private readonly of = new Map<string, { location: string; from: GameTime; to: GameTime }[]>();
  private readonly died: ReadonlyMap<string, GameTime>;

  constructor(private readonly ctx: GeneratorContext) {
    for (const e of ctx.events) this.add(e);
    this.died = deathsIn(ctx.events);
  }

  /** Whether someone is dead by then: they are on the schedule, but don't come. */
  dead(who: string, t: GameTime): boolean {
    return t > (this.died.get(who) ?? t);
  }

  /** Whether the log has someone somewhere at that very moment, or they are dead. */
  occupied(who: string, t: GameTime): boolean {
    return this.dead(who, t) || (this.of.get(who) ?? []).some((p) => p.from <= t && t <= p.to);
  }

  add(e: WorldEvent): void {
    for (const p of placementsOf(this.ctx.vocabulary, e)) {
      const list = this.of.get(p.entity) ?? [];
      list.push({ location: p.location, from: p.t, to: p.tEnd });
      this.of.set(p.entity, list);
    }
  }

  /**
   * When someone who was due to leave at `due` last did anything at these places before turning up
   * elsewhere, if they stayed on.
   */
  stayedUntil(who: string, places: ReadonlySet<string>, due: GameTime, limit: number): GameTime | undefined {
    let last: GameTime | undefined;
    for (const p of (this.of.get(who) ?? []).filter((x) => x.to >= due && x.from < due + limit).sort((a, b) => a.from - b.from)) {
      if (!places.has(p.location)) break;
      last = Math.max(last ?? p.to, p.to);
    }
    return last;
  }

  /**
   * Whether someone can set out from one place and be back from another later: the log has them
   * nowhere else meanwhile, and they have time to get to the first and away from the last.
   */
  freeFor(who: string, from: { location: string; t: GameTime }, to: { location: string; t: GameTime }): boolean {
    return (
      !this.dead(who, to.t) &&
      (this.of.get(who) ?? []).every((p) => from.t - p.to >= this.ctx.travel(p.location, from.location) || p.from - to.t >= this.ctx.travel(to.location, p.location))
    );
  }

  canBeAt(who: CharId, location: string, t: GameTime): boolean {
    return !this.dead(who, t) && (this.of.get(who) ?? []).every((p) => {
      if (p.location === location) return true;
      const gap = t < p.from ? p.from - t : t - p.to;
      return gap >= this.ctx.travel(p.location, location);
    });
  }
}
