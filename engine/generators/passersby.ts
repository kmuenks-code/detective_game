import type { BakedCase } from "../bake/bake";
import { clockAt, parseT0Calendar, type CalendarAnchor } from "../model/calendar";
import type { Character } from "../model/character";
import type { WorldEvent } from "../model/event";
import type { GameTime } from "../model/time";
import type { Rng } from "../rng/rng";
import { SPOKEN_AS } from "../subsystems/core.vocab";
import { REGISTERED_TO, VEHICLE_ATTR } from "../subsystems/vehicles.vocab";

/**
 * What somebody with no part in the story may truthfully say they saw: a background car that the
 * log has passing by. Used for ordinary tips and for neighbors at a canvass, so that plate readers
 * and cameras agree with whatever people say. Only the case's own people can be wrong.
 *
 * Cars of the case's people are left out. A stranger who described one of those would be a clue
 * nobody authored.
 */

export interface Passerby {
  event: WorldEvent;
  location: string;
  /** What a witness could make out: "a gray SUV". */
  looks: string;
  bodyType: string;
  /** Age of the car's owner, where it has one on file. */
  ownerAge: number | undefined;
}

/** How precisely people give a time, in minutes. */
const ROUNDING = 15;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const cache = new WeakMap<BakedCase, Passersby>();

export class Passersby {
  private readonly byPlace = new Map<string, WorldEvent[]>();
  private readonly anchor: CalendarAnchor;

  static of(baked: BakedCase): Passersby {
    let p = cache.get(baked);
    if (!p) cache.set(baked, (p = new Passersby(baked)));
    return p;
  }

  private constructor(private readonly b: BakedCase) {
    this.anchor = b.manifest.t0Calendar ? parseT0Calendar(b.manifest.t0Calendar) : { t0MinuteOfDay: 0, t0Weekday: 1 };
    const background = new Set<string>(b.generatedEntities.map((e) => e.id));
    for (const e of b.events) {
      if (e.type !== "vehicle_pass" || e.location === undefined || !background.has(e.actors[0] ?? "")) continue;
      const list = this.byPlace.get(e.location);
      if (list) list.push(e);
      else this.byPlace.set(e.location, [e]);
    }
  }

  private describe(event: WorldEvent): Passerby | undefined {
    const car = this.b.entities.get(event.actors[0]!);
    const [body, color] = [car?.attrs[VEHICLE_ATTR.bodyType], car?.attrs[VEHICLE_ATTR.color]];
    if (!car || typeof body !== "string" || typeof color !== "string") return undefined;
    const owner = car.links.find((l) => l.rel === REGISTERED_TO)?.to;
    const who = owner === undefined ? undefined : this.b.entities.get(owner);
    return { event, location: event.location!, looks: vehicleWords(color, body), bodyType: body, ownerAge: who?.kind === "character" ? (who as Character).profile.age : undefined };
  }

  /** One car that passed one of these places over [from, to] and fits, or nothing. Both draws are always made. */
  pick(rng: Rng, o: { places: readonly string[]; from: GameTime; to: GameTime; fits?: (p: Passerby) => boolean }): Passerby | undefined {
    const [where, which] = [rng.next(), rng.next()];
    const at = (x: number, n: number) => Math.min(n - 1, Math.floor(x * n));
    const choices = o.places
      .map((l) => (this.byPlace.get(l) ?? []).filter((e) => e.t >= o.from && e.t <= o.to).flatMap((e) => this.describe(e) ?? []).filter((p) => o.fits?.(p) ?? true))
      .filter((list) => list.length > 0);
    if (choices.length === 0) return undefined;
    const list = choices[at(where, choices.length)]!;
    return list[at(which, list.length)];
  }

  /** The day and the time as people give them. Rounded down, so nobody remembers the future. */
  spoken(t: GameTime): { day: string; time: string } {
    const c = clockAt(Math.floor(t / ROUNDING) * ROUNDING, this.anchor);
    const two = (n: number) => String(n).padStart(2, "0");
    return { day: WEEKDAYS[c.weekday]!, time: `${two(c.hour)}:${two(c.minuteOfDay % 60)}` };
  }

  /** Fills in the car and the place of a catalog text. The place stays a token, so a record names it, and so do `{day}` and `{time}`. */
  fill(text: string, p: Passerby): string {
    const said = this.b.entities.get(p.location)?.attrs[SPOKEN_AS];
    return text.replaceAll("{vehicle}", p.looks).replaceAll("{place}", `{${p.location}${typeof said === "string" ? `|${said}` : ""}}`);
  }

  /** The same with the day and the time filled in too. */
  tell(text: string, p: Passerby): string {
    const { day, time } = this.spoken(p.event.t);
    return this.fill(text, p).replaceAll("{day}", day).replaceAll("{time}", time);
  }
}

/** "a gray SUV". */
export function vehicleWords(color: string, bodyType: string, article = "a"): string {
  const body = bodyType === "suv" ? "SUV" : bodyType.replace(/_/g, " ");
  const a = article === "a" && /^[aeiou]/i.test(color) ? "an" : article;
  return `${a} ${color} ${body}`;
}
