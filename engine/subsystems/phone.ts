import { z } from "zod";
import { PhoneLife, StoryLog } from "../generators/phone-life";
import type { Entity } from "../model/entity";
import type { Character } from "../model/character";
import type { WorldEvent } from "../model/event";
import { parseId, type EntityId, type EvtId, type SubsystemId } from "../model/ids";
import type { ResultNote } from "../model/state";
import { digitsOf, phonePattern } from "../query/identifiers";
import type { EvidenceDraft, Resolver, ResolverInput, ResolverOutput, ResolverWorld } from "../runtime/resolvers";
import { TipLine, appealsIn } from "../generators/tip-line";
import { EMERGENCY_NUMBER, SERVICE_CALL } from "./police.vocab";
import { TIP_CALL, TIP_LINE, TIP_NUMBER } from "./tips.vocab";
import { checkOneSource, cmpStr, relevanceOf, requestProblems, retainedWindow, sourceOfType } from "./common";
import { CALL, CARRIER, MESSAGES_DELETED, OWNED_BY, PHONE, PHONE_NUMBER, PHONE_SERVICE, PHONE_VOCABULARY, RETENTION, TEXT, USED_BY } from "./phone.vocab";
import type { BakeEventsContext, ProvenanceInput, SubsystemDef } from "./types";

/**
 * Phone records (DESIGN §6.2), from the phone company, or read off a phone the police have:
 *
 * - Numbers: whose name a number is in, and which numbers someone has. Plain lookups.
 * - Call records: every call and text of a phone, as numbers. Who the numbers belong to is for the
 *   player to look up, so a record never makes a stranger known.
 * - Texts: the wording, which is kept for a much shorter time. Where the phone's user deleted a
 *   thread, its texts come back marked as deleted, with no wording.
 *
 * Calls and texts are `call` and `text` events. Besides the story's, a phone has ordinary ones,
 * made here when asked for (generators/phone-life.ts).
 */

export const Subscriber = z.strictObject({ number: z.string(), line: z.enum(["personal", "business"]), subscriber: z.string(), user: z.string().nullable() });
export const CallRecord = z.strictObject({ from: z.string(), to: z.string(), minutes: z.number().int().nullable(), result: z.enum(["answered", "no_answer"]) });
export const TextRecord = z.strictObject({ from: z.string(), to: z.string() });
export const Message = z.strictObject({ from: z.string(), to: z.string(), wording: z.string().nullable(), state: z.enum(["kept", "deleted"]) });

type Thing = Entity | Character;

/** In place of a retention key: read off the phone itself. */
const ON_PHONE = "on_phone";

export const phonesIn = (e: WorldEvent): EntityId[] => e.actors.filter((a) => parseId(a)?.kind === "phone");

export const numberOf = (world: ResolverWorld, phone: string): string => String(world.entity(phone)?.attrs[PHONE_NUMBER] ?? "unknown");

/** The story as the phones saw it: the log without what generators made. */
export function storyLog(world: ResolverWorld): StoryLog {
  return new StoryLog(world.baked, world.events());
}

/** What the company still held, of one kind of record, when asked. */
export function heldWindow(world: ResolverWorld, carrier: Thing, kind: string, input: ResolverInput): ReturnType<typeof retainedWindow> {
  const retention = world.baked.worldRules.retention[kind];
  return retainedWindow(carrier, { from: input.window!.from, to: Math.min(input.window!.to, input.requestedAt) }, retention === undefined ? undefined : input.requestedAt - retention);
}

// ---------- Numbers ----------

