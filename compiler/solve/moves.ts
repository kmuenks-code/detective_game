import type { BakedCase } from "../../engine/bake/bake";
import { cameBackEmpty } from "../../engine/assessment/grade";
import type { ActionDef } from "../../engine/model/action";
import type { EvidenceHidden, EvidenceView } from "../../engine/model/evidence";
import type { ActId, CharId, EntityId, EvId, TopicId } from "../../engine/model/ids";
import type { AuthorizationKind } from "../../engine/model/legal";
import type { QueryValues, TimeWindow } from "../../engine/model/state";
import type { GameState } from "../../engine/runtime/game";
import { entityLabel } from "../../engine/runtime/known";
import type { Sim } from "../../engine/runtime/sim";
import { CANVASS_RESOLVER } from "../../engine/subsystems/canvass";

/**
 * What the solvability checker reasons about (DESIGN §10). An atom is one thing the player can have:
 * a record, somebody's consent, the knowledge that a place exists. A move is one thing they can do:
 * what it needs and what it gives, as atoms. No action and no case is named here.
 */

/** Ways to meet one need: `n` of these, each a list of atoms that go together. */
export interface Need {
  n: number;
  any: readonly (readonly string[])[];
}

/** Something a move gives. */
export interface Gain {
  atom: string;
  /** From when on. */
  at: number;
  /** What the player must know already, or the record wouldn't show it (a face they would recognize). */
  needs: readonly string[];
}

export interface ActMove {
  action: ActId;
  target?: EntityId;
  against?: EntityId;
  window?: TimeWindow;
  query?: QueryValues;
  /** What is searched for in full, where only part of it was typed. */
  about?: string;
  authorization?: AuthorizationKind;
  consentFrom?: EntityId;
  /** Records that have to be cited. They are chosen when the time comes: any that count will do. */
  cite?: number;
  /** It asks for leave to do something on site, which is a move of its own afterwards. */
  asks?: true;
}

export interface TalkMove {
  action: ActId;
  who: CharId;
  /** What has to be shown first: the records among these. */
  show: readonly Need[];
  ask?: { topic: TopicId; subject?: EntityId; window?: TimeWindow; press: boolean };
}

export interface Move {
  id: number;
  /** `arrives`: it comes by itself (the briefing, a tip). */
  how: { kind: "arrives" } | ({ kind: "act" } & ActMove) | ({ kind: "talk" } & TalkMove);
  /** The request, search or interview it belongs to. Absent for what can't be missed. */
  lead?: string;
  label: string;
  /** Only a matter of going to a place everybody would go to. */
  obvious: boolean;
  /** Its basis doesn't hold, so nothing it brings in can be used. */
  improper: boolean;
  needs: readonly Need[];
  gains: readonly Gain[];
  /** The player's own time, and how long the results take after that. */
  minutes: number;
  wait: number;
}

// ---------- Atoms ----------

export const atom = {
  known: (id: string) => `known ${id}`,
  visited: (id: string) => `visited ${id}`,
  found: (id: string) => `found ${id}`,
  custody: (id: string) => `custody ${id}`,
  consent: (from: string, source: string) => `consent ${from} ${source}`,
  leave: (a: { subsystem: string; target: string; basis: string; from?: string | undefined }) => `leave ${a.subsystem} ${a.target} ${a.basis} ${a.from ?? ""}`,
  held: (id: string, improper: boolean) => `held ${id}${improper ? IMPROPER : ""}`,
  at: (id: string, place: string) => `at ${id} ${place}`,
  empty: (fact: string, n: number) => `empty ${fact} ${n}`,
};

const IMPROPER = " improper";

/** Events the game makes as it goes have the number of the action in their id, which differs from run to run. */
const MADE = /:evt\.gen\.(interview|canvass|action)\./;

/** What a record is, whichever request brought it in: its kind, where it is from, and what it derives from. */
export function contentOf(v: EvidenceView, h: EvidenceHidden): string {
  const from = h.derivedFrom.filter((d) => !MADE.test(d)).sort();
  return `${v.category}/${v.subtype} ${v.source} ${from.join()} ${[...(h.supports ?? [])].sort().join()}`;
}

