import { z } from "zod";
import type { BakedCase } from "../bake/bake";
import { Town } from "../bake/town";
import { clockAt, isWeekend, parseT0Calendar, type CalendarAnchor } from "../model/calendar";
import type { Character } from "../model/character";
import { deathsIn } from "../model/death";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import { placementsOf } from "../model/event-types";
import { CharId, GenId, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import { makeTravelTime, type TravelTime } from "../model/travel";
import { effectiveNoise, type BackgroundPhones } from "../model/world-rules";
import { Rng } from "../rng/rng";
import { LIVES_AT, OUT_OF_AREA, PART_OF } from "../subsystems/core.vocab";
import { CELL_CONTACT, CELL_TOWER, HOMES, JOBS, PHONE_OFF, PHONE_ON, PHONE_STATIONARY, SERVED_BY } from "../subsystems/location-data.vocab";
import { CALL, OWNED_BY, PHONE, TEXT, USED_BY } from "../subsystems/phone.vocab";
import type { GeneratorDef } from "./types";

/**
 * `phone_life`: what phones do all day when nothing is happening. Baking months of calls and
 * movements for every phone in town would be far too much, so this generator makes none at bake.
 * It works when records are requested instead: the resolver asks for the days it needs, and the
 * events join the world log (WorldRuntime.ordinaryEvents) like any other background.
 *
 * Every ordinary call and movement is a fixed function of the case seed, the phones, the day and
 * the story log up to that moment. So it doesn't matter what was asked first, or how often, and
 * both phones of a call always have the same call.
 *
 * The story wins:
 *   - a phone is where the log puts it, and takes its time getting there and back
 *   - one that is off, or left lying somewhere (`phone_stationary`), sends and answers nothing
 *   - so does a dead person's phone. It lies where it was when they died until the log moves it,
 *     and gets what others still send
 *   - nobody answers an ordinary call in the middle of a story event of theirs
 *   - from T0 on the case's people get and send only texts and calls that go unanswered, since what
 *     they are doing then depends on the player
 *   - two of the case's people have no ordinary contact unless `contacts` says so, so that a record
 *     never shows a link between them that the author didn't intend
 */

const Contact = z
  .strictObject({
    between: z.tuple([CharId, CharId]),
    /** On an average day. */
    texts: z.number().min(0),
    calls: z.number().min(0),
    since: GameTime.optional(),
    until: GameTime.optional(),
  })
  .refine((c) => c.between[0] !== c.between[1], { message: "Contact is between two different people", path: ["between"] });

export const PhoneLifeConfig = z.strictObject({
  id: GenId,
  type: z.literal("phone_life"),
  description: z.string().optional(),
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  /** The case's people who are ordinarily in touch with each other. */
  contacts: z.array(Contact).default([]),
});
export type PhoneLifeConfig = z.infer<typeof PhoneLifeConfig>;

export const phoneLife: GeneratorDef<PhoneLifeConfig> = {
  type: "phone_life",
  schema: PhoneLifeConfig,
  check(config, h) {
    h.subsystem(PHONE, ["type"]);
    config.contacts.forEach((c, i) => c.between.forEach((p, j) => h.ref(p, ["contacts", i, "between", j], "char")));
  },
  checkRules(_config, rules, err) {
    if (!rules.background.phones) err(["type"], "phone_life needs world rules background.phones");
  },
  // See above: its events are made when records are requested.
  generate: () => ({ entities: [], events: [], producedBy: new Map(), stats: {} }),
};

// ---------- At run time ----------

const DAY = 1440;
/** A gap this short between two stays in one area is the same stay. */
const SAME_STAY = 20;
/** Going home between two places isn't worth it for less than this, travel aside. */
const WORTH_IT = 15;
const MESSAGES_PER_THREAD = 2.5;

interface Span {
  from: GameTime;
  to: GameTime;
}

/** A stretch of time a phone spent in one tower's area, and the events that put it there. */
export interface Stay extends Span {
  area: string;
  events: WorldEvent[];
}

interface Fix extends Span {
  location: string;
  event: WorldEvent;
  /** It sets off at `to` (the start of a journey). */
  leaves: boolean;
}

interface PhoneInfo {
  id: string;
  person: string | undefined;
  /** One of the case's own people (not a business, nobody from the background). */
  story: boolean;
  home: string | undefined;
  /** A business line: never moves. */
  fixed: boolean;
  job: { area: string; start: number; end: number } | undefined;
}

interface Contacted {
  other: string;
  texts: number;
  calls: number;
  business: boolean;
  since?: GameTime | undefined;
  until?: GameTime | undefined;
}

/** A call or text as someone tried to make it. `minutes` is 0 for a text and for a call nobody picked up. */
interface Attempt {
  id: string;
  t: GameTime;
  minutes: number;
  from: string;
  to: string;
  type: typeof CALL | typeof TEXT;
  content?: string;
}

/** Time in one area, before what the log says about the phone being off is taken out. */
type Piece = Span & { area: string; events: WorldEvent[] };

const overlap = (a: Span, b: Span) => a.from < b.to && b.from < a.to;
const key = (t: number) => (t < 0 ? `m${-t}` : `p${t}`);

/** Whose phone it is: the person who uses it, or else its owner. */
export function phoneOwner(phone: Entity | Character): string | undefined {
  return (phone.links.find((l) => l.rel === USED_BY) ?? phone.links.find((l) => l.rel === OWNED_BY))?.to;
}

/** Location → the tower whose area it is in: its own, or that of what it is part of. */
export function towerMap(entities: Iterable<Entity | Character>): Map<string, string> {
  const places = new Map<string, Entity | Character>();
  for (const e of entities) if (e.kind === "location") places.set(e.id, e);
  const out = new Map<string, string>();
  for (const id of places.keys()) {
    const seen = new Set<string>();
    for (let at: string | undefined = id; at !== undefined && !seen.has(at); ) {
      seen.add(at);
      const e = places.get(at);
      const tower = e?.links.find((l) => l.rel === SERVED_BY)?.to;
      if (tower) {
        out.set(id, tower);
        break;
      }
      at = e?.links.find((l) => l.rel === PART_OF)?.to;
    }
  }
  return out;
}

const cache = new WeakMap<BakedCase, PhoneLife>();

export class PhoneLife {
  private readonly rng: Rng;
  private readonly town: Town;
  private readonly anchor: CalendarAnchor;
  private readonly rules: BackgroundPhones | undefined;
  private readonly config: PhoneLifeConfig | undefined;
  readonly travel: TravelTime;
  readonly towerOf: ReadonlyMap<string, string>;
  /** Tower → a place in its area, to measure travel from. */
  private readonly placeIn = new Map<string, string>();
  private readonly towers: { id: string; homes: number; jobs: number }[];
  private readonly phones = new Map<string, PhoneInfo>();
  private readonly carriedBy = new Map<string, string>();
  private readonly contacts = new Map<string, Contacted[]>();
  private readonly shiftsOf = new Map<string, { from: GameTime; to: GameTime; area: string }[]>();
  private readonly attempts = new Map<string, Attempt[]>();
  private readonly volume: number;

  static of(baked: BakedCase): PhoneLife {
    let life = cache.get(baked);
    if (!life) cache.set(baked, (life = new PhoneLife(baked)));
    return life;
  }

  private constructor(private readonly b: BakedCase) {
    this.rng = new Rng(b.bake.seed).fork("phone_life");
    this.town = new Town(b, b.bake.seed);
    this.anchor = b.manifest.t0Calendar ? parseT0Calendar(b.manifest.t0Calendar) : { t0MinuteOfDay: 0, t0Weekday: 1 };
    this.rules = b.worldRules.background.phones;
    this.config = b.generators.find((g): g is PhoneLifeConfig => g.type === "phone_life");
    this.volume = effectiveNoise(b.worldRules.noise, b.manifest.noise).backgroundVolume?.[PHONE as never] ?? 1;
    this.travel = makeTravelTime(b.travel, b.worldRules.travel.defaultMinutes);
    this.towerOf = towerMap(b.entities.values());
    for (const [place, tower] of [...this.towerOf].sort(([a], [c]) => (a < c ? -1 : 1))) if (!this.placeIn.has(tower)) this.placeIn.set(tower, place);
    const weight = (e: Entity | Character, attr: string) => (typeof e.attrs[attr] === "number" ? (e.attrs[attr] as number) : 1);
    this.towers = [...b.entities.values()]
      .filter((e) => e.kind === "source" && e.attrs["sourceType"] === CELL_TOWER && this.placeIn.has(e.id))
      .map((e) => ({ id: e.id, homes: weight(e, HOMES), jobs: weight(e, JOBS) }))
      .sort((x, y) => (x.id < y.id ? -1 : 1));
    for (const e of b.events) {
      const area = e.type === "shift" && e.location ? this.towerOf.get(e.location) : undefined;
      const who = e.payload["employee"];
      if (area === undefined || typeof who !== "string" || e.tEnd === undefined) continue;
      this.shiftsOf.set(who, [...(this.shiftsOf.get(who) ?? []), { from: e.t, to: e.tEnd, area }]);
    }
    const background = new Set(b.generatedEntities.map((e) => e.id));
    for (const e of b.entities.values()) if (e.kind === "phone") this.phones.set(e.id, this.describe(e, background));
    for (const id of this.allPhones()) {
      const { person } = this.phones.get(id)!;
      if (person !== undefined && !this.carriedBy.has(person)) this.carriedBy.set(person, id);
    }
    this.introduce(background);
  }

  // ---------- Who they are ----------

  private drawArea(rng: Rng, by: "homes" | "jobs"): string | undefined {
    const list = this.towers.filter((t) => t[by] > 0).map((t) => [t.id, t[by]] as const);
    return list.length === 0 ? undefined : rng.weighted(list);
  }

  private describe(phone: Entity | Character, background: ReadonlySet<string>): PhoneInfo {
    // A business line stays at the business, whoever picks it up.
    const business = phone.links.find((l) => l.rel === OWNED_BY && parseId(l.to)?.kind === "org")?.to;
    const owner = business ?? phoneOwner(phone);
    const who = owner === undefined ? undefined : this.b.entities.get(owner);
    // Where they live and work is the same in every case set in the town.
    const rng = this.town.rngFor(phone.id).fork(`who:${phone.id}`);
    // Every draw is made whoever it is, so a case that says where one person works moves nobody else.
    const drawn = { home: this.drawArea(rng, "homes"), works: rng.chance(this.rules?.employed ?? 0), job: this.drawArea(rng, "jobs"), start: rng.int(84, 114) * 5, hours: rng.int(7, 9) };
    const placeOf = (org: string) => this.b.entities.get(org)?.links.find((l) => l.rel === "located_at")?.to;
    const areaOf = (place: string | undefined) => (place === undefined ? undefined : this.placeIn.has(place) ? place : this.towerOf.get(place));
    if (who?.kind !== "character") {
      return { id: phone.id, person: undefined, story: false, home: areaOf(owner === undefined ? undefined : placeOf(owner)) ?? drawn.job, fixed: true, job: undefined };
    }
    const employer = who.links.filter((l) => ["employed_by", "manages", "owns"].includes(l.rel)).map((l) => areaOf(placeOf(l.to))).find((a) => a !== undefined);
    const area = employer ?? (drawn.works ? drawn.job : undefined);
    return {
      id: phone.id,
      person: who.id,
      story: !background.has(who.id),
      home: who.attrs[OUT_OF_AREA] === true ? undefined : (areaOf(who.links.find((l) => l.rel === LIVES_AT)?.to) ?? drawn.home),
      fixed: false,
      job: area === undefined ? undefined : { area, start: drawn.start, end: drawn.start + drawn.hours * 60 },
    };
  }

  /** Decides who keeps in touch with whom. Contact always goes both ways. */
  private introduce(background: ReadonlySet<string>): void {
    if (!this.rules || !this.config) return;
    const link = (a: string, b: string, c: Omit<Contacted, "other">) => {
      for (const [x, y] of [[a, b], [b, a]] as const) this.contacts.set(x, [...(this.contacts.get(x) ?? []), { other: y, ...c }]);
    };
    const all = [...this.phones.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    const ordinary = this.rng.fork("ring").shuffle(all.filter((p) => p.person !== undefined && background.has(p.person)).map((p) => p.id));
    const tiers = this.rules.contacts;
    // Background people stand in a ring and know their neighbors: the next one best.
    if (ordinary.length > 2 * tiers.length) {
      ordinary.forEach((p, i) => tiers.forEach((t, j) => link(p, ordinary[(i + j + 1) % ordinary.length]!, { ...t, business: false })));
    }
    for (const p of all) {
      const business = p.person === undefined;
      if (!business && !p.story) continue;
      const rates = business ? Array.from({ length: this.rules.business.customers }, () => ({ texts: 0, calls: this.rules!.business.calls })) : tiers.flatMap((t) => [t, t]);
      const own = this.rng.fork(`knows:${p.id}`);
      const met = new Set<string>();
      for (const r of rates) {
        if (met.size >= ordinary.length) break;
        let other = own.pick(ordinary);
        while (met.has(other)) other = own.pick(ordinary);
        met.add(other);
        link(p.id, other, { ...r, business });
      }
    }
    const phoneOf = (person: string) => all.find((p) => p.person === person)?.id;
    for (const c of this.config.contacts) {
      const [a, b] = c.between.map(phoneOf);
      if (a && b) link(a, b, { texts: c.texts, calls: c.calls, business: false, since: c.since, until: c.until });
    }
  }

  // ---------- Ordinary calls and texts ----------

  private dayOf(t: GameTime): number {
    return Math.floor((t + this.anchor.t0MinuteOfDay) / DAY);
  }

  private midnight(day: number): GameTime {
    return day * DAY - this.anchor.t0MinuteOfDay;
  }

  /** What two phones would say to each other that day, if nothing got in the way. */
  private pairDay(a: string, b: string, c: Contacted, day: number): Attempt[] {
    const [x, y] = a < b ? [a, b] : [b, a];
    const name = `${x}|${y}|${day}`;
    const known = this.attempts.get(name);
    if (known) return known;
    const out: Attempt[] = [];
    const rng = this.rng.fork(`talk:${name}`);
    const m = this.midnight(day);
    const slug = (id: string) => id.slice(id.indexOf(".") + 1);
    const add = (e: Omit<Attempt, "id">) => {
      const w = this.config!.window;
      const ok = e.t >= Math.max(w.from, c.since ?? w.from) && e.t < Math.min(w.to, c.until ?? w.to);
      if (ok) out.push({ id: `${this.b.manifest.id}:evt.gen.talk.${slug(x)}.${slug(y)}.${key(day)}.${out.length + 1}`, ...e });
    };
    /** How often something happens that happens `rate` times on an average day. */
    const times = (rate: number) => {
      const r = rate * this.volume;
      let n = 0;
      while (n < 8 && rng.chance(r / (1 + r))) n++;
      return n;
    };
    const business = c.business ? [x, y].find((p) => this.phones.get(p)!.person === undefined)! : undefined;
    for (let n = times(c.texts / MESSAGES_PER_THREAD); n > 0; n--) {
      let t = m + rng.int(450, 1310);
      let mine = rng.chance(0.5);
      for (let k = rng.int(1, 4); k > 0; k--) {
        add({ t, minutes: 0, from: mine ? x : y, to: mine ? y : x, type: TEXT, content: rng.pick(this.rules!.texts) });
        t += rng.int(1, 9);
        if (rng.chance(0.75)) mine = !mine;
      }
    }
    for (let n = times(c.calls); n > 0; n--) {
      const t = m + (business ? rng.int(480, 1080) : rng.int(480, 1280));
      const first = business ? (rng.chance(0.85) ? business === y : business === x) : rng.chance(0.5);
      const long = rng.weighted([[[1, 4], 5], [[5, 15], 3], [[16, 45], business ? 0 : 2]] as const);
      const minutes = rng.int(long[0], long[1]);
      add({ t, minutes: rng.chance(this.rules!.missed) ? 0 : minutes, from: first ? x : y, to: first ? y : x, type: CALL });
    }
    if (this.attempts.size > 100_000) this.attempts.clear();
    this.attempts.set(name, out);
    return out;
  }

  private attemptsOf(phone: string, day: number): Attempt[] {
    return (this.contacts.get(phone) ?? []).flatMap((c) => this.pairDay(phone, c.other, c, day));
  }

  /** The ordinary calls and texts of a phone over [from, to], given the story so far. */
  talk(phone: string, from: GameTime, to: GameTime, story: StoryLog): WorldEvent[] {
    const out: WorldEvent[] = [];
    for (let day = this.dayOf(from); day <= this.dayOf(to); day++) {
      for (const a of this.attemptsOf(phone, day)) {
        if (a.t < from || a.t > to) continue;
        const e = this.settle(a, day, story);
        if (e) out.push(e);
      }
    }
    return out.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
  }

  /** Whether no ordinary call of a phone's touches [from, to], whatever the story has it doing. */
  quiet(phone: string, from: GameTime, to: GameTime): boolean {
    for (let day = this.dayOf(from - 60); day <= this.dayOf(to); day++) {
      if (this.attemptsOf(phone, day).some((a) => a.type === CALL && a.t <= to && a.t + a.minutes >= from)) return false;
    }
    return true;
  }

  private settle(a: Attempt, day: number, story: StoryLog): WorldEvent | undefined {
    if (story.silent(a.from, a.t)) return undefined;
    const span = { from: a.t, to: a.t + Math.max(1, a.minutes) };
    const ends = [a.from, a.to];
    const unanswered = () =>
      a.minutes === 0 ||
      story.silent(a.to, a.t) ||
      ends.some((p) => {
        const info = this.phones.get(p)!;
        if (info.story && a.t + a.minutes >= 0) return true;
        if (story.busy(p, info.person, span)) return true;
        return this.attemptsOf(p, day).some((o) => o.type === CALL && o.id !== a.id && overlap(span, { from: o.t, to: o.t + Math.max(1, o.minutes) }));
      });
    const answered = a.type === CALL && !unanswered();
    return {
      id: a.id,
      t: a.t,
      ...(answered ? { tEnd: a.t + a.minutes } : {}),
      type: a.type,
      actors: ends,
      payload: a.type === TEXT ? { content: a.content! } : { answered },
      tags: ["background"],
      facts: [],
      conveys: [],
    } as unknown as WorldEvent;
  }

  // ---------- Where phones are ----------

  private between(a: string, b: string): number {
    return a === b ? 0 : this.travel(this.placeIn.get(a)!, this.placeIn.get(b)!);
  }

  /** An ordinary day of a phone's: which areas it is in, from midnight to midnight. */
  private ordinaryDay(p: PhoneInfo, day: number): { area: string; from: GameTime; to: GameTime }[] {
    const m = this.midnight(day);
    const w = this.config?.window;
    if (!w || p.home === undefined || m + DAY <= w.from || m >= w.to) return [];
    const home = p.home;
    if (p.fixed) return [{ area: home, from: m, to: m + DAY }];
    const rng = this.rng.fork(`day:${p.id}:${day}`);
    const jitter = [rng.int(0, 12), rng.int(2, 25)] as const;
    const out = { goes: rng.next(), area: this.drawArea(rng, "jobs")!, at: rng.int(600, 960), stays: rng.int(30, 150), errand: rng.int(20, 80) };
    const away: { area: string; from: GameTime; to: GameTime }[] = [];
    const shifts = p.person === undefined ? undefined : this.shiftsOf.get(p.person);
    if (shifts) for (const s of shifts) if (s.from >= m && s.from < m + DAY) away.push({ area: s.area, from: s.from - jitter[0], to: s.to + jitter[1] });
    if (!shifts && p.job && !isWeekend(clockAt(m, this.anchor).weekday)) away.push({ area: p.job.area, from: m + p.job.start - jitter[0], to: m + p.job.end + jitter[1] });
    const outings = this.rules!.outings;
    if (away.length === 0 && out.goes < outings.dayOff) away.push({ area: out.area, from: m + out.at, to: m + out.at + out.stays });
    const done = Math.max(m, ...away.map((x) => x.to));
    if (away.length > 0 && done > m && done < m + 1110 && out.goes < outings.evening && away[0]!.area !== out.area) {
      const t = done + this.between(away.at(-1)!.area, out.area) + 5;
      away.push({ area: out.area, from: t, to: t + out.errand });
    }
    away.sort((a, b) => a.from - b.from);

    const stays: { area: string; from: GameTime; to: GameTime }[] = [];
    let homeFrom = m;
    for (const a of away) {
      const prev = stays.at(-1);
      const leave = a.from - this.between(home, a.area);
      if (a.to + this.between(a.area, home) > m + DAY) continue;
      if (leave > homeFrom) stays.push({ area: home, from: homeFrom, to: leave });
      else if (prev && a.from - this.between(prev.area, a.area) >= prev.to) prev.to = a.from - this.between(prev.area, a.area);
      else continue;
      stays.push(a);
      homeFrom = a.to + this.between(a.area, home);
    }
    stays.push({ area: home, from: homeFrom, to: m + DAY });
    return stays;
  }

  /** The area an ordinary day has the phone in at `t`, or where it was last. */
  private usualArea(p: PhoneInfo, t: GameTime): string | undefined {
    return this.ordinaryDay(p, this.dayOf(t)).filter((s) => s.from <= t).at(-1)?.area;
  }

  /** Story fixes close enough together that the phone didn't go back to its ordinary day between them. */
  private outingsOf(p: PhoneInfo, fixes: readonly Fix[]): Fix[][] {
    const out: Fix[][] = [];
    for (const f of fixes) {
      const last = out.at(-1)?.at(-1);
      const usual = last && this.usualArea(p, last.to);
      const detour = last && usual !== undefined ? this.toArea(last.location, usual) + this.toArea(f.location, usual) + WORTH_IT : 0;
      if (last && f.from - last.to < detour) out.at(-1)!.push(f);
      else out.push([f]);
    }
    return out;
  }

  private toArea(location: string, area: string): number {
    return this.towerOf.get(location) === area ? 0 : this.travel(location, this.placeIn.get(area)!);
  }

  /** Where a phone was over [from, to]: its stays in each tower's area, in order. Nothing while it is off or on the road. */
  stays(phone: string, from: GameTime, to: GameTime, story: StoryLog): Stay[] {
    const p = this.phones.get(phone);
    if (!p || from > to) return [];
    const fixes = story.fixesOf(phone);
    const died = story.ownerDiedAt(phone);
    let pieces: Piece[];
    if (died === undefined || to <= died) pieces = this.carried(p, from, to, fixes);
    else {
      const before = fixes.filter((f) => f.from <= died).map((f) => ({ ...f, to: Math.min(f.to, died) }));
      pieces = [
        ...(from <= died ? this.carried(p, from, died, before).map((x) => ({ ...x, to: Math.min(x.to, died) })).filter((x) => x.from <= x.to) : []),
        ...this.left(p, died, before, fixes.filter((f) => f.to > died)),
      ];
    }
    const off = story.offSpans(phone);
    const out: Stay[] = [];
    for (const s of pieces.sort((a, b) => a.from - b.from || a.to - b.to)) {
      // It is off: what is left is the part before, or after.
      const gap = off.find((o) => o.from < s.to && s.from <= o.to);
      const start = gap && s.from > gap.from ? gap.to : s.from;
      const end = gap && s.from <= gap.from ? gap.from : s.to;
      if (start > end || end < from || start > to) continue;
      const prev = out.at(-1);
      if (prev && prev.area === s.area && start - prev.to <= SAME_STAY && !off.some((o) => o.from >= prev.to && o.from < start)) {
        prev.to = Math.max(prev.to, end);
        prev.events.push(...s.events);
      } else out.push({ area: s.area, from: start, to: end, events: [...s.events] });
    }
    return out.map((s) => ({ ...s, from: Math.max(s.from, from), to: Math.min(s.to, to) }));
  }

  /** Where a phone lies once its owner is dead: where it was, then wherever the log puts it, each until the next. */
  private left(p: PhoneInfo, died: GameTime, before: readonly Fix[], after: readonly Fix[]): Piece[] {
    const last = this.carried(p, died - DAY, died, before).filter((x) => x.from <= died).sort((a, b) => a.from - b.from || a.to - b.to).at(-1);
    const out: Piece[] = [];
    let at: (Piece & { place: string; leaves: boolean }) | undefined = last && { area: last.area, from: died, to: died, events: [this.contact(p.id, last.area, died)], place: before.at(-1)?.to === died ? before.at(-1)!.location : this.placeIn.get(last.area)!, leaves: false };
    const until = (t: GameTime) => {
      if (at) out.push({ area: at.area, from: at.from, to: at.leaves ? at.to : Math.max(at.to, t), events: at.events });
    };
    for (const f of after) {
      if (at) until(f.from - this.travel(at.place, f.location));
      const area = this.towerOf.get(f.location);
      at = area === undefined ? undefined : { area, from: Math.max(f.from, died), to: f.to, events: [f.event], place: f.location, leaves: f.leaves };
    }
    until(Number.POSITIVE_INFINITY);
    return out;
  }

  /** The areas a phone was in over the days of [from, to], in someone's pocket. */
  private carried(p: PhoneInfo, from: GameTime, to: GameTime, fixes: readonly Fix[]): Piece[] {
    const fixed: Piece[] = [];
    const taken: Span[] = [];
    for (const trip of this.outingsOf(p, fixes)) {
      const [first, last] = [trip[0]!, trip.at(-1)!];
      const before = this.usualArea(p, first.from);
      const after = this.usualArea(p, last.to);
      taken.push({ from: first.from - (before === undefined ? 0 : this.toArea(first.location, before)), to: last.to + (after === undefined ? 0 : this.toArea(last.location, after)) });
      trip.forEach((f, i) => {
        const area = this.towerOf.get(f.location);
        const next = trip[i + 1];
        const leave = next && !f.leaves ? Math.max(f.to, next.from - this.travel(f.location, next.location)) : f.to;
        if (area !== undefined) fixed.push({ area, from: f.from, to: leave, events: [f.event] });
      });
    }
    const usual: Piece[] = [];
    for (let day = this.dayOf(from); day <= this.dayOf(to); day++) {
      for (const s of this.ordinaryDay(p, day)) {
        let pieces: Span[] = [{ from: s.from, to: s.to }];
        for (const t of taken) pieces = pieces.flatMap((x) => (x.from < t.to && t.from < x.to ? [{ from: x.from, to: t.from }, { from: t.to, to: x.to }] : [x])).filter((x) => x.to > x.from);
        for (const x of pieces) usual.push({ area: s.area, ...x, events: [this.contact(p.id, s.area, x.from)] });
      }
    }
    return [...usual, ...fixed];
  }

  private contact(phone: string, area: string, t: GameTime): WorldEvent {
    return {
      id: `${this.b.manifest.id}:evt.gen.cell.${phone.slice(phone.indexOf(".") + 1)}.${key(t)}`,
      t,
      type: CELL_CONTACT,
      actors: [phone],
      payload: { area },
      tags: ["background"],
      facts: [],
      conveys: [],
    } as unknown as WorldEvent;
  }

  /** Who someone is ordinarily in touch with. */
  contactsOf(person: string): string[] {
    const phone = this.carriedBy.get(person);
    const others = phone === undefined ? [] : (this.contacts.get(phone) ?? []).map((c) => this.phones.get(c.other)?.person);
    return [...new Set(others.filter((p) => p !== undefined && p !== person) as string[])].sort();
  }

  /** The phone someone carries. */
  phoneOf(person: string): string | undefined {
    return this.carriedBy.get(person);
  }

  /** Whether the one who carries a phone has work to go to. */
  hasJob(phone: string): boolean {
    return this.phones.get(phone)?.job !== undefined;
  }

  /** Whether someone is at their job at `t`: by the schedule, or else by the hours they ordinarily work. Undefined if nothing says. */
  atWork(person: string, t: GameTime): boolean | undefined {
    if (this.shiftsOf.has(person)) return this.onShift(person, t);
    const p = this.phones.get(this.carriedBy.get(person) ?? "");
    if (!this.config || !p) return undefined;
    if (!p.job || isWeekend(clockAt(t, this.anchor).weekday)) return false;
    const m = this.midnight(this.dayOf(t));
    return t >= m + p.job.start && t < m + p.job.end;
  }

  /** Whether someone is at home at `t`, as far as their phone tells. Undefined if it doesn't. */
  atHome(person: string, t: GameTime, story: StoryLog): boolean | undefined {
    const p = this.phones.get(this.carriedBy.get(person) ?? "");
    if (!this.config || p?.home === undefined || story.silent(p.id, t)) return undefined;
    return this.atWork(person, t) !== true && this.stays(p.id, t, t, story).some((s) => s.area === p.home);
  }

  /** Whether the schedule has someone at work at `t`. */
  onShift(person: string, t: GameTime): boolean {
    return (this.shiftsOf.get(person) ?? []).some((s) => s.from <= t && t < s.to);
  }

  /** Every phone there is, in a fixed order. */
  allPhones(): string[] {
    return [...this.phones.keys()].sort();
  }
}

/** What the world log says about phones and the people carrying them, up to now. */
export class StoryLog {
  private readonly fixes = new Map<string, Fix[]>();
  private readonly off = new Map<string, Span[]>();
  private readonly still = new Map<string, Span[]>();
  private readonly busyWith = new Map<string, Span[]>();
  private readonly ownerDied = new Map<string, GameTime>();

  /**
   * `events` in time order. The background occupies nobody, except where it lists people's phones
   * (a bus trip): then they did go, and their phones went with them.
   */
  constructor(b: Pick<BakedCase, "vocabulary" | "entities" | "generatedBy" | "derivedBy">, readonly events: readonly WorldEvent[]) {
    const add = <T>(map: Map<string, T[]>, id: string, x: T) => {
      const list = map.get(id);
      if (list) list.push(x);
      else map.set(id, [x]);
    };
    for (const e of events) {
      if (b.derivedBy.has(e.id)) continue;
      const phones = e.actors.filter((a) => parseId(a)?.kind === "phone");
      if (phones.length === 0 && b.generatedBy.has(e.id)) continue;
      const span = { from: e.t, to: e.tEnd ?? e.t };
      if (span.to > span.from) for (const a of e.actors) add(this.busyWith, a, span);
      if (phones.length === 0) continue;
      const placed = placementsOf(b.vocabulary, e).filter((p) => phones.includes(p.entity));
      for (const p of placed) {
        const leaves = placed.some((q) => q.entity === p.entity && q.t > p.t);
        add(this.fixes, p.entity, { location: p.location, from: p.t, to: p.tEnd, event: e, leaves });
      }
      for (const p of phones) {
        if (e.type === PHONE_STATIONARY) add(this.still, p, span);
        if (e.type === PHONE_OFF) add(this.off, p, { from: e.t, to: Number.POSITIVE_INFINITY });
        const last = this.off.get(p)?.at(-1);
        if (e.type === PHONE_ON && last) last.to = e.t;
      }
    }
    for (const list of this.fixes.values()) list.sort((a, b) => a.from - b.from || a.to - b.to);
    const died = deathsIn(events);
    if (died.size === 0) return;
    for (const e of b.entities.values()) {
      const t = e.kind === "phone" ? died.get(phoneOwner(e) ?? "") : undefined;
      if (t !== undefined) this.ownerDied.set(e.id, t);
    }
  }

  /** When the person whose phone it is died. From then on nobody carries it, unless the log says so. */
  ownerDiedAt(phone: string): GameTime | undefined {
    return this.ownerDied.get(phone);
  }

  fixesOf(phone: string): readonly Fix[] {
    return this.fixes.get(phone) ?? [];
  }

  offSpans(phone: string): readonly Span[] {
    return this.off.get(phone) ?? [];
  }

  /** Off, lying somewhere without its owner, or its owner is dead. */
  silent(phone: string, t: GameTime): boolean {
    return t > (this.ownerDied.get(phone) ?? t) || [...this.offSpans(phone), ...(this.still.get(phone) ?? [])].some((s) => t >= s.from && t < s.to);
  }

  busy(phone: string, person: string | undefined, span: Span): boolean {
    return [phone, person].some((x) => x !== undefined && (this.busyWith.get(x) ?? []).some((s) => overlap(s, span)));
  }
}
