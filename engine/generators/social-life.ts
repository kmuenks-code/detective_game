import { z } from "zod";
import type { BakedCase } from "../bake/bake";
import { accountOwner, platformOf } from "../bake/socials";
import { parseT0Calendar, type CalendarAnchor } from "../model/calendar";
import type { WorldEvent } from "../model/event";
import { GenId } from "../model/ids";
import { GameTime } from "../model/time";
import { effectiveNoise, type BackgroundSocial } from "../model/world-rules";
import { Rng } from "../rng/rng";
import { CONNECTED_TO, SOCIAL, SOCIAL_POST } from "../subsystems/social.vocab";
import { PhoneLife, type StoryLog } from "./phone-life";
import type { GeneratorDef } from "./types";

/**
 * `social_life`: what people post when nothing is happening. Like `phone_life` it makes nothing at
 * bake: posts are made when somebody looks, and are a fixed function of the case seed, the account,
 * the day and the story up to that moment. So it doesn't matter what was looked at first.
 *
 * Someone whose phone is off or left lying, who is busy in the story, or who is dead posts nothing
 * ordinary. From T0 on neither do the case's own people: what they do then is the story's.
 */
export const SocialLifeConfig = z.strictObject({
  id: GenId,
  type: z.literal("social_life"),
  description: z.string().optional(),
  window: z.strictObject({ from: GameTime, to: GameTime }).refine((w) => w.to > w.from, { message: "window.to must be after window.from", path: ["to"] }),
});
export type SocialLifeConfig = z.infer<typeof SocialLifeConfig>;

export const socialLife: GeneratorDef<SocialLifeConfig> = {
  type: "social_life",
  schema: SocialLifeConfig,
  check(_config, h) {
    h.subsystem(SOCIAL, ["type"]);
  },
  checkRules(_config, rules, err) {
    if (!rules.background.social) err(["type"], "social_life needs world rules background.social");
  },
  generate: () => ({ entities: [], events: [], producedBy: new Map(), stats: {} }),
};

// ---------- At run time ----------

const DAY = 1440;
const MOST_PER_DAY = 4;

const cache = new WeakMap<BakedCase, SocialLife>();

export class SocialLife {
  private readonly rng: Rng;
  private readonly anchor: CalendarAnchor;
  private readonly rules: BackgroundSocial | undefined;
  private readonly config: SocialLifeConfig | undefined;
  private readonly life: PhoneLife;
  private readonly background: ReadonlySet<string>;
  private readonly volume: number;
  /** `<person>|<platform>` → their account there. */
  private readonly accountOf = new Map<string, string>();
  private readonly linked = new Map<string, Set<string>>();

  static of(baked: BakedCase): SocialLife {
    let s = cache.get(baked);
    if (!s) cache.set(baked, (s = new SocialLife(baked)));
    return s;
  }

  private constructor(private readonly b: BakedCase) {
    this.rng = new Rng(b.bake.seed).fork("social_life");
    this.anchor = b.manifest.t0Calendar ? parseT0Calendar(b.manifest.t0Calendar) : { t0MinuteOfDay: 0, t0Weekday: 1 };
    this.rules = b.worldRules.background.social;
    this.config = b.generators.find((g): g is SocialLifeConfig => g.type === "social_life");
    this.life = PhoneLife.of(b);
    this.volume = effectiveNoise(b.worldRules.noise, b.manifest.noise).backgroundVolume?.[SOCIAL as never] ?? 1;
    this.background = new Set(b.generatedEntities.map((e) => e.id));
    for (const e of b.entities.values()) {
      if (e.kind !== "social_account") continue;
      this.accountOf.set(`${accountOwner(e)}|${platformOf(e)}`, e.id);
      for (const l of e.links) {
        if (l.rel !== CONNECTED_TO) continue;
        for (const [x, y] of [[e.id, l.to], [l.to, e.id]] as const) this.linked.set(x, (this.linked.get(x) ?? new Set()).add(y));
      }
    }
  }

  /** The accounts one is connected to: those the case says, and some of the people its owner calls. */
  connections(account: string): string[] {
    const out = new Set(this.linked.get(account) ?? []);
    const e = this.b.entities.get(account);
    const [owner, platform] = [e && accountOwner(e), e && platformOf(e)];
    for (const other of owner === undefined ? [] : this.life.contactsOf(owner)) {
      const theirs = this.accountOf.get(`${other}|${platform}`);
      if (theirs === undefined) continue;
      const [x, y] = account < theirs ? [account, theirs] : [theirs, account];
      if (this.rng.fork(`connected:${x}|${y}`).chance(this.rules?.connected ?? 0)) out.add(theirs);
    }
    return [...out].sort();
  }

  /** The ordinary posts of an account over [from, to], given the story so far. */
  posts(account: string, from: GameTime, to: GameTime, story: StoryLog): WorldEvent[] {
    const e = this.b.entities.get(account);
    const owner = e && accountOwner(e);
    if (!this.rules || !this.config || owner === undefined) return [];
    const { window } = this.config;
    const often = this.rng.fork(`often:${account}`).next();
    const rate = often * often * this.rules.postsPerDay * this.volume;
    const phone = this.life.phoneOf(owner);
    const out: WorldEvent[] = [];
    const dayOf = (t: number) => Math.floor((t + this.anchor.t0MinuteOfDay) / DAY);
    for (let day = dayOf(Math.max(from, window.from)); day <= dayOf(Math.min(to, window.to - 1)); day++) {
      const rng = this.rng.fork(`posts:${account}:${day}`);
      for (let n = 0; n < MOST_PER_DAY && rng.chance(rate / (1 + rate)); n++) {
        const t = day * DAY - this.anchor.t0MinuteOfDay + rng.int(420, 1390);
        const [photo, close] = [rng.chance(this.rules.photos.share), rng.chance(this.rules.closePosts)];
        const pick = rng.pick(photo ? this.rules.photos.of : this.rules.texts);
        if (t < from || t > to || t < window.from || t >= window.to) continue;
        if (t >= 0 && !this.background.has(owner)) continue;
        if (phone !== undefined && (story.silent(phone, t) || story.busy(phone, owner, { from: t, to: t + 1 }))) continue;
        out.push({
          id: `${this.b.manifest.id}:evt.gen.post.${account.slice(account.indexOf(".") + 1)}.${day < 0 ? `m${-day}` : `p${day}`}.${n + 1}`,
          t,
          type: SOCIAL_POST,
          actors: [owner, account],
          payload: { ...(photo ? { photo: pick } : { text: pick }), ...(close ? { audience: "connections" } : {}) },
          tags: ["background"],
          facts: [],
          conveys: [],
        } as unknown as WorldEvent);
      }
    }
    return out.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
  }
}
