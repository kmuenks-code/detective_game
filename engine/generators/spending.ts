import { z } from "zod";
import { cents, holderOf } from "../bake/accounts";
import type { BakedCase } from "../bake/bake";
import { Town } from "../bake/town";
import { clockAt, isWeekend, parseT0Calendar, type CalendarAnchor } from "../model/calendar";
import type { Character } from "../model/character";
import { deathsIn } from "../model/death";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import { CharId, GenId, idOfKinds, parseId } from "../model/ids";
import { GameTime } from "../model/time";
import { effectiveNoise, type BackgroundSpending } from "../model/world-rules";
import { Rng } from "../rng/rng";
import { COVERS } from "../subsystems/core.vocab";
import { ACCOUNT_TYPE, CARD_TRANSACTION, CASH_DEPOSIT, FINANCIAL, SELLS, TRANSFER, type AccountType } from "../subsystems/financial.vocab";
import { nestedPlaces } from "../subsystems/places";
import { PhoneLife, type Stay, type StoryLog } from "./phone-life";
import type { GeneratorDef } from "./types";
import { minuteOf } from "./workplace";

/**
 * `spending`: what goes in and out of everyone's accounts when nothing is happening. Like
 * `phone_life` it makes nothing at bake: the days a request asks for are made then, as a fixed
 * function of the case seed, the holder, the day and the story log, and join the world log.
 *
 * The story wins:
 *   - people shop where their phone is at that minute (phone_life), and only at shops no camera
 *     covers, since the footage wouldn't show them
 *   - nobody shops on a shift, in the middle of a story event, or while their phone is off or left
 *     somewhere, and the dead don't
 *   - from T0 on the case's people and businesses have only what comes and goes by itself (pay,
 *     bills): what else they do then depends on the player
 *   - nothing moves on a savings account unless the story moves it, and that goes for everyone
 *
 * `unused` is for someone who stops using their cards before T0, `without` for someone who doesn't
 * have, or doesn't pay, an ordinary bill.
 */

export const SpendingConfig = z.strictObject({
  id: GenId,
  type: z.literal("spending"),
  description: z.string().optional(),
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
  /** People who make no ordinary purchases over a time. What comes and goes by itself goes on. */
  unused: z.array(z.strictObject({ who: CharId, from: GameTime, to: GameTime.optional() })).default([]),
  /** Ordinary bills (world rules `background.spending`) that a person or business never pays. */
  without: z.array(z.strictObject({ who: idOfKinds(["char", "org"]), payee: z.string().trim().min(1) })).default([]),
});
export type SpendingConfig = z.infer<typeof SpendingConfig>;

export const spending: GeneratorDef<SpendingConfig> = {
  type: "spending",
  schema: SpendingConfig,
  check(config, h) {
    h.subsystem(FINANCIAL, ["type"]);
    config.unused.forEach((u, i) => h.ref(u.who, ["unused", i, "who"], "char"));
    config.without.forEach((x, i) => h.ref(x.who, ["without", i, "who"]));
  },
  checkRules(config, rules, err) {
    const r = rules.background.spending;
    if (!r) return err(["type"], "spending needs world rules background.spending");
    config.without.forEach((x, i) => {
      const payees = (parseId(x.who)?.kind === "org" ? r.business.bills : r.bills).map((b) => b.payee);
      if (!payees.includes(x.payee)) err(["without", i, "payee"], `No ordinary bill goes to "${x.payee}" (there are: ${payees.join(", ")})`);
    });
  },
  // See above: its events are made when records are requested.
  generate: () => ({ entities: [], events: [], producedBy: new Map(), stats: {} }),
};

const DAY = 1440;
const MONTH = 30;
const FRIDAY = 5;
/** Moments of the day someone might get round to an errand. */
const TRIES = 6;
/** When a bank's counter is open: 09:30 to 16:30. */
const BANKING_HOURS = [570, 990] as const;

interface Shop {
  org: string;
  place: string;
  area: string;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
const cache = new WeakMap<BakedCase, Spending>();

export class Spending {
  private readonly rng: Rng;
  private readonly town: Town;
  private readonly anchor: CalendarAnchor;
  private readonly rules: BackgroundSpending | undefined;
  private readonly config: SpendingConfig | undefined;
  private readonly life: PhoneLife;
  private readonly volume: number;
  private readonly background: ReadonlySet<string>;
  private readonly accounts = new Map<string, Partial<Record<AccountType, string>>>();
  private readonly shops = new Map<string, Shop[]>();

  static of(baked: BakedCase): Spending {
    let s = cache.get(baked);
    if (!s) cache.set(baked, (s = new Spending(baked)));
    return s;
  }

