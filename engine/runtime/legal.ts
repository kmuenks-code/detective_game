import type { ActionDef } from "../model/action";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { EvidenceView } from "../model/evidence";
import { PhoneLife } from "../generators/phone-life";
import { parseId, type CharId, type EntityId, type EvId, type FactId } from "../model/ids";
import { DECISION_TIMES, RELEASE_ATTR, type AuthorizationKind, type ImproperReason } from "../model/legal";
import type { ActionLogEntry, Authority, ResultNote } from "../model/state";
import type { QueryContext } from "../query/context";
import { involvement } from "../query/run";
import { LIVES_AT, PART_OF, PRIVATE } from "../subsystems/core.vocab";
import { partsOf } from "../subsystems/places";
import { REGISTERED_TO } from "../subsystems/vehicles.vocab";
import { evidenceSpec } from "../subsystems/registry";
import type { ActCommand } from "./commands";
import { knownContext } from "./known";
import type { Sim } from "./sim";

/**
 * The legal process (DESIGN §6.3). An action with `authorization` needs a basis, unless whoever
 * keeps the records gives them to the police freely (a source marked `release: "open"`).
 *
 *   consent   a person agreed in an interview (PlayerState.consents), or an organization is asked
 *             and answers later. A person can agree to what isn't theirs to give: it works, and the
 *             records show who consented, but conditions see them as `improper`.
 *   subpoena, warrant   a court decides later. Enough of the records cited must count as grounds
 *             (plain lookups don't) and be about the target or whoever is tied to it.
 *   exigent   works at once. If nobody in danger (manifest `exigency`) is tied to the target, or is
 *             there, the records are `improper`. Going into a place also takes records to cite.
 *
 * Something done on site under a court's or an organization's leave takes two steps: the player asks
 * for it, and once it is granted (PlayerState.authorities) goes and does it.
 *
 * A decision is made on what the player knows: a refusal never hints at a link they haven't found.
 */

type Thing = Entity | Character;

const isCourt = (k: AuthorizationKind | undefined): k is "subpoena" | "warrant" => k === "subpoena" || k === "warrant";

/** Whether an action on this target needs any basis at all. */
export function needsBasis(sim: Sim, action: ActionDef, target: Thing | undefined): boolean {
  if (!action.authorization) return false;
  if (target?.kind === "source") return target.attrs[RELEASE_ATTR] !== "open";
  // Public ground, and what lies about on it, is open to the police like to anyone.
  if (target?.kind === "location") return !isOpenGround(sim, target);
  const site = siteOfObject(sim, target);
  return site === undefined || !isOpenGround(sim, sim.b.entities.get(site)!);
}

/** Where the player saw a thing: leave to go into that place covers what lies there too. */
const siteOfObject = (sim: Sim, target: Thing | undefined): string | undefined => (target?.kind === "object" ? sim.siteFor(target) : undefined);
/** What leave for a target can have been given for: the target, or the place it is at. */
const covering = (sim: Sim, target: Thing): string[] => [target.id, siteOfObject(sim, target)].filter((x) => x !== undefined);

/** The organizations whose premises a place is: those located at it, or at what it is part of. */
function occupantsOf(sim: Sim, place: Thing): Thing[] {
  const up = new Set<string>([place.id]);
  for (const id of up) for (const l of sim.b.entities.get(id)?.links ?? []) if (l.rel === PART_OF) up.add(l.to);
  return [...sim.b.entities.values()].filter((e) => e.kind === "organization" && e.links.some((l) => l.rel === "located_at" && up.has(l.to)));
}

/** Ground anyone may look around on: neither a private place nor a business's premises. */
export function isOpenGround(sim: Sim, place: Thing): boolean {
  return place.attrs[PRIVATE] !== true && occupantsOf(sim, place).length === 0;
}

/** Whether consent is ever any use for a thing's records: some action on it can run on consent. */
export function takesConsent(sim: Sim, e: Thing): boolean {
  return [...sim.b.actions.values()].some((a) => a.authorization?.kinds.includes("consent") && sim.targetMatches(a, e) && needsBasis(sim, a, e));
}

