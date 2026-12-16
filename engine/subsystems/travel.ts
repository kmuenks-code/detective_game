import { z } from "zod";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import type { EntityId, EvtId, LocId, SubsystemId } from "../model/ids";
import { GameTime } from "../model/time";
import { identifierMatch } from "../query/identifiers";
import type { EvidenceDraft, Resolver, ResolverWorld } from "../runtime/resolvers";
import { cmpStr, coveredLocations, partiesIn, relevanceOf, requestProblems, retainedWindow } from "./common";
import { ENDING } from "./financial.vocab";
import { BUS_DEPARTURE, TICKETING, TICKET_PURCHASE, TRAVEL, TRAVEL_VOCABULARY } from "./travel.vocab";
import type { SubsystemDef } from "./types";

/**
 * Travel (DESIGN §6.2): bus and train tickets, and what left when. Two ways to ask:
 *
 * - everything a ticket office has for a stretch of time: each sale, and each departure
 * - whether anyone sold a ticket in someone's name. Every ticket is in a name, so an answer of
 *   "nothing on file" means something.
 *
 * Passengers are names, as on any bulk record: the list makes nobody known. A card payment shows
 * the last four digits, which the player can hold against an account they have records of.
 */

export const Ticket = z.strictObject({
  passenger: z.string(),
  route: z.string(),
  departs: GameTime,
  price: z.number(),
  payment: z.enum(["card", "cash"]),
  card: z.string().nullable(),
});
export const Departure = z.strictObject({ route: z.string() });

type Thing = Entity | Character;

/** Whether a ticket office has a record of an event. */
const keeps = (source: Thing, e: WorldEvent) => (e.type === TICKET_PURCHASE || e.type === BUS_DEPARTURE) && e.location !== undefined && coveredLocations(source).has(e.location);

/** What passengers boarding the same bus have in common. */
const busOf = (e: WorldEvent) => `${e.t}|${e.location}|${String(e.payload["route"])}`;

function ticketDraft(world: ResolverWorld, source: Thing, e: WorldEvent): EvidenceDraft {
  const { name, people } = partiesIn(world);
  const account = world.entity(String(e.payload["account"]));
  const data = {
    passenger: name(e.payload["passenger"])!,
    route: e.payload["route"]!,
    departs: e.payload["departs"]!,
    price: e.payload["price"]!,
    payment: e.payload["payment"]!,
    card: account ? String(account.attrs[ENDING]) : null,
  };
  return draft(world, source, "ticket", [e], data, [...people(), ...(account ? [account.id] : [])]);
}

function draft(world: ResolverWorld, source: Thing, subtype: string, events: readonly WorldEvent[], data: EvidenceDraft["view"]["data"], identifies: readonly string[]): EvidenceDraft {
  return {
    view: {
      category: TRAVEL as SubsystemId,
      subtype,
      source: source.id as EntityId,
      eventTime: events[0]!.t,
      characters: [],
      locations: [events[0]!.location as LocId],
      data,
      reliability: world.baked.worldRules.reliability[TRAVEL] ?? 0.98,
    },
    derivedFrom: events.map((e) => e.id as EvtId),
    relevance: relevanceOf(events),
    identifies: [...identifies] as EntityId[],
  };
}

const order = (a: EvidenceDraft, b: EvidenceDraft) => a.view.eventTime! - b.view.eventTime! || cmpStr(a.derivedFrom[0]!, b.derivedFrom[0]!);

/** Every sale and departure of a ticket office over a stretch of time. */
const sales: Resolver = (input, world) => {
  const source = input.target;
  if (!source || !input.window) return { evidence: [], reveals: [] };
  const kept = retainedWindow(source, input.window, input.retainedFrom);
  const notes = kept.note ? [kept.note] : [];
  const found = world.events().filter((e) => e.t >= kept.from && e.t <= Math.min(kept.to, input.requestedAt) && keeps(source, e));
  const buses = new Map<string, WorldEvent[]>();
  for (const e of found) if (e.type === BUS_DEPARTURE) buses.set(busOf(e), [...(buses.get(busOf(e)) ?? []), e]);
  const evidence = [
    ...found.filter((e) => e.type === TICKET_PURCHASE).map((e) => ticketDraft(world, source, e)),
    // Who was on it isn't written down anywhere: that it left is.
    ...[...buses.values()].map((list) => ({ ...draft(world, source, "departure", list, { route: list[0]!.payload["route"]! }, []), supports: [] })),
  ].sort(order);
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return { evidence, reveals: [], notes };
};

/** Tickets in someone's name, at every ticket office there is. All it goes by is the name. */
const inName: Resolver = (input, world) => {
  if (input.target?.kind !== "character") return { evidence: [], reveals: [] };
  const wanted = (input.target as Character).name;
  const offices = [...world.baked.entities.values()].filter((e) => e.kind === "source" && e.attrs["sourceType"] === TICKETING).sort((a, b) => cmpStr(a.id, b.id));
  const evidence = offices
    .flatMap((source) => {
      const retention = world.retentionOf(source);
      return world
        .events()
        .filter((e) => e.type === TICKET_PURCHASE && e.t <= input.requestedAt && (retention === undefined || e.t >= input.requestedAt - retention) && keeps(source, e))
        .map((e) => ticketDraft(world, source, e))
        .filter((d) => identifierMatch("name", String(d.view.data["passenger"]), wanted) !== undefined);
    })
    .sort(order);
  return { evidence, reveals: offices.map((s) => s.id as EntityId), notes: evidence.length ? [] : [{ code: "no_records" }] };
};

export const TRAVEL_SUBSYSTEM: SubsystemDef = {
  id: TRAVEL,
  label: "Tickets and departures",
  desk: "business",
  vocabulary: TRAVEL_VOCABULARY,
  resolvers: { ticket_sales: sales, tickets_in_name: inName },
  evidence: {
    ticket: {
      label: "Ticket sold",
      data: Ticket,
      columns: [
        { key: "passenger", label: "Passenger", format: "name" },
        { key: "route", label: "Route", format: "text" },
        { key: "departs", label: "Departs", format: "time" },
        { key: "price", label: "Price", format: "money" },
        { key: "payment", label: "Paid by", format: "enum" },
        { key: "card", label: "Card", format: "account" },
      ],
      about: [{ subject: "passenger", fields: { tickets: { columns: ["route", "departs"] } } }],
    },
    departure: { label: "Departure", data: Departure, columns: [{ key: "route", label: "Route", format: "text" }] },
  },
  personChecks: { tickets_in_name: ["tickets"] },
  checkEntity(e, _rules, err) {
    if (e.kind === "source" && e.attrs["sourceType"] === TICKETING && coveredLocations(e).size === 0) err(["links"], `A ${TICKETING} source needs at least one "covers" link to a station`);
  },
  checkCase(entities, _rules, err) {
    if (!entities.some((e) => e.kind === "source" && e.attrs["sourceType"] === TICKETING)) {
      err("", ["subsystems"], `The case needs someone who sells tickets: add a source with "sourceType": "${TICKETING}" (in the case or its setting)`);
    }
  },
  checkProvenance(i) {
    const source = i.baked.entities.get(i.view.source);
    if (!source) return [`source ${i.view.source} doesn't exist`];
    const type = i.view.subtype === "ticket" ? TICKET_PURCHASE : BUS_DEPARTURE;
    return [...i.events.filter((e) => e.type !== type || !keeps(source, e)).map((e) => `${e.id} (${e.type}) is not a ${i.view.subtype} ${source.id} has`), ...requestProblems(i, source)];
  },
};
