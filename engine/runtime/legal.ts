import type { ActionDef } from "../model/action";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { EvidenceView } from "../model/evidence";
import { PhoneLife } from "../generators/phone-life";
import { parseId, type CharId, type EntityId } from "../model/ids";
import { DECISION_TIMES, RELEASE_ATTR, type AuthorizationKind, type ImproperReason } from "../model/legal";
import type { ActionLogEntry, ResultNote } from "../model/state";
import type { QueryContext } from "../query/context";
import { involvement } from "../query/run";
import { PART_OF } from "../subsystems/core.vocab";
import { evidenceSpec } from "../subsystems/registry";
import { LINK_REGISTRY } from "../subsystems/vocabulary";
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
 *   exigent   works at once. If nobody in danger (manifest `exigency`) is tied to the target, the
 *             records are `improper`.
 *
 * A decision is made on what the player knows: a refusal never hints at a link they haven't found.
 */

type Thing = Entity | Character;

const isCourt = (k: AuthorizationKind | undefined): k is "subpoena" | "warrant" => k === "subpoena" || k === "warrant";

/** Whether an action on this target needs any basis at all. */
export function needsBasis(action: ActionDef, target: Thing | undefined): boolean {
  if (!action.authorization) return false;
  return !(target?.kind === "source" && target.attrs[RELEASE_ATTR] === "open");
}

/** Whether consent is ever any use for a thing's records: some action on it can run on consent. */
export function takesConsent(sim: Sim, e: Thing): boolean {
  return [...sim.b.actions.values()].some((a) => a.authorization?.kinds.includes("consent") && sim.targetMatches(a, e) && needsBasis(a, e));
}

/** Organizations the player knows of that a thing belongs to: its owner, and what that is part of. */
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
  for (const l of target.links) if (l.rel === "owned_by") walk(l.to);
  return out;
}

/** A basis the player could claim, with how long the answer takes (none: it works at once). */
export interface BasisOffer {
  kind: AuthorizationKind;
  /** For consent: who gave it, or the organization to ask. */
  from?: EntityId;
  /** Minutes until a court or an organization answers. */
  minutes?: number;
  /** For a court: records that must be cited, at least. */
  minCitations?: number;
}

const minCitations = (sim: Sim, kind: AuthorizationKind) => sim.b.worldRules.legal.justification[kind]?.minCitations ?? 0;

const decisionTime = (sim: Sim, rule: string) => sim.timeOf({ rule }, sim.b.worldRules.requestTimes);

/** Every basis open to the player for an action on a target now. `[{ kind: "none" }]` when it needs none. */
export function basesFor(sim: Sim, action: ActionDef, target: Thing | undefined): BasisOffer[] {
  if (!needsBasis(action, target)) return [{ kind: "none" }];
  return action.authorization!.kinds.flatMap((kind): BasisOffer[] => {
    if (kind === "none" || kind === "exigent") return [{ kind }];
    if (isCourt(kind)) return [{ kind, minutes: decisionTime(sim, DECISION_TIMES[kind]), minCitations: minCitations(sim, kind) }];
    if (!target) return [];
    const given = sim.s.player.consents.filter((c) => c.source === target.id).map((c) => ({ kind, from: c.from }));
    const orgs = keepersOf(sim, target).map((from) => ({ kind, from, minutes: decisionTime(sim, DECISION_TIMES.organization) }));
    return [...given, ...orgs];
  });
}

/** Why the basis given in a command can't be used; empty if it can. */
export function checkBasis(sim: Sim, action: ActionDef, target: Thing | undefined, cmd: ActCommand): string[] {
  const basis = cmd.authorization;
  const name = `"${action.label}"`;
  if (!needsBasis(action, target)) {
    if (basis && basis !== "none") return [`${name} needs no legal basis here`];
  } else {
    const { kinds } = action.authorization!;
    if (!basis || (basis === "none" && !kinds.includes("none"))) return [`${name} needs a legal basis (${kinds.join(", ")})`];
    if (!kinds.includes(basis)) return [`${name} can't be done under "${basis}" (allowed: ${kinds.join(", ")})`];
  }
  if (cmd.citations.length > 0 && !isCourt(basis)) return ["Only a subpoena or a warrant cites records"];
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

/** The answer to a request that needed one: undefined if it is allowed. */
export function decide(sim: Sim, action: ActionDef, entry: ActionLogEntry): Extract<ResultNote, { code: "denied" }> | undefined {
  const target = entry.target ? sim.b.entities.get(entry.target) : undefined;
  if (!isCourt(entry.authorization)) {
    const org = sim.b.entities.get(entry.consentFrom!)!;
    return target && hasAuthority(org, action, target.id) ? undefined : { code: "denied", by: "organization", reason: "declined" };
  }
  const no = (reason: "insufficient" | "unconnected") => ({ code: "denied", by: "court", reason }) as const;
  const need = minCitations(sim, entry.authorization);
  const cited = [...new Set(entry.citations)].map((id) => sim.s.player.evidence[id]!.item).filter((v) => !evidenceSpec(v.category, v.subtype)?.reference);
  if (cited.length < need) return no("insufficient");
  const shown = new Set<string>(cited.map((v) => v.id));
  if (!action.authorization!.justification.every((c) => sim.holds(c, shown))) return no("insufficient");
  if (!target) return undefined;
  const ctx = knownContext(sim.b, sim.s.player);
  const known = new Set<string>(sim.s.player.knownEntities);
  const around = withBelongings(sim, tiedTo(sim, target, known), known);
  return cited.filter((v) => isAbout(sim, v, around, ctx, known)).length < need ? no("unconnected") : undefined;
}

/** Whether someone may consent to an action on a target. For a phone, that is everything the phone company has on it. */
function hasAuthority(who: Thing, action: ActionDef, target: string): boolean {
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
    return who.kind === "character" && !hasAuthority(who, action, target.id) ? "no_authority" : undefined;
  }
  if (basis !== "exigent") return undefined;
  // The real ties count here, found or not: whether there was an emergency isn't up to the player.
  const around = target ? tiedTo(sim, target, undefined) : new Set<string>();
  const real = (sim.b.manifest.exigency ?? []).some((x) => around.has(x.subject) && (x.when ?? []).every((c) => sim.holds(c)));
  return real ? undefined : "unjustified_exigent";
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
      if (LINK_REGISTRY.get(l.rel)?.def.connects && (!known || known.has(l.to))) out.add(l.to);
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
    if (sim.b.entities.get(id)?.links.some((l) => LINK_REGISTRY.get(l.rel)?.def.connects && around.has(l.to))) out.add(id);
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
  const aside = new Set(evidenceSpec(v.category, v.subtype)?.columns.filter((c) => c.aside).map((c) => c.key));
  return [...around].some((id) => involvement(v, id, ctx).some((m) => m.via !== "source" && !(m.column !== undefined && aside.has(m.column))));
}

// ---------- Consent people gave ----------

export function giveConsent(sim: Sim, from: CharId, source: EntityId): void {
  sim.s.player.consents.push({ from, source, at: sim.now });
}

export function hasConsented(sim: Sim, from: string, source: string): boolean {
  return sim.s.player.consents.some((c) => c.from === from && c.source === source);
}