/** Organizations the player knows of that a thing belongs to (its owner, whose premises it is), and what those are part of. */
export function keepersOf(sim: Sim, target: Thing): EntityId[] {
  const known = new Set<string>(sim.s.player.knownEntities);
  const seen = new Set<string>();
  const out: EntityId[] = [];
  const walk = (id: string) => {
    const org = sim.b.entities.get(id);
    if (org?.kind !== "organization" || seen.has(id)) return;
    seen.add(id);
    if (known.has(id)) out.push(org.id);
    for (const l of org.links) if (l.rel === PART_OF) walk(l.to);
  };
  for (const l of target.links) if (l.rel === "owned_by" || l.rel === REGISTERED_TO) walk(l.to);
  if (target.kind === "location") for (const org of occupantsOf(sim, target)) walk(org.id);
  return out;
}

/** A basis the player could claim, with how long the answer takes (none: it works at once). */
export interface BasisOffer {
  kind: AuthorizationKind;
  /** For consent: who gave it, or the organization to ask. */
  from?: EntityId;
  /** Minutes until a court or an organization answers. */
  minutes?: number;
  /** For a court, or an emergency that takes grounds: records that must be cited, at least. */
  minCitations?: number;
  /** A court or an organization has already given leave: nothing more to cite or to wait for. */
  granted?: true;
}

export const minCitations = (sim: Sim, kind: AuthorizationKind) => sim.b.worldRules.legal.justification[kind]?.minCitations ?? 0;

const decisionTime = (sim: Sim, rule: string) => sim.timeOf({ rule }, sim.b.worldRules.requestTimes);

/** Every basis open to the player for an action on a target now. `[{ kind: "none" }]` when it needs none. */
export function basesFor(sim: Sim, action: ActionDef, target: Thing | undefined): BasisOffer[] {
  if (!needsBasis(sim, action, target)) return [{ kind: "none" }];
  return action.authorization!.kinds.flatMap((kind): BasisOffer[] => {
    if (kind === "none") return [{ kind }];
    if (kind === "exigent") {
      const cite = groundsForEmergency(sim, action, target);
      return [{ kind, ...(cite > 0 ? { minCitations: cite } : {}) }];
    }
    if (target && leave(sim, action, target, kind, undefined)) return [{ kind, granted: true }];
    if (isCourt(kind)) return [{ kind, minutes: decisionTime(sim, DECISION_TIMES[kind]), minCitations: minCitations(sim, kind) }];
    if (!target) return [];
    const given = sim.s.player.consents.filter((c) => covering(sim, target).includes(c.source)).map((c) => ({ kind, from: c.from }));
    const orgs = keepersOf(sim, target).map((from): BasisOffer => (leave(sim, action, target, kind, from) ? { kind, from, granted: true } : { kind, from, minutes: decisionTime(sim, DECISION_TIMES.organization) }));
    return [...given, ...orgs];
  });
}

/** Why the basis given in a command can't be used; empty if it can. */
export function checkBasis(sim: Sim, action: ActionDef, target: Thing | undefined, cmd: ActCommand): string[] {
  const basis = cmd.authorization;
  const name = `"${action.label}"`;
  if (!needsBasis(sim, action, target)) {
    if (basis && basis !== "none") return [`${name} needs no legal basis here`];
  } else {
    const { kinds } = action.authorization!;
    if (!basis || (basis === "none" && !kinds.includes("none"))) return [`${name} needs a legal basis (${kinds.join(", ")})`];
    if (!kinds.includes(basis)) return [`${name} can't be done under "${basis}" (allowed: ${kinds.join(", ")})`];
  }
  const grounds = basis === "exigent" ? groundsForEmergency(sim, action, target) : 0;
  if (cmd.citations.length > 0 && !isCourt(basis) && !(basis === "exigent" && action.authorization?.citesEmergency)) return ["Only a subpoena or a warrant cites records"];
  if (grounds > 0) {
    const held = cmd.citations.filter((id) => Object.hasOwn(sim.s.player.evidence, id));
    if (connected(sim, action, target!, citable(sim, held)).length < grounds) {
      return [`${name} in an emergency takes at least ${grounds} record${grounds === 1 ? "" : "s"} connected to the place. A plain lookup doesn't count.`];
    }
  }
  if (basis !== "consent") return cmd.consentFrom ? ["Only consent comes from someone"] : [];
  if (!cmd.consentFrom) return [`${name} needs someone's consent: ask a person in an interview, or ask the organization that keeps it`];
  const open = basesFor(sim, action, target).some((b) => b.kind === "consent" && b.from === cmd.consentFrom);
  return open ? [] : [`"${cmd.consentFrom}" hasn't agreed to that, and isn't an organization you can ask for it`];
}