  private constructor(private readonly b: BakedCase) {
    this.rng = new Rng(b.bake.seed).fork("spending");
    this.town = new Town(b, b.bake.seed);
    this.anchor = b.manifest.t0Calendar ? parseT0Calendar(b.manifest.t0Calendar) : { t0MinuteOfDay: 0, t0Weekday: 1 };
    this.rules = b.worldRules.background.spending;
    this.config = b.generators.find((g): g is SpendingConfig => g.type === "spending");
    this.life = PhoneLife.of(b);
    this.volume = effectiveNoise(b.worldRules.noise, b.manifest.noise).backgroundVolume?.[FINANCIAL as never] ?? 1;
    this.background = new Set(b.generatedEntities.map((e) => e.id));
    const all = [...b.entities.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
    for (const e of all) {
      const holder = e.kind === "account" ? holderOf(e) : undefined;
      if (holder === undefined) continue;
      const own = this.accounts.get(holder) ?? {};
      own[e.attrs[ACCOUNT_TYPE] as AccountType] ??= e.id;
      this.accounts.set(holder, own);
    }
    const watched = new Set(all.filter((e) => e.kind === "source" && e.attrs["sourceType"] === "cctv").flatMap((e) => e.links.filter((l) => l.rel === COVERS).map((l) => l.to as string)));
    for (const e of all) {
      const sells = e.kind === "organization" ? e.attrs[SELLS] : undefined;
      const place = e.links.find((l) => l.rel === "located_at")?.to;
      const area = place === undefined ? undefined : this.life.towerOf.get(place);
      if (typeof sells !== "string" || place === undefined || area === undefined) continue;
      if ([...nestedPlaces(all, place)].some((p) => watched.has(p))) continue;
      this.shops.set(sells, [...(this.shops.get(sells) ?? []), { org: e.id, place, area }]);
    }
  }

  /** Everything ordinary on all the accounts of a person or business over [from, to], in order. */
  of(holder: string, from: GameTime, to: GameTime, story: StoryLog): WorldEvent[] {
    const who = this.b.entities.get(holder);
    const w = this.config?.window;
    if (!who || !this.rules || !w || !this.accounts.has(holder)) return [];
    const lo = Math.max(from, w.from);
    const hi = Math.min(to, w.to - 1);
    if (lo > hi) return [];
    const first = this.dayOf(lo);
    const last = this.dayOf(hi);
    const out: WorldEvent[] = [];
    if (who.kind === "character") {
      const phone = this.life.phoneOf(holder);
      // Whole days with one to spare on either side, so that how a request cuts up the time changes nothing.
      const stays = phone === undefined ? [] : this.life.stays(phone, this.midnight(first - 1), this.midnight(last + 2), story);
      const died = deathsIn(story.events).get(holder) ?? Number.POSITIVE_INFINITY;
      for (let day = first; day <= last; day++) out.push(...this.personDay(who as Character, phone, day, stays, died, story));
    } else {
      for (let day = first; day <= last; day++) out.push(...this.businessDay(who, day));
    }
    return out.filter((e) => e.t >= lo && e.t <= hi).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
  }

  private dayOf(t: GameTime): number {
    return Math.floor((t + this.anchor.t0MinuteOfDay) / DAY);
  }

  private midnight(day: number): GameTime {
    return day * DAY - this.anchor.t0MinuteOfDay;
  }

  /** Makes a day's events. They are numbered whether they are kept or not, so one left out renames no other. */
  private maker(holder: string, day: number) {
    const out: WorldEvent[] = [];
    const p = parseId(holder)!;
    const prefix = `${this.b.manifest.id}:evt.gen.spend.${p.namespace.replace(/-/g, "_")}.${p.kind}.${p.slug}.${day < 0 ? `m${-day}` : `p${day}`}`;
    let n = 0;
    const add = (keep: boolean, t: GameTime, account: string | undefined, type: string, payload: Record<string, unknown>, location?: string) => {
      const id = `${prefix}.${++n}`;
      if (!keep || account === undefined) return;
      out.push({ id, t, type, actors: [account], ...(location === undefined ? {} : { location }), payload, tags: ["background"], facts: [], conveys: [] } as unknown as WorldEvent);
    };
    return { out, add };
  }

  private personDay(who: Character, phone: string | undefined, day: number, stays: readonly Stay[], died: GameTime, story: StoryLog): WorldEvent[] {
    const rules = this.rules!;
    const own = this.accounts.get(who.id)!;
    const m = this.midnight(day);
    const rng = this.rng.fork(`day:${who.id}:${day}`);
    const { out, add } = this.maker(who.id, day);
    const ours = !this.background.has(who.id);
    const free = (t: GameTime) =>
      t < died &&
      !(ours && t >= 0) &&
      !this.config!.unused.some((u) => u.who === who.id && t >= u.from && t < (u.to ?? Number.POSITIVE_INFINITY)) &&
      !(phone !== undefined && story.silent(phone, t)) &&
      !story.busy(phone ?? who.id, who.id, { from: t, to: t + 1 });
    const card = (u: number) => (own.credit_card !== undefined && (u < rules.onCredit || own.checking === undefined) ? own.credit_card : own.checking);

    // Every draw is made whatever comes of it, so the story takes purchases away and moves no others.
    for (const [kind, r] of Object.entries(rules.shops).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const goes = rng.chance(Math.min(1, (r.perWeek * this.volume) / 7));
      const moments = Array.from({ length: TRIES }, () => m + rng.int(minuteOf(r.open), minuteOf(r.close) - 1));
      const [which, pays, amount] = [rng.next(), rng.next(), cents(rng, r.amount)];
      const open = !goes ? [] : moments.filter((t) => free(t) && !this.life.onShift(who.id, t));
      const found = open.map((t) => ({ t, shops: this.shopsAt(kind, t, stays) })).find((x) => x.shops.length > 0);
      const shop = found?.shops[Math.floor(which * found.shops.length)];
      add(shop !== undefined, found?.t ?? m, card(pays), CARD_TRANSACTION, { merchant: shop?.org, amount }, shop?.place);
    }
    const [goes, at, pays] = [rng.chance(Math.min(1, (rules.online.perWeek * this.volume) / 7)), m + rng.int(420, 1400), rng.next()];
    const seller = rng.weighted(rules.online.merchants.map((x) => [x, x.weight] as const));
    add(goes && free(at), at, card(pays), CARD_TRANSACTION, { merchant: seller.name, amount: cents(rng, seller.amount), channel: "online" });

    // What comes and goes by itself, on the same days every time. How much is the town's to say.
    const what = this.town.rngFor(who.id).fork(`budget:${who.id}`);
    const employer = who.links.find((l) => l.rel === "employed_by")?.to;
    const [pay, pension, pensionDay] = [cents(what, rules.pay.amount), cents(what, rules.pension.amount), what.int(0, MONTH - 1)];
    const works = employer !== undefined || (phone !== undefined && this.life.hasJob(phone));
    const payday = mod(day, 14) === mod(FRIDAY - this.anchor.t0Weekday, 7);
    add(works && payday && m < died, m + 360, own.checking, TRANSFER, { direction: "in", other: employer ?? rules.pay.label, amount: pay, automatic: true });
    const retired = !works && who.profile.age >= rules.pension.fromAge;
    add(retired && mod(day, MONTH) === pensionDay && m < died, m + 360, own.checking, TRANSFER, { direction: "in", other: rules.pension.label, amount: pension, automatic: true });
    for (const bill of rules.bills) {
      const [has, due, amount] = [what.chance(bill.share), what.int(0, MONTH - 1), cents(what, bill.amount)];
      add(has && this.pays(who.id, bill.payee) && mod(day, MONTH) === due, m + 180, own.checking, TRANSFER, { direction: "out", other: bill.payee, amount, automatic: true });
    }
    return out;
  }

  private pays(holder: string, payee: string): boolean {
    return !this.config!.without.some((x) => x.who === holder && x.payee === payee);
  }

  private shopsAt(kind: string, t: GameTime, stays: readonly Stay[]): Shop[] {
    const areas = new Set(stays.filter((s) => s.from <= t && t <= s.to).map((s) => s.area));
    return (this.shops.get(kind) ?? []).filter((s) => areas.has(s.area));
  }

  private businessDay(org: Entity | Character, day: number): WorldEvent[] {
    const rules = this.rules!.business;
    const account = this.accounts.get(org.id)!.business;
    const m = this.midnight(day);
    const rng = this.rng.fork(`day:${org.id}:${day}`);
    const what = this.town.rngFor(org.id).fork(`budget:${org.id}`);
    const { out, add } = this.maker(org.id, day);
    const weekday = clockAt(m, this.anchor).weekday;
    const size = what.int(50, 150) / 100;
    const sized = (x: number) => Math.round(x * 100 * size) / 100;
    const [takings, cash, at] = [sized(cents(rng, rules.takings)), sized(cents(rng, rules.cash)), m + rng.int(...BANKING_HOURS)];
    add(!isWeekend(weekday), m + 240, account, TRANSFER, { direction: "in", other: rules.takingsLabel, amount: takings, automatic: true });
    add(weekday === what.int(1, 5) && at < 0, at, account, CASH_DEPOSIT, { amount: cash, method: "counter" });
    for (const bill of rules.bills) {
      const [due, amount] = [what.int(0, bill.everyDays - 1), sized(cents(what, bill.amount))];
      add(this.pays(org.id, bill.payee) && mod(day, bill.everyDays) === due, m + 180, account, TRANSFER, { direction: "out", other: bill.payee, amount, automatic: true });
    }
    return out;
  }
}
