import { z } from "zod";
import type { BakedCase } from "../bake/bake";
import { parseT0Calendar, type CalendarAnchor } from "../model/calendar";
import type { Character } from "../model/character";
import type { WorldEvent } from "../model/event";
import { EntityId, GenId, LocId, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import { effectiveNoise, type BackgroundTips } from "../model/world-rules";
import { Rng } from "../rng/rng";
import { PUBLIC_APPEAL, TIPS, TIP_CALL } from "../subsystems/tips.vocab";
import { VEHICLE_ATTR } from "../subsystems/vehicles.vocab";
import { Passersby, vehicleWords } from "./passersby";
import { PhoneLife } from "./phone-life";
import type { GeneratorDef } from "./types";

/**
 * `tip_line`: the calls a tip line gets from people with no part in the story, so that the ones
 * that matter don't stand out for being the only ones. Like `phone_life` it makes nothing at bake:
 * how many come and what they are about depends on whether the public was asked.
 *
 * Who could call when is a fixed function of the case seed and the day. An appeal for a while lets
 * more of those calls through (world rules `tips`), and turns them to whatever it asked about. So
 * the same appeals at the same moments always bring the same tips.
 *
 * An ordinary tip never says it saw whoever is missing. It is vague, or it describes a background
 * car that really passed (passersby.ts), so no camera or plate reader contradicts it. Only tips the
 * case writes can be wrong.
 */
export const TipLineConfig = z.strictObject({
  id: GenId,
  type: z.literal("tip_line"),
  description: z.string().optional(),
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  /** The people and vehicles the public already knows are being looked for. Tips are about them when no appeal says otherwise. */
  about: z.array(EntityId).min(1),
  /** Calls on an average day without an appeal. */
  perDay: z.number().positive(),
  /** Where callers may have seen a car. Only places with background traffic give any. */
  places: z.array(LocId).default([]),
});
export type TipLineConfig = z.infer<typeof TipLineConfig>;

const ABOUT_KINDS = ["char", "veh"];

export const tipLine: GeneratorDef<TipLineConfig> = {
  type: "tip_line",
  schema: TipLineConfig,
  check(config, h) {
    h.subsystem(TIPS, ["type"]);
    config.about.forEach((id, i) => {
      h.ref(id, ["about", i]);
      if (!ABOUT_KINDS.includes(parseId(id)?.kind ?? "")) h.err(["about", i], "Tips are about people or vehicles");
    });
    config.places.forEach((id, i) => h.ref(id, ["places", i], "loc"));
  },
  checkRules(_config, rules, err) {
    if (!rules.background.tips) err(["type"], "tip_line needs world rules background.tips (what people say)");
  },
  generate: () => ({ entities: [], events: [], producedBy: new Map(), stats: {} }),
};

// ---------- At run time ----------

const DAY = 1440;
/** People call between 07:00 and 23:00, at most once in each half hour. */
const OPENS = 420;
const SLOT = 30;
const SLOTS = 32;
/** No ordinary call lasts this many minutes. */
export const LONGEST = 12;
/** A caller saw the car at most this long ago. */
const REMEMBERED = 2 * DAY;
/** Someone "about that age" is at most this many years off. */
const SAME_AGE = 6;

/** A call someone would make if the line were as busy as after an appeal. */
interface Candidate {
  id: string;
  t: GameTime;
  minutes: number;
  /** It comes without an appeal too. */
  always: boolean;
  caller: Character;
  phone: string | undefined;
  named: boolean;
  config: TipLineConfig;
}

export interface OrdinaryTip {
  call: WorldEvent;
  /** The car they saw go by. */
  saw?: WorldEvent;
}

const cache = new WeakMap<BakedCase, TipLine>();

export const appealsIn = (log: readonly WorldEvent[]): WorldEvent[] => log.filter((e) => e.type === PUBLIC_APPEAL);

export class TipLine {
  private readonly rng: Rng;
  private readonly anchor: CalendarAnchor;
  private readonly configs: readonly TipLineConfig[];
  private readonly rules: BackgroundTips | undefined;
  private readonly callers: Character[];
  private readonly days = new Map<number, Candidate[]>();
  private readonly volume: number;

  static of(baked: BakedCase): TipLine {
    let line = cache.get(baked);
    if (!line) cache.set(baked, (line = new TipLine(baked)));
    return line;
  }

  private constructor(private readonly b: BakedCase) {
    this.rng = new Rng(b.bake.seed).fork("tip_line");
    this.anchor = b.manifest.t0Calendar ? parseT0Calendar(b.manifest.t0Calendar) : { t0MinuteOfDay: 0, t0Weekday: 1 };
    this.configs = b.generators.filter((g): g is TipLineConfig => g.type === "tip_line");
    this.rules = b.worldRules.background.tips;
    this.volume = effectiveNoise(b.worldRules.noise, b.manifest.noise).backgroundVolume?.[TIPS as never] ?? 1;
    this.callers = b.generatedEntities.filter((e): e is Character => e.kind === "character" && (e as Character).profile.age >= 18).sort((x, y) => (x.id < y.id ? -1 : 1));
  }

  private dayOf(t: GameTime): number {
    return Math.floor((t + this.anchor.t0MinuteOfDay) / DAY);
  }

  private candidates(day: number): Candidate[] {
    const known = this.days.get(day);
    if (known) return known;
    const out: Candidate[] = [];
    const times = this.b.worldRules.tips.appealTimes;
    const life = PhoneLife.of(this.b);
    if (this.rules && this.callers.length > 0) {
      for (const c of this.configs) {
        const slug = parseId(c.id)!.slug;
        for (let i = 0; i < SLOTS; i++) {
          const rng = this.rng.fork(`${c.id}:${day}:${i}`);
          const [comes, always] = [rng.next(), rng.next()];
          const t = day * DAY - this.anchor.t0MinuteOfDay + OPENS + i * SLOT + rng.int(0, SLOT - LONGEST);
          const minutes = rng.int(2, 9);
          const named = !rng.chance(this.rules.anonymous);
          if (comes >= (c.perDay * this.volume * times) / SLOTS || t < c.window.from || t >= c.window.to) continue;
          // Someone whose phone isn't busy with something else.
          let caller: Character | undefined;
          for (let k = 0; k < 8 && !caller; k++) {
            const who = rng.pick(this.callers);
            const phone = life.phoneOf(who.id);
            if (phone === undefined || life.quiet(phone, t, t + minutes)) caller = who;
          }
          if (!caller) continue;
          out.push({ id: `${this.b.manifest.id}:evt.gen.tip.${slug}.${day < 0 ? `m${-day}` : `p${day}`}.${i + 1}`, t, minutes, always: always * times < 1, caller, phone: life.phoneOf(caller.id), named, config: c });
        }
      }
    }
    out.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    this.days.set(day, out);
    return out;
  }

  /** What the latest appeal still at work at `t` asks about. */
  private appealAt(t: GameTime, appeals: readonly WorldEvent[]): string | undefined {
    const last = appeals.filter((a) => a.t <= t).reduce<WorldEvent | undefined>((x, a) => (x === undefined || a.t >= x.t ? a : x), undefined);
    return last && t < last.t + this.b.worldRules.tips.appealMinutes ? String(last.payload["about"]) : undefined;
  }

  /** Who calls in [from, to], and what they were asked about, given the appeals so far. */
  private coming(from: GameTime, to: GameTime, appeals: readonly WorldEvent[]): { c: Candidate; asked: string | undefined }[] {
    const out: { c: Candidate; asked: string | undefined }[] = [];
    if (this.configs.length === 0) return out;
    for (let day = this.dayOf(from); day <= this.dayOf(to); day++) {
      for (const c of this.candidates(day)) {
        if (c.t < from || c.t > to) continue;
        const asked = this.appealAt(c.t, appeals);
        if (asked !== undefined || c.always) out.push({ c, asked });
      }
    }
    return out;
  }

  /** The ordinary calls that begin in [from, to]. `appeals`: the log's public appeals. */
  calls(from: GameTime, to: GameTime, appeals: readonly WorldEvent[]): OrdinaryTip[] {
    return this.coming(from, to, appeals).map((x) => this.say(x.c, x.asked));
  }

  /** Those made from one phone. */
  callsFrom(phone: string, from: GameTime, to: GameTime, appeals: readonly WorldEvent[]): WorldEvent[] {
    return this.coming(from, to, appeals).filter((x) => x.c.phone === phone).map((x) => this.say(x.c, x.asked).call);
  }

  /** When the next ordinary call after `now` ends, if nothing more is asked of the public before. */
  nextEnd(now: GameTime, appeals: readonly WorldEvent[]): GameTime | undefined {
    const last = Math.max(...this.configs.map((c) => c.window.to));
    for (let day = this.dayOf(now - LONGEST); day <= this.dayOf(last); day++) {
      const start = day * DAY - this.anchor.t0MinuteOfDay;
      const ends = this.coming(start, start + DAY - 1, appeals).map(({ c }) => c.t + c.minutes).filter((t) => t > now);
      if (ends.length > 0) return Math.min(...ends);
    }
    return undefined;
  }

  private say(c: Candidate, asked: string | undefined): OrdinaryTip {
    const rng = this.rng.fork(`says:${c.id}:${asked ?? ""}`);
    const about = asked ?? rng.pick(c.config.about);
    const subject = this.b.entities.get(about);
    const rules = this.rules!;
    const says = subject?.kind === "vehicle" ? rules.vehicle : rules.person;
    const [tells, vague, seen] = [rng.chance(rules.seen), rng.pick(says.vague), rng.pick(says.seen)];
    const passed = Passersby.of(this.b).pick(rng, {
      places: c.config.places,
      from: c.t - REMEMBERED,
      to: c.t - SLOT,
      fits: (p) =>
        subject?.kind === "vehicle"
          ? p.bodyType === subject.attrs[VEHICLE_ATTR.bodyType]
          : subject?.kind !== "character" || (p.ownerAge !== undefined && Math.abs(p.ownerAge - (subject as Character).profile.age) <= SAME_AGE),
    });
    const saw = tells ? passed : undefined;
    const name = `{${about}${subject?.kind === "vehicle" ? `|${vehicleWords(String(subject.attrs[VEHICLE_ATTR.color] ?? ""), String(subject.attrs[VEHICLE_ATTR.bodyType] ?? "car"), "that").replace(/\s+/g, " ")}` : ""}}`;
    const claim = (saw ? Passersby.of(this.b).tell(seen, saw) : vague).replaceAll("{about}", name);
    const call = {
      id: c.id,
      t: c.t,
      tEnd: c.t + c.minutes,
      type: TIP_CALL,
      actors: [c.caller.id, ...(c.phone === undefined ? [] : [c.phone])],
      payload: { claim, ...(c.named ? { name: c.caller.name } : {}) },
      tags: ["background"],
      facts: [],
      conveys: [],
    } as unknown as WorldEvent;
    return { call, ...(saw ? { saw: saw.event } : {}) };
  }
}