/** Who has to answer before anything is released, and how long they take. */
export function decisionFor(sim: Sim, basis: AuthorizationKind | undefined, from: EntityId | undefined): { by: "court" | "organization"; minutes: number } | undefined {
  if (isCourt(basis)) return { by: "court", minutes: decisionTime(sim, DECISION_TIMES[basis]) };
  if (basis === "consent" && from && sim.b.entities.get(from)?.kind === "organization") {
    return { by: "organization", minutes: decisionTime(sim, DECISION_TIMES.organization) };
  }
  return undefined;
}

/** Who has to answer before this can go ahead, if anyone: nobody once they have given leave for it. */
export function awaits(sim: Sim, action: ActionDef, target: Thing | undefined, cmd: ActCommand): ReturnType<typeof decisionFor> {
  if (target && cmd.authorization && leave(sim, action, target, cmd.authorization, cmd.consentFrom)) return undefined;
  return decisionFor(sim, cmd.authorization, cmd.consentFrom);
}

/** Leave already given to do things on site at this target. */
function leave(sim: Sim, action: ActionDef, target: Thing, basis: AuthorizationKind, from: EntityId | undefined): Authority | undefined {
  if (!action.onSite) return undefined;
  return sim.s.player.authorities.find((a) => a.subsystem === action.subsystem && covering(sim, target).includes(a.target) && a.basis === basis && a.from === from);
}

/** The records among these that can be grounds for anything: a plain lookup can't. */
function citable(sim: Sim, ids: readonly EvId[]): EvidenceView[] {
  return [...new Set(ids)].map((id) => sim.s.player.evidence[id]!.item).filter((v) => !evidenceSpec(sim.b.vocabulary, v.category, v.subtype)?.reference);
}

/** Those that are about the target, or whoever the player knows is tied to it. */
function connected(sim: Sim, action: ActionDef, target: Thing, cited: readonly EvidenceView[]): EvidenceView[] {
  const ctx = knownContext(sim.b, sim.s.player);
  const known = new Set<string>(sim.s.player.knownEntities);
  const tied = tiedTo(sim, target, known);
  // A case against someone can rest on what their business did.
  if (action.authorization?.needsCharge) for (const l of target.links) if (["owns", "manages"].includes(l.rel) && known.has(l.to)) tied.add(l.to);
  // Someone's home is theirs: a case about them is a case for going in there.
  if (target.kind === "location") for (const id of known) if (sim.b.entities.get(id)?.links.some((l) => l.rel === LIVES_AT && l.to === target.id)) tied.add(id);
  const around = withBelongings(sim, tied, known);
  return cited.filter((v) => isAbout(sim, v, around, ctx, known));
}

/** Of these records, those that count towards what a court or an emergency asks for here. */
export function groundsAmong(sim: Sim, action: ActionDef, target: Thing, ids: readonly EvId[]): EvId[] {
  return connected(sim, action, target, citable(sim, ids)).map((v) => v.id);
}

/** Which facts each of these records shows, and whether it was obtained improperly: then it can't be used. */
export function citedSupport(sim: Sim, ids: readonly EvId[]): { id: EvId; supports: readonly FactId[]; improper: boolean }[] {
  return ids.map((id) => {
    const hidden = sim.s.world.evidenceProvenance[id]!;
    return { id, supports: hidden.supports ?? hidden.derivedFrom.flatMap((d) => sim.eventById(d)?.facts ?? []), improper: hidden.improper !== undefined };
  });
}