function subscribers(world: ResolverWorld, at: number, wanted: (phone: Thing) => boolean): ResolverOutput {
  const carrier = sourceOfType(world.baked.entities.values(), CARRIER);
  const found = world
    .events()
    .filter((e) => e.type === PHONE_SERVICE && e.t <= at && wanted(world.entity(e.actors[0]!)!))
    .sort((a, b) => cmpStr(a.actors[0]!, b.actors[0]!));
  const max = world.baked.worldRules.phones.maxResults;
  if (found.length > max) return { evidence: [], reveals: [], notes: [{ code: "too_many_matches", count: found.length, limit: max }] };
  const reveals = new Set<EntityId>();
  const evidence = !carrier
    ? []
    : found.map((e): EvidenceDraft => {
        const phone = world.entity(e.actors[0]!)!;
        const [subscriber, user] = [e.actors[1]!, e.actors[2]];
        const people = [subscriber, user].filter((x): x is EntityId => x !== undefined && world.entity(x)?.kind === "character");
        for (const x of [carrier.id, ...e.actors] as EntityId[]) reveals.add(x);
        return {
          view: {
            category: PHONE as SubsystemId,
            subtype: "subscriber",
            source: carrier.id as EntityId,
            characters: people as never[],
            locations: [],
            data: { number: numberOf(world, phone.id), line: phone.attrs["line"] === "business" ? "business" : "personal", subscriber, user: user ?? null },
            reliability: world.baked.worldRules.reliability[PHONE] ?? 0.99,
          },
          derivedFrom: [e.id as EvtId],
          relevance: relevanceOf([e]),
          identifies: [...e.actors] as EntityId[],
        };
      });
  return { evidence, reveals: [...reveals].sort(), notes: evidence.length ? [] : [{ code: "no_records" }] };
}

const NumberQuery = z.strictObject({
  number: z
    .string()
    .trim()
    .regex(/^[0-9?*() .+-]+$/, "Phone numbers use digits, ? (one digit) and * (any run)")
    .refine((s) => digitsOf(s).length >= 4, "Give at least four known digits of the number"),
});

const numberLookup: Resolver = (input, world) => {
  const pattern = phonePattern(NumberQuery.parse(input.query ?? {}).number);
  return subscribers(world, input.requestedAt, (p) => pattern.test(digitsOf(String(p.attrs[PHONE_NUMBER] ?? ""))));
};

/** Numbers in the target's name, or listing them as the one who uses it. */
const numbersOf: Resolver = (input, world) =>
  input.target ? subscribers(world, input.requestedAt, (p) => p.links.some((l) => (l.rel === OWNED_BY || l.rel === USED_BY) && l.to === input.target!.id)) : { evidence: [], reveals: [] };

// ---------- Calls and texts ----------

/** The number of whoever a call went to that has no phone in the case: the police, or the tip line. */
function lineCalled(world: ResolverWorld, e: WorldEvent): string {
  if (e.type !== TIP_CALL) return EMERGENCY_NUMBER;
  return String(sourceOfType(world.baked.entities.values(), TIP_LINE)?.attrs[TIP_NUMBER] ?? "unknown");
}

/**
 * Everything a phone sent and got in what the company still held, the story's and the ordinary.
 * `proves`: the record supports its event's facts (that a text was sent doesn't say what it said).
 */
