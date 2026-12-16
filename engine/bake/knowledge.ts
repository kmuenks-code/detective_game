import type { Character } from "../model/character";
import { deathsIn } from "../model/death";
import type { WorldEvent } from "../model/event";
import { parseId } from "../model/ids";
import type { GameTime } from "../model/time";
import { knowledgeKey } from "../load/case-package";

/**
 * Knowledge consistency (DESIGN §10): a character can only know a fact from an event they took
 * part in or witnessed (an actor of an event that establishes it), or from a logged communication
 * (an event that `conveys` it, where another actor already knew it or is lying with it). Nobody
 * learns anything after their death.
 *
 * Walks the event log in time order and works out when each character first had each fact.
 */

export type KnowledgeProblem =
  | { kind: "no_source"; character: string; fact: string }
  | { kind: "conveys_unknown"; eventId: string; fact: string; t: GameTime };

export interface KnowledgeTrace {
  /** knowledgeKey(character, fact) → the earliest time the character had the fact. */
  knownFrom: Map<string, GameTime>;
  /** knowledgeKey(character, fact) → the event they first had it from. */
  learnedFrom: Map<string, string>;
  problems: KnowledgeProblem[];
}

const isCharacter = (id: string) => parseId(id)?.kind === "char";

export function traceKnowledge(events: readonly WorldEvent[], characters: ReadonlyMap<string, Character>): KnowledgeTrace {
  const known = new Map<string, GameTime>(); // knowledgeKey → time
  const source = new Map<string, string>(); // knowledgeKey → event id
  const learn = (ch: string, fact: string, t: GameTime, eventId: string) => {
    const k = knowledgeKey(ch, fact);
    const prev = known.get(k);
    if (prev !== undefined && prev <= t) return;
    known.set(k, t);
    source.set(k, eventId);
  };
  const knows = (ch: string, fact: string, t: GameTime) => {
    const at = known.get(knowledgeKey(ch, fact));
    return at !== undefined && at <= t;
  };

  const lies = new Set<string>();
  for (const ch of characters.values()) {
    for (const k of ch.knowledge) {
      if (k.disclosure.lieWith) lies.add(knowledgeKey(ch.id, k.disclosure.lieWith));
      if (k.asserts) lies.add(knowledgeKey(ch.id, k.factId));
    }
  }

  const died = deathsIn(events);
  const problems: KnowledgeProblem[] = [];
  for (const e of events) {
    if (e.facts.length === 0 && e.conveys.length === 0) continue;
    // The dead take nothing in, and tell nobody anything.
    const people = e.actors.filter((a) => isCharacter(a) && e.t <= (died.get(a) ?? e.t));
    for (const f of e.facts) for (const ch of people) learn(ch, f, e.t, e.id);
    for (const f of e.conveys) {
      const speakers = people.filter((ch) => knows(ch, f, e.t) || lies.has(knowledgeKey(ch, f)));
      if (speakers.length === 0) {
        problems.push({ kind: "conveys_unknown", eventId: e.id, fact: f, t: e.t });
        continue;
      }
      for (const ch of people) if (!speakers.includes(ch)) learn(ch, f, e.t, e.id);
    }
  }

  const knownFrom = new Map<string, GameTime>();
  const learnedFrom = new Map<string, string>();
  for (const ch of characters.values()) {
    for (const k of ch.knowledge) {
      if (k.asserts) continue; // made up by the character: no source needed
      const key = knowledgeKey(ch.id, k.factId);
      const t = known.get(key);
      if (t === undefined) problems.push({ kind: "no_source", character: ch.id, fact: k.factId });
      else {
        knownFrom.set(key, t);
        learnedFrom.set(key, source.get(key)!);
      }
    }
  }
  return { knownFrom, learnedFrom, problems };
}