/** What these records can be used to show: nothing, for one obtained improperly. */
export function usableSupport(sim: Sim, ids: readonly EvId[]): { id: EvId; supports: readonly FactId[] }[] {
  return citedSupport(sim, ids).map(({ id, supports, improper }) => ({ id, supports: improper ? [] : supports }));
}

/** How many records an emergency has to rest on here: none for an action that asks for none, or where the player can see who is in danger. */
function groundsForEmergency(sim: Sim, action: ActionDef, target: Thing | undefined): number {
  if (!action.authorization?.citesEmergency || !target) return 0;
  const known = new Set<string>(sim.s.player.knownEntities);
  return endangered(sim, target, known).length > 0 ? 0 : minCitations(sim, "exigent");
}

/**
 * Those in danger (manifest `exigency`) who are tied to a target or live there. `known` limits it to
 * what the player can see; without it, someone who is there now counts too.
 */
function endangered(sim: Sim, target: Thing, known: ReadonlySet<string> | undefined) {
  const around = tiedTo(sim, target, known);
  const inside = target.kind === "location" ? partsOf(sim.b.entities.values(), target.id) : new Set<string>();
  return (sim.b.manifest.exigency ?? []).filter((x) => {
    if (known && !known.has(x.subject)) return false;
    const lives = sim.b.entities.get(x.subject)?.links.some((l) => l.rel === LIVES_AT && inside.has(l.to));
    return around.has(x.subject) || lives === true || (!known && inside.has(sim.s.world.entityLocations[x.subject] ?? ""));
  });
}

/** The answer to a request that needed one: undefined if it is allowed. */
export function decide(sim: Sim, action: ActionDef, entry: ActionLogEntry): Extract<ResultNote, { code: "denied" }> | undefined {
  const target = entry.target ? sim.b.entities.get(entry.target) : undefined;
  if (!isCourt(entry.authorization)) {
    const org = sim.b.entities.get(entry.consentFrom!)!;
    return target && hasAuthority(org, action, target.id) ? undefined : { code: "denied", by: "organization", reason: "declined" };
  }
  const no = (reason: "insufficient" | "unconnected") => ({ code: "denied", by: "court", reason }) as const;
  const need = minCitations(sim, entry.authorization);
  const cited = citable(sim, entry.citations);
  if (cited.length < need) return no("insufficient");
  const shown = new Set<string>(cited.map((v) => v.id));
  if (!action.authorization!.justification.every((c) => sim.holds(c, shown))) return no("insufficient");
  if (!target) return undefined;
  const about = connected(sim, action, target, cited);
  if (!action.authorization!.needsCharge) return about.length < need ? no("unconnected") : undefined;
  // An arrest: the records have to show something this person did. The answer says no more than that they don't.
  const did = new Set<string>((target as Character).charges?.flatMap((c) => c.facts));
  const shows = usableSupport(sim, about.map((v) => v.id)).some((c) => c.supports.some((f) => did.has(f)));
  return about.length < need || !shows ? no("insufficient") : undefined;
}

/** Whether someone may consent to an action on a target. For a phone, that is everything the phone company has on it. Everyone may consent for themselves. */
function hasAuthority(who: Thing, action: ActionDef, target: string): boolean {
  if (who.id === target) return true;
  const phone = parseId(target)?.kind === "phone";
  return (who.consentAuthority ?? []).some((a) => (phone || a.subsystem === action.subsystem) && (a.sourceIds as readonly string[]).includes(target));
}

/** Hidden: why a basis doesn't hold, though it works. */
export function improperReason(
  sim: Sim,
  action: ActionDef,
  target: Thing | undefined,
  basis: AuthorizationKind | undefined,
  from: EntityId | undefined,
): ImproperReason | undefined {
  if (basis === "consent" && target && from) {
    const who = sim.b.entities.get(from)!;
    return who.kind === "character" && !covering(sim, target).some((x) => hasConsented(sim, from, x) && hasAuthority(who, action, x)) ? "no_authority" : undefined;
  }
  if (basis !== "exigent") return undefined;
  // The real ties count here, found or not: whether there was an emergency isn't up to the player.
  const real = target !== undefined && endangered(sim, target, undefined).some((x) => (x.when ?? []).every((c) => sim.holds(c)));
  return real ? undefined : "unjustified_exigent";
}

