import { PhoneLife } from "../generators/phone-life";
import { Passersby } from "../generators/passersby";
import type { Character } from "../model/character";
import { deathsIn } from "../model/death";
import type { Entity } from "../model/entity";
import type { EntityId, EvId, EvtId, LocId } from "../model/ids";
import type { ResultNote } from "../model/state";
import type { GameTime } from "../model/time";
import { Rng } from "../rng/rng";
import { CANVASS_EVENT, LIVES_NEAR } from "../subsystems/canvass.vocab";
import { COVERS, LIVES_AT, PART_OF, PRIVATE } from "../subsystems/core.vocab";
import { INTERVIEWS_ID } from "../subsystems/interviews";
import { storyLog } from "../subsystems/phone";
import { partsOf } from "../subsystems/places";
import { arrestedAt } from "./custody";
import { Talk, busyBetween, isAway, isUnwilling } from "./conversation";
import * as talk from "./interview";
import type { Sim } from "./sim";

/**
 * A canvass: the player goes from door to door at a place and puts one question to everyone who is
 * in, what they can say about it. There is no luck in it. Whoever lives or works there and is in
 * answers, with what they would say in an interview: their knowledge, its disclosure rules and their
 * stance. Someone at work or on the road isn't in, and may be in the evening.
 *
 * At a private home it is the neighbors who are asked, not the household: calling on those is an
 * interview.
 *
 * Ordinary neighbors have mostly seen nothing. A few tell of a background car that really went by.
 */

/** An ordinary neighbor remembers a car from at most this long ago. */
const REMEMBERED = 2 * 1440;
/** How often it is looked whether someone is in while the canvass goes on, in minutes. */
const KNOCKS = 15;

type Thing = Entity | Character;

/** The place canvassed, with everything inside it, and the private home it started from (whose household isn't asked). */
function groundOf(sim: Sim, target: Thing): { area: Set<string>; home: string | undefined } {
  const all = sim.b.entities;
  if (target.attrs[PRIVATE] !== true) return { area: partsOf(all.values(), target.id), home: undefined };
  const seen = new Set<string>([target.id]);
  for (let at: Thing | undefined = target; at; ) {
    const up: string | undefined = at.links.find((l) => l.rel === PART_OF)?.to;
    if (up === undefined || seen.has(up)) break;
    seen.add(up);
    at = all.get(up);
    if (at && at.attrs[PRIVATE] !== true) return { area: partsOf(all.values(), at.id), home: target.id };
  }
  return { area: new Set([target.id]), home: target.id };
}

interface Found {
  who: Character;
  works: boolean;
}

/** Everyone who lives or works there, in or not, by name. */
function peopleAt(sim: Sim, area: ReadonlySet<string>, home: string | undefined, from: GameTime, to: GameTime): Found[] {
  const all = sim.b.entities;
  const out = new Map<string, Found>();
  const placeOf = (org: string) => all.get(org)?.links.find((l) => l.rel === "located_at")?.to;
  // Where there is a schedule: whoever is on shift now.
  const staffed = new Set<string>();
  for (const e of sim.b.events) {
    const who = e.payload["employee"];
    if (e.type !== "shift" || e.location === undefined || !area.has(e.location) || typeof who !== "string" || all.get(who)?.kind !== "character") continue;
    staffed.add(who);
    if (e.t < to && (e.tEnd ?? e.t) > from) out.set(who, { who: all.get(who) as Character, works: true });
  }
  for (const e of all.values()) {
    if (e.kind !== "character") continue;
    const ch = e as Character;
    const lives = ch.links.some((l) => (l.rel === LIVES_AT && area.has(l.to) && l.to !== home) || (l.rel === LIVES_NEAR && area.has(l.to)));
    if (lives) out.set(ch.id, { who: ch, works: false });
    else if (!staffed.has(ch.id) && home === undefined) {
      const jobs = [...ch.links.filter((l) => ["employed_by", "manages", "owns"].includes(l.rel)).map((l) => l.to as string), ...(ch.profile.job ? [ch.profile.job as string] : [])];
      if (jobs.some((org) => area.has(placeOf(org) ?? ""))) out.set(ch.id, { who: ch, works: true });
    }
  }
  return [...out.values()].sort((a, b) => (a.who.name < b.who.name ? -1 : a.who.name > b.who.name ? 1 : a.who.id < b.who.id ? -1 : 1));
}

