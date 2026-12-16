import type { BakedCase } from "../bake/bake";
import { LONGEST, TipLine, appealsIn } from "../generators/tip-line";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { CharId, EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import type { GameTime } from "../model/time";
import { relevanceOf, sourceOfType } from "../subsystems/common";
import { PHONE_NUMBER } from "../subsystems/phone.vocab";
import { TIP } from "../subsystems/tips";
import { TIPS, TIP_CALL, TIP_LINE } from "../subsystems/tips.vocab";
import { renderText } from "./interview";
import { entityLabel } from "./known";
import type { EvidenceDraft } from "./resolvers";
import type { Sim } from "./sim";

/**
 * Tips reach the player by themselves: when a call to the tip line ends, it is in the inbox.
 * `nextTip` tells the clock when to stop for one, `deliverTips` hands over what is due.
 */

interface Line {
  source: Entity | Character;
  /** Calls and appeals the case itself has in the log from the start. */
  calls: readonly WorldEvent[];
  appeals: readonly WorldEvent[];
}

const cache = new WeakMap<BakedCase, Line | null>();

/** The case's tip line, or null if it has none. */
function lineOf(b: BakedCase): Line | null {
  let line = cache.get(b);
  if (line === undefined) {
    const source = (b.manifest.subsystems as readonly string[]).includes(TIPS) ? sourceOfType(b.entities.values(), TIP_LINE) : undefined;
    line = source ? { source, calls: b.events.filter((e) => e.type === TIP_CALL), appeals: appealsIn(b.events) } : null;
    cache.set(b, line);
  }
  return line;
}

const endOf = (e: WorldEvent): GameTime => e.tEnd ?? e.t;

const appealsNow = (sim: Sim, line: Line) => [...line.appeals, ...appealsIn(sim.s.world.appendedEvents)].filter((e) => e.t <= sim.now);
const storyCalls = (sim: Sim, line: Line) => [...line.calls, ...sim.s.world.appendedEvents.filter((e) => e.type === TIP_CALL)];

/** When the next call ends, as things stand. */
export function nextTip(sim: Sim): GameTime | undefined {
  const line = lineOf(sim.b);
  if (!line) return undefined;
  const ends = storyCalls(sim, line).map(endOf).filter((t) => t > sim.now);
  const ordinary = TipLine.of(sim.b).nextEnd(sim.now, appealsNow(sim, line));
  if (ordinary !== undefined) ends.push(ordinary);
  return ends.length ? Math.min(...ends) : undefined;
}

/** Puts every call that has ended, and wasn't passed on yet, in the inbox. */
export function deliverTips(sim: Sim): boolean {
  const line = lineOf(sim.b);
  if (!line) return false;
  const { player, world } = sim.s;
  const had = new Set(player.inbox.flatMap((i) => (i.kind === "tip" ? i.evidence.flatMap((id) => world.evidenceProvenance[id]!.derivedFrom.slice(0, 1)) : [])));
  const due: { call: WorldEvent; saw?: WorldEvent; ordinary: boolean }[] = [
    ...storyCalls(sim, line).map((call) => ({ call, ordinary: false })),
    ...TipLine.of(sim.b).calls(sim.now - LONGEST, sim.now, appealsNow(sim, line)).map((x) => ({ ...x, ordinary: true })),
  ].filter((x) => endOf(x.call) <= sim.now && !had.has(x.call.id));
  due.sort((a, b) => endOf(a.call) - endOf(b.call) || (a.call.id < b.call.id ? -1 : 1));
  for (const x of due) {
    const n = player.inbox.filter((i) => i.kind === "tip").length + 1;
    const draft = tipOf(sim, line.source, x.call, x.saw);
    const evidence = sim.store(
      { evidence: [draft], reveals: [line.source.id as EntityId, ...((draft.identifies ?? []) as EntityId[])], ...(x.ordinary ? { background: [x.call] } : {}) },
      "The tip line",
      () => `tip_${n}`,
      undefined,
      undefined,
    );
    player.inbox.push({ kind: "tip", at: sim.now, evidence });
  }
  return due.length > 0;
}

function tipOf(sim: Sim, source: Entity | Character, call: WorldEvent, saw: WorldEvent | undefined): EvidenceDraft {
  const { b } = sim;
  const { text, mentions } = renderText(String(call.payload["claim"]), { label: (id) => entityLabel(b.entities.get(id)!), rounding: 1, now: sim.now });
  const phone = call.actors.map((a) => b.entities.get(a)).find((e) => e?.kind === "phone");
  const ofKind = (kind: string) => mentions.filter((id) => b.entities.get(id)?.kind === kind);
  return {
    view: {
      category: TIPS as SubsystemId,
      subtype: TIP,
      source: source.id as EntityId,
      eventTime: call.t,
      characters: ofKind("character") as CharId[],
      locations: ofKind("location") as LocId[],
      data: { from: phone ? String(phone.attrs[PHONE_NUMBER]) : null, name: typeof call.payload["name"] === "string" ? call.payload["name"] : null, tip: text, mentions },
      reliability: b.worldRules.reliability[TIPS] ?? 0.5,
    },
    derivedFrom: [call.id, ...(saw ? [saw.id] : [])] as EvtId[],
    relevance: relevanceOf([call]),
    identifies: mentions,
    // True, mistaken and false tips look the same. Only the hidden side knows what one supports.
    supports: call.conveys.filter((f) => b.facts.get(f)?.truth !== false),
  };
}