function traffic(input: ResolverInput, world: ResolverWorld, kind: string, types: readonly string[], draft: (e: WorldEvent, from: string, to: string) => Pick<EvidenceDraft["view"], "subtype" | "data"> & { because?: WorldEvent[]; proves: boolean }): ResolverOutput {
  const phone = input.target;
  const carrier = sourceOfType(world.baked.entities.values(), CARRIER);
  if (!phone || !carrier || !input.window) return { evidence: [], reveals: [] };
  // The phone itself keeps everything on it.
  const source = kind === ON_PHONE ? phone : carrier;
  const kept: ReturnType<typeof heldWindow> = kind === ON_PHONE ? { from: input.window.from, to: Math.min(input.window.to, input.requestedAt) } : heldWindow(world, carrier, kind, input);
  const notes: ResultNote[] = kept.note ? [kept.note] : [];
  const reveals = [source.id, phone.id] as EntityId[];
  if (kept.from > kept.to) return { evidence: [], reveals, notes };
  const wanted = (e: WorldEvent) => types.includes(e.type) && (e.tEnd ?? e.t) <= input.requestedAt;
  const ordinary = [
    ...PhoneLife.of(world.baked).talk(phone.id, kept.from, kept.to, storyLog(world)),
    ...TipLine.of(world.baked).callsFrom(phone.id, kept.from, kept.to, appealsIn(world.events())),
  ].filter(wanted);
  const events = [...world.events().filter((e) => wanted(e) && e.t >= kept.from && e.t <= kept.to && e.actors.includes(phone.id as EntityId)), ...ordinary];
  const evidence = events.sort((a, b) => a.t - b.t || cmpStr(a.id, b.id)).map((e): EvidenceDraft => {
    // A call to the police or the tip line has no phone at the other end, only their number.
    const [from, to] = phonesIn(e) as [EntityId, EntityId | undefined];
    const { subtype, data, because = [], proves } = draft(e, numberOf(world, from), to === undefined ? lineCalled(world, e) : numberOf(world, to));
    return {
      view: {
        category: PHONE as SubsystemId,
        subtype,
        source: source.id as EntityId,
        eventTime: e.t,
        characters: [],
        locations: [],
        data,
        reliability: world.baked.worldRules.reliability[PHONE] ?? 0.99,
      },
      derivedFrom: [e, ...because].map((x) => x.id) as EvtId[],
      relevance: relevanceOf([e, ...because]),
      identifies: to === undefined ? [from] : [from, to],
      ...(proves ? {} : { supports: [] }),
    };
  });
  if (evidence.length === 0 && notes.length === 0) notes.push({ code: "no_records" });
  return { evidence, reveals, notes, background: ordinary };
}

type Draft = Parameters<typeof traffic>[4];
const CALLS = [CALL, SERVICE_CALL, TIP_CALL];

const callDraft: Draft = (e, from, to) => {
  const answered = e.payload["answered"] !== false;
  return { subtype: "call", data: { from, to, minutes: answered ? Math.max(1, (e.tEnd ?? e.t) - e.t) : null, result: answered ? "answered" : "no_answer" }, proves: e.type === CALL };
};

/** A text with its wording, unless its thread was deleted on this phone. */
const messageDraft = (input: ResolverInput, world: ResolverWorld): Draft => {
  const deletions = world.events().filter((e) => e.type === MESSAGES_DELETED && e.t <= input.requestedAt && e.actors.includes(input.target?.id as EntityId));
  return (e, from, to) => {
    const gone = deletions.find((d) => d.t >= e.t && (e.actors as readonly string[]).includes(String(d.payload["thread_with"])));
    return { subtype: "message", data: { from, to, wording: gone ? null : String(e.payload["content"]), state: gone ? "deleted" : "kept" }, because: gone ? [gone] : [], proves: !gone };
  };
};

const callRecords: Resolver = (input, world) =>
  traffic(input, world, RETENTION.calls, [...CALLS, TEXT], (e, from, to) => (e.type === TEXT ? { subtype: "text", data: { from, to }, proves: false } : callDraft(e, from, to)));

const textWording: Resolver = (input, world) => traffic(input, world, RETENTION.wording, [TEXT], messageDraft(input, world));

/** Going through a phone the police have: its calls and its texts, however old. */
const readPhone: Resolver = (input, world) => {
  const message = messageDraft(input, world);
  return traffic(input, world, ON_PHONE, [...CALLS, TEXT], (e, from, to) => (e.type === TEXT ? message(e, from, to) : callDraft(e, from, to)));
};

// ---------- Service, made at bake ----------

/** One per phone with an owner or user: whose name the number is in. */
function bakeService(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  for (const phone of [...ctx.entities.values()].filter((e) => e.kind === "phone").sort((a, b) => cmpStr(a.id, b.id))) {
    const owner = phone.links.find((l) => l.rel === OWNED_BY)?.to;
    const user = phone.links.find((l) => l.rel === USED_BY)?.to;
    const names = [...new Set([owner ?? user, user])].filter((x): x is EntityId => x !== undefined);
    if (names.length === 0) continue;
    const p = parseId(phone.id)!;
    const id = `${ctx.namespace}:evt.gen.phone_service.${p.namespace.replace(/-/g, "_")}.${p.slug}` as EvtId;
    events.push({ id, t: ctx.town.timeFor(phone.id, ctx.rules.phones.since), type: PHONE_SERVICE, actors: [phone.id as EntityId, ...names], payload: {}, tags: ["background"], facts: [], conveys: [] });
    origin.set(id, phone.id);
  }
  return { events, origin };
}