/** Canvasses a place. The player has been at it since `from`. */
export function canvass(sim: Sim, target: Thing, seq: number, from: GameTime): { evidence: EvId[]; notes: ResultNote[] } {
  const { b, now } = sim;
  const { area, home } = groundOf(sim, target);
  const life = PhoneLife.of(b);
  const story = storyLog(sim.resolverWorld());
  const died = deathsIn([...b.events, ...sim.s.world.appendedEvents]);
  const isIn = ({ who, works }: Found): boolean => {
    if ((died.get(who.id) ?? now) < now || arrestedAt(sim, who.id) !== undefined || isAway(sim, who) || isUnwilling(sim, who) || busyBetween(sim, who.id, from, now)) return false;
    for (let t = from; t <= now; t += KNOCKS) if ((works ? life.atWork(who.id, t) : life.atHome(who.id, t, story)) !== false) return true;
    return false;
  };
  const everyone = peopleAt(sim, area, home, from, now);
  const answered = everyone.filter(isIn).map((x) => x.who);

  const event = `${sim.s.caseId}:evt.gen.canvass.${seq}` as EvtId;
  sim.appendEvent({ id: event, t: now, type: CANVASS_EVENT, actors: answered.map((c) => c.id), location: target.id as LocId, payload: {}, tags: ["background"], facts: [], conveys: [] });

  const topic = b.worldRules.interviews?.topics.find((t) => t.open && t.subject?.includes("location"));
  const background = new Set<string>(b.generatedEntities.map((e) => e.id));
  const subjects = [...new Set([target.id, ...area])];
  const evidence: EvId[] = [];
  let told = 0;
  for (const who of topic ? answered : []) {
    const t = new Talk(sim, { seq, character: who.id, event, slug: (i) => `r${seq}_${evidence.length + i}`, turn: 0 });
    const words = t.question(topic!, target.id, undefined);
    let ids: EvId[];
    if (background.has(who.id)) ids = sawSomething(sim, t, who, words, area, from);
    else {
      const tell = new Map<string, talk.Telling>();
      for (const subject of subjects) for (const x of talk.answer(t.speaker, { topic: topic!, subject, press: false }).tell) if (!tell.has(x.factId)) tell.set(x.factId, x);
      ids = t.file([...tell.values()], words).ids;
    }
    if (ids.length > 0) told++;
    evidence.push(...ids);
  }

  // Going round the place on foot, the player finds every camera on it, the ones out of sight too.
  sim.learnOf([...b.entities.values()].filter((e) => e.kind === "source" && e.links.some((l) => l.rel === COVERS && area.has(l.to))).map((e) => e.id as EntityId));
  return { evidence, notes: [{ code: "canvassed", doors: everyone.length, answered: answered.length, told }] };
}

/** What an ordinary neighbor says: usually nothing, sometimes a car that went by. Each has one thing to tell, once. */
function sawSomething(sim: Sim, t: Talk, who: Character, question: string, area: ReadonlySet<string>, from: GameTime): EvId[] {
  const rules = sim.b.worldRules.background.canvass;
  const rng = new Rng(sim.b.bake.seed).fork(`canvass:${who.id}`);
  if (!rules || !rng.chance(rules.seen)) return [];
  if (Object.values(sim.s.player.evidence).some((x) => x.item.category === INTERVIEWS_ID && x.item.source === who.id)) return [];
  const line = rng.pick(rules.lines);
  const passers = Passersby.of(sim.b);
  const saw = passers.pick(rng, { places: [...area].sort(), from: from - REMEMBERED, to: from });
  return saw ? t.fileSighting(passers.fill(line, saw), saw.event, question) : [];
}
