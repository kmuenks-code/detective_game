import type { BakedCase } from "../bake/bake";
import { anchorFrom, formatDayTime } from "../load/time-notation";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { EvId } from "../model/ids";
import type { PlayerState } from "../model/state";
import { formatGameTime } from "../model/time";
import type { KnownEntity, QueryContext } from "../query/context";
import { PART_OF } from "../subsystems/core.vocab";
import { accountText } from "../query/render";
import { ACCOUNT_TYPE, ENDING, HELD_BY } from "../subsystems/financial.vocab";
import { OWNED_BY, PHONE_NUMBER, USED_BY } from "../subsystems/phone.vocab";
import { HANDLE, ON_PLATFORM } from "../subsystems/social.vocab";
import { evidenceSpec } from "../subsystems/registry";
import type { CaseVocabulary } from "../subsystems/case-vocabulary";

/**
 * What the player's own tools (evidence queries, the timeline) may know besides their records:
 * built from the entities the player knows, and nothing else. Session and the runtime's workspace
 * commands both use it, so a script and the UI check the player's work the same way.
 */

/** `D-1 23:30` when the case has a calendar anchor, else `T-0d 23:30`. */
export function playerTimeFormatter(baked: BakedCase): (t: number) => string {
  const m = baked.manifest;
  const anchor = anchorFrom(m.t0Calendar, m.t0DayNumber);
  return (t) => (anchor ? formatDayTime(t, anchor) : formatGameTime(t));
}

export function knownContext(baked: BakedCase, player: PlayerState, formatTime: (t: number) => string = playerTimeFormatter(baked)): QueryContext {
  const known = new Set<string>(player.knownEntities);
  const entities = new Map<string, KnownEntity>();
  const children = new Map<string, string[]>();
  const owners = new Map<string, string>();
  for (const id of known) {
    const e = baked.entities.get(id);
    if (!e) continue;
    entities.set(id, { id, kind: e.kind, label: playerLabel(baked, known, e), identifiers: identifiersOf(baked.vocabulary, e) });
    const owner = e.kind === "phone" ? ownerOf(e, knownIn(baked, known)) : undefined;
    if (owner) owners.set(String(e.attrs[PHONE_NUMBER]), entityLabel(owner));
    if (e.kind !== "location") continue;
    for (const l of e.links) {
      if (l.rel === PART_OF && known.has(l.to)) children.set(l.to, [...(children.get(l.to) ?? []), id]);
    }
  }
  const parts = (id: string): Set<string> => {
    const out = new Set<string>([id]);
    const walk = (p: string) => {
      for (const c of children.get(p) ?? []) {
        if (out.has(c)) continue;
        out.add(c);
        walk(c);
      }
    };
    walk(id);
    return out;
  };
  return {
    spec: (category, subtype) => {
      const s = evidenceSpec(baked.vocabulary, category, subtype);
      return s ? { label: s.label, columns: s.columns, ...(s.about ? { about: s.about } : {}) } : undefined;
    },
    entity: (id) => entities.get(id),
    phoneOwner: (number) => owners.get(number),
    marks: (id) => player.evidence[id as EvId],
    placeWithParts: parts,
    formatTime,
    dayOf: (t) => formatTime(t).split(" ")[0]!,
  };
}

/** An entity's public identifiers (a vehicle's plate, a person's name), for cross-referencing records. */
function identifiersOf(vocabulary: CaseVocabulary, e: Entity | Character): KnownEntity["identifiers"] {
  const out: KnownEntity["identifiers"][number][] = e.kind === "character" ? [{ format: "name", value: (e as Character).name }] : [];
  for (const a of vocabulary.attrsFor(e.kind, e.attrs["sourceType"])) {
    const v = e.attrs[a.def.name];
    if (!a.def.identifier || !a.def.public || typeof v !== "string") continue;
    const q = a.def.qualifiedBy === undefined ? undefined : e.attrs[a.def.qualifiedBy];
    out.push({ format: a.def.identifier, value: v, ...(typeof q === "string" ? { qualifier: q } : {}) });
  }
  return out;
}

/** An entity's label as this player may read it: a phone or account says whose it is once they know that person. */
export function playerLabel(baked: BakedCase, known: ReadonlySet<string>, e: Entity | Character): string {
  return entityLabel(e, knownIn(baked, known));
}

type Lookup = (id: string) => Entity | Character | undefined;
const knownIn = (baked: BakedCase, known: ReadonlySet<string>): Lookup => (who) => (known.has(who) ? baked.entities.get(who) : undefined);

/** Whose phone it is, as far as the player knows: the name it is in, or else who uses it. */
const ownerOf = (phone: Entity | Character, knownOwner: Lookup) =>
  phone.links.filter((l) => l.rel === OWNED_BY || l.rel === USED_BY).map((l) => knownOwner(l.to)).find((x) => x !== undefined);

/**
 * What the UI calls an entity: a character's name, a `name` attribute, a vehicle's look and plate,
 * a phone's number or an account's last digits with whose it is, else its id's slug. `knownOwner` gives an entity the player knows.
 */
export function entityLabel(e: Entity | Character, knownOwner: Lookup = () => undefined): string {
  if (e.kind === "character") return (e as Character).name;
  const name = e.attrs["name"];
  if (typeof name === "string") return name;
  if (e.kind === "vehicle") {
    const parts = [e.attrs["color"], e.attrs["make"] ?? e.attrs["bodyType"], e.attrs["plate"]].filter((x): x is string => typeof x === "string");
    const state = e.attrs["plateState"];
    if (parts.length) return parts.join(" ").replace(/_/g, " ") + (typeof state === "string" && typeof e.attrs["plate"] === "string" ? ` (${state})` : "");
  }
  const number = e.attrs[PHONE_NUMBER];
  if (e.kind === "phone" && typeof number === "string") {
    const owner = ownerOf(e, knownOwner);
    return owner ? `${number} (${entityLabel(owner)})` : number;
  }
  const ending = e.attrs[ENDING];
  if (e.kind === "account" && typeof ending === "string") {
    const holder = e.links.filter((l) => l.rel === HELD_BY).map((l) => knownOwner(l.to)).find((x) => x !== undefined);
    return `${String(e.attrs[ACCOUNT_TYPE] ?? "account").replace(/_/g, " ")} ${accountText(ending)}${holder ? ` (${entityLabel(holder)})` : ""}`;
  }
  const handle = e.attrs[HANDLE];
  if (e.kind === "social_account" && typeof handle === "string") {
    const platform = e.links.filter((l) => l.rel === ON_PLATFORM).map((l) => knownOwner(l.to)).find((x) => x !== undefined);
    return `@${handle}${platform ? ` (${entityLabel(platform)})` : ""}`;
  }
  const slug = e.id.slice(e.id.indexOf(".") + 1);
  return slug.replace(/[._]/g, " ");
}