/** Provenance shared with location data: the phone asked about, and how long that kind of record is kept. */
export function carrierProblems(i: ProvenanceInput, kind: string): string[] {
  const carrier = i.baked.entities.get(i.view.source);
  if (carrier?.attrs["sourceType"] !== CARRIER) return [`${i.view.source} is not a phone company`];
  const retention = i.baked.worldRules.retention[kind];
  const out: string[] = [];
  if (i.request && retention !== undefined && i.view.eventTime !== undefined && i.view.eventTime < i.request.at - retention) out.push(`it was no longer kept when it was asked for`);
  return out;
}

const PHONE_COLUMNS = [
  { key: "from", label: "From", format: "phone", showOwner: true },
  { key: "to", label: "To", format: "phone", showOwner: true },
] as const;

export const PHONE_SUBSYSTEM: SubsystemDef = {
  id: PHONE,
  label: "Phone records",
  desk: "phones",
  vocabulary: PHONE_VOCABULARY,
  resolvers: { number_lookup: numberLookup, numbers_of: numbersOf, call_records: callRecords, text_wording: textWording, read_phone: readPhone },
  queries: {
    phone_number: {
      schema: NumberQuery,
      fields: () => [{ name: "number", label: "Number", kind: "text", optional: false, takes: "phone", hint: "? = one unknown digit, * = any run (e.g. 555-01??)" }],
    },
  },
  personChecks: { numbers_of: ["phones"] },
  bakeEvents: bakeService,
  evidence: {
    subscriber: {
      label: "Phone subscriber",
      reference: true,
      data: Subscriber,
      columns: [
        { key: "number", label: "Number", format: "phone" },
        { key: "line", label: "Line", format: "enum" },
        { key: "subscriber", label: "In the name of", format: "entity" },
        { key: "user", label: "Used by", format: "entity" },
      ],
      about: [
        { subject: "subscriber", fields: { phones: { columns: ["number", "line"] } } },
        { subject: "user", fields: { phones: { columns: ["number", "line"] } } },
      ],
    },
    call: {
      label: "Phone call",
      data: CallRecord,
      columns: [...PHONE_COLUMNS, { key: "minutes", label: "Minutes", format: "number" }, { key: "result", label: "Result", format: "enum" }],
    },
    text: { label: "Text message", data: TextRecord, columns: [...PHONE_COLUMNS] },
    message: {
      label: "Text message (wording)",
      data: Message,
      columns: [...PHONE_COLUMNS, { key: "wording", label: "Wording", format: "text" }, { key: "state", label: "On the phone", format: "enum" }],
    },
  },
  checkCase(entities, _rules, err) {
    checkOneSource(entities, CARRIER, "phone company", err);
  },
  checkProvenance(i) {
    if (i.view.subtype === "subscriber") return i.events.filter((e) => e.type !== PHONE_SERVICE).map((e) => `${e.id} is not a phone service record`);
    const main = i.events.filter((e) => e.type !== MESSAGES_DELETED);
    const out = main.filter((e) => ![CALL, TEXT, SERVICE_CALL, TIP_CALL].includes(e.type) || !e.actors.includes(i.request?.target as EntityId)).map((e) => `${e.id} is not a call or text of ${i.request?.target}`);
    if (i.view.source === i.request?.target) return [...out, ...requestProblems({ ...i, events: main }, i.baked.entities.get(i.view.source)!)];
    const carrier = i.baked.entities.get(i.view.source)!;
    return [...out, ...carrierProblems(i, i.view.subtype === "message" ? RETENTION.wording : RETENTION.calls), ...requestProblems({ ...i, events: main }, carrier)];
  },
};