/**
 * Hidden: what the lab makes of something the police had no right to take is no better than how they
 * got it. Getting it again properly mends that.
 */
export function taintOf(sim: Sim, action: ActionDef, cmd: ActCommand): ImproperReason | undefined {
  const uses = [action.target?.held ? cmd.target : undefined, action.params.against?.held ? cmd.against : undefined];
  for (const what of uses) {
    const how = sim.s.player.held.filter((h) => h.what === what).map((h) => sim.s.world.improperRequests[String(h.seq)]);
    if (how.length > 0 && how.every((r) => r !== undefined)) return how[0];
  }
  return undefined;
}

// ---------- What a record is about ----------

/**
 * What follows from an entity through links marked `connects` (an owner, a user, the place
 * covered). `known` limits it to things the player knows.
 */
function follow(sim: Sim, from: string, known: ReadonlySet<string> | undefined): Set<string> {
  const out = new Set<string>([from]);
  // A Set's iterator also visits what is added while it runs.
  for (const id of out) {
    for (const l of sim.b.entities.get(id)?.links ?? []) {
      if (sim.b.vocabulary.link(l.rel)?.connects && (!known || known.has(l.to))) out.add(l.to);
    }
  }
  return out;
}

/** The target, whoever and wherever it is tied to, and everything that is part of those. */
export function tiedTo(sim: Sim, target: Thing, known: ReadonlySet<string> | undefined): Set<string> {
  const out = follow(sim, target.id, known);
  const partsOf = new Map<string, string[]>();
  for (const e of sim.b.entities.values()) {
    if (known && !known.has(e.id)) continue;
    for (const l of e.links) if (l.rel === PART_OF) partsOf.set(l.to, [...(partsOf.get(l.to) ?? []), e.id]);
  }
  for (const id of out) for (const part of partsOf.get(id) ?? []) out.add(part);
  // Phone records place people by area: one that names the area is about the places in it, and the other way round.
  const towers = PhoneLife.of(sim.b).towerOf;
  for (const [place, tower] of towers) {
    if (known && !(known.has(place) && known.has(tower))) continue;
    if (tower === target.id || out.has(place)) out.add(tower === target.id ? place : tower);
  }
  return out;
}

/** These, and what the player knows belongs to them: a record of a company's truck is about the company. */
function withBelongings(sim: Sim, around: ReadonlySet<string>, known: ReadonlySet<string>): Set<string> {
  const out = new Set(around);
  for (const id of known) {
    if (sim.b.entities.get(id)?.links.some((l) => sim.b.vocabulary.link(l.rel)?.connects && around.has(l.to))) out.add(id);
  }
  return out;
}

/**
 * Whether a record, as the player sees it, is about any of these: it names them, happened there, or
 * comes from something of theirs (the store's alarm log is about the store). What someone says is
 * about what they name, not about them, and a name given in passing (`aside`) doesn't count.
 */
function isAbout(sim: Sim, v: EvidenceView, around: ReadonlySet<string>, ctx: QueryContext, known: ReadonlySet<string>): boolean {
  if (sim.b.entities.get(v.source)?.kind === "source" && [...follow(sim, v.source, known)].some((id) => around.has(id))) return true;
  const aside = new Set(evidenceSpec(sim.b.vocabulary, v.category, v.subtype)?.columns.filter((c) => c.aside).map((c) => c.key));
  return [...around].some((id) => involvement(v, id, ctx).some((m) => m.via !== "source" && !(m.column !== undefined && aside.has(m.column))));
}

// ---------- Consent people gave ----------

export function giveConsent(sim: Sim, from: CharId, source: EntityId): void {
  sim.s.player.consents.push({ from, source, at: sim.now });
  // Whoever lets the police have a thing tells them where it is.
  const at = sim.b.entities.get(source)?.kind === "object" ? sim.s.world.entityLocations[source] : undefined;
  if (at === undefined) return;
  sim.s.player.knownLocations[source] = at;
  sim.learnOf([at as EntityId]);
}

export function hasConsented(sim: Sim, from: string, source: string): boolean {
  return sim.s.player.consents.some((c) => c.from === from && c.source === source);
}