/** A record, with the basis it was got on. */
export const recordAtom = (v: EvidenceView, h: EvidenceHidden): string => `record ${h.improper ? "improper" : (v.legalBasis ?? "none")} ${contentOf(v, h)}`;

/** Everything in a game the checker has an atom for. Records are looked at once: `seen` remembers them. */
export class Atoms {
  readonly all = new Set<string>();
  /** Record atom → a record of that kind the player holds. */
  readonly records = new Map<string, EvId>();
  /** Empty check atom → its number in the action log. */
  readonly checks = new Map<string, number>();
  private readonly seen = new Set<string>();
  private readonly looked = new Set<string>();

  update(sim: Sim): void {
    const { player, world } = sim.s as GameState;
    for (const id of player.knownEntities) this.all.add(atom.known(id));
    for (const id of player.visited) this.all.add(atom.visited(id));
    for (const f of player.found) this.all.add(atom.found(f.who));
    for (const c of player.custody) this.all.add(atom.custody(c.who));
    for (const c of player.consents) this.all.add(atom.consent(c.from, c.source));
    for (const a of player.authorities) this.all.add(atom.leave(a));
    for (const h of player.held) this.all.add(atom.held(h.what, world.improperRequests[String(h.seq)] !== undefined));
    // Where things are changes: only what the player believes now counts.
    for (const a of [...this.all]) if (a.startsWith("at ")) this.all.delete(a);
    for (const [id, place] of Object.entries(player.knownLocations)) this.all.add(atom.at(id, place));
    for (const id of Object.keys(player.evidence) as EvId[]) {
      if (this.seen.has(id)) continue;
      this.seen.add(id);
      const a = recordAtom(player.evidence[id]!.item, world.evidenceProvenance[id]!);
      this.all.add(a);
      if (!this.records.has(a)) this.records.set(a, id);
    }
    for (const entry of player.log) {
      const pending = player.pendingRequests.some((p) => p.seq === entry.seq);
      if (pending || this.looked.has(String(entry.seq))) continue;
      this.looked.add(String(entry.seq));
      for (const a of emptyChecks(sim, entry.seq)) {
        this.all.add(a);
        this.checks.set(a, entry.seq);
      }
    }
  }
}

/** The facts an action shows by what it didn't find. */
export function emptyChecks(sim: Sim, seq: number): string[] {
  const action = sim.s.player.log[seq]?.actionId;
  return [...sim.b.facts.values()].flatMap((f) => f.absences.flatMap((a, i) => (a.action === action && cameBackEmpty(sim, seq, a) ? [atom.empty(f.id, i)] : [])));
}

export const holds = (have: (a: string) => boolean, n: Need): boolean => {
  if (n.n <= 0) return true;
  let met = 0;
  for (const way of n.any) if (way.every(have) && ++met >= n.n) return true;
  return false;
};

// ---------- Words for the report ----------

/** Just going somewhere: on site, nobody to ask, nothing to allow. */
export const isVisit = (a: ActionDef): boolean => a.onSite && !a.authorization && a.resolve !== CANVASS_RESOLVER;

export function labelOf(b: BakedCase, id: string): string {
  const e = b.entities.get(id);
  return e ? entityLabel(e, (x) => b.entities.get(x)) : id;
}

/** One request, search or interview, whatever the hours, the basis or the questions: what a player does or doesn't think of. */
export function leadOf(b: BakedCase, how: ActMove | (TalkMove & { target?: undefined })): { key: string; label: string } {
  const action = b.actions.get(how.action)!;
  const parts = "who" in how ? [how.who as string] : [how.target, how.against].filter((x): x is EntityId => x !== undefined);
  // How a search is set up (which unit, how long) is no lead of its own: only what is looked for.
  const typed = "who" in how || how.about === undefined ? [] : [how.about];
  return {
    key: [action.id, ...parts, ...typed].join(" "),
    label: `${action.label}: ${[...parts.map((x) => labelOf(b, x)), ...typed.map((x) => `"${x}"`)].join(", ")}`.replace(/: $/, ""),
  };
}
